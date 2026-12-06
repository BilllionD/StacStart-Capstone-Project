import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, CheckCircle2, ClipboardCheck, FilePen, PackageCheck, Pencil, Phone, User as UserIcon } from 'lucide-react';
import { orderTotal, orderUnits, stockOf, userName } from '@/domain/selectors';
import { dateTime, money, qty } from '@/domain/format';
import type { OrderEventType } from '@/domain/types';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { useActions } from '@/features/actions/ActionsProvider';
import { ConfirmDialog } from '@/ui/overlays';
import { Alert, Button, Card, CardHeader, EmptyState, Field, Textarea } from '@/ui/primitives';
import { OrderBadge } from '@/ui/domain';
import { Page } from '@/ui/page';
import { cx } from '@/ui/cx';

const EVENT: Record<OrderEventType, { label: string; icon: typeof FilePen; cls: string }> = {
  created: { label: 'Created as draft', icon: FilePen, cls: 'bg-fill text-muted' },
  edited: { label: 'Draft edited', icon: Pencil, cls: 'bg-fill text-muted' },
  confirmed: { label: 'Confirmed: stock reserved', icon: ClipboardCheck, cls: 'bg-info-soft text-info-text' },
  fulfilled: { label: 'Fulfilled: stock deducted, reservation released', icon: PackageCheck, cls: 'bg-success-soft text-success-text' },
  cancelled: { label: 'Cancelled', icon: Ban, cls: 'bg-danger-soft text-danger-text' },
};

type Pending = 'confirm' | 'fulfil' | 'cancel' | null;

export function OrderDetailPage() {
  const { id } = useParams();
  const { db, run } = useApp();
  const actions = useActions();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<Pending>(null);
  const [reason, setReason] = useState('');
  const { pending, submit, resetKey } = useSubmit();
  const o = db.orders.find((x) => x.id === id);

  if (!o)
    return (
      <Page>
        <EmptyState title="Order not found" action={<Link to="/orders" className="text-sm font-medium text-primary-text">Back to orders</Link>} />
      </Page>
    );

  const total = orderTotal(o);
  const units = orderUnits(o);
  const productPrice = (pid: string) => db.products.find((p) => p.id === pid)?.price;

  const open = (d: Exclude<Pending, null>, perm: Parameters<typeof actions.guard>[0]) =>
    actions.guard(perm, () => {
      resetKey();
      setReason('');
      setDialog(d);
    });

  const act = () =>
    submit((key) => {
      const r =
        dialog === 'confirm'
          ? run({ type: 'order.confirm', id: o.id }, { key })
          : dialog === 'fulfil'
            ? run({ type: 'order.fulfil', id: o.id }, { key })
            : run({ type: 'order.cancel', id: o.id, reason }, { key });
      setDialog(null);
      return r;
    });

  return (
    <Page>
      <Link to="/orders" className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Orders
      </Link>

      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-h1 text-ink">{o.ref}</h1>
            <OrderBadge status={o.status} />
          </div>
          <p className="mt-1 text-sm text-muted">
            Created {dateTime(o.createdAt)} by {userName(db, o.createdBy)}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {o.status === 'draft' && (
            <>
              <Button icon={<Pencil className="h-4 w-4" />} onClick={() => actions.guard('order.create', () => navigate(`/orders/${o.id}/edit`))} locked={!actions.allowed('order.create')}>
                Edit draft
              </Button>
              <Button variant="danger-ghost" onClick={() => open('cancel', 'order.cancelDraft')} locked={!actions.allowed('order.cancelDraft')}>
                Cancel order
              </Button>
              <Button variant="primary" className="col-span-2" icon={<ClipboardCheck className="h-4 w-4" />} onClick={() => open('confirm', 'order.confirm')} locked={!actions.allowed('order.confirm')}>
                Confirm and reserve
              </Button>
            </>
          )}
          {o.status === 'confirmed' && (
            <>
              <Button variant="danger-ghost" onClick={() => open('cancel', 'order.cancelConfirmed')} locked={!actions.allowed('order.cancelConfirmed')}>
                Cancel order
              </Button>
              <Button variant="primary" icon={<PackageCheck className="h-4 w-4" />} onClick={() => open('fulfil', 'order.fulfil')} locked={!actions.allowed('order.fulfil')}>
                Mark fulfilled
              </Button>
            </>
          )}
        </div>
      </div>

      <StockImpact orderId={o.id} />

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Items" description={`${o.lines.length} product${o.lines.length === 1 ? '' : 's'} · ${qty(units)} units`} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Product</th>
                  <th className="px-3 text-right font-medium">Qty</th>
                  <th className="px-3 text-right font-medium">Agreed price</th>
                  <th className="px-3 pr-5 text-right font-medium">Line total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {o.lines.map((l) => {
                  const now = productPrice(l.productId);
                  return (
                    <tr key={l.productId}>
                      <td className="py-3 pl-5 pr-3">
                        <Link to={`/products/${l.productId}`} className="font-medium text-ink hover:text-primary-text">
                          {l.productName}
                        </Link>
                        <p className="text-xs text-muted">{l.sku}</p>
                      </td>
                      <td className="px-3 text-right tabular-nums text-ink">{qty(l.qty)}</td>
                      <td className="px-3 text-right tabular-nums text-ink">
                        {money(l.unitPrice)}
                        {now !== undefined && now !== l.unitPrice && <p className="text-[11px] text-muted">list price now {money(now)}</p>}
                      </td>
                      <td className="px-3 pr-5 text-right font-medium tabular-nums text-ink">{money(l.qty * l.unitPrice)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-line">
                  <td colSpan={3} className="py-3 pl-5 pr-3 text-right font-medium text-ink">
                    Order value
                  </td>
                  <td className="px-3 pr-5 text-right text-base font-semibold tabular-nums text-ink">{money(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Customer" />
            <div className="space-y-2 p-4 text-sm sm:p-5">
              <p className="flex items-center gap-2 text-ink">
                <UserIcon className="h-4 w-4 text-muted" aria-hidden /> {o.customer}
              </p>
              <p className="flex items-center gap-2 text-muted">
                <Phone className="h-4 w-4" aria-hidden /> {o.phone ?? 'No phone number'}
              </p>
            </div>
          </Card>
          <Card>
            <CardHeader title="Timeline" />
            <ol className="p-4 sm:p-5">
              {o.timeline.map((e, i) => {
                const ev = EVENT[e.type];
                return (
                  <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < o.timeline.length - 1 && <span className="absolute left-4 top-9 h-[calc(100%-28px)] w-px bg-line" aria-hidden />}
                    <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', ev.cls)}>
                      <ev.icon className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="pt-1">
                      <p className="text-sm font-medium text-ink">{ev.label}</p>
                      <p className="text-xs text-muted">
                        {dateTime(e.at)} · {userName(db, e.userId)}
                      </p>
                      {e.note && <p className="mt-0.5 text-xs text-muted">“{e.note}”</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === 'confirm'}
        onClose={() => setDialog(null)}
        onConfirm={() => void act()}
        loading={pending}
        title={`Confirm ${o.ref}?`}
        confirmLabel="Confirm and reserve"
      >
        <p>
          This reserves {qty(units)} units across {o.lines.length} product{o.lines.length === 1 ? '' : 's'}. Every line is checked first. If any product is short, nothing is reserved and the order stays a draft.
        </p>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'fulfil'} onClose={() => setDialog(null)} onConfirm={() => void act()} loading={pending} title={`Mark ${o.ref} as fulfilled?`} confirmLabel="Mark fulfilled">
        <p>
          Confirm the customer has received the goods. {qty(units)} units will be deducted from on-hand stock and the reservation released. This can't be undone. Partial fulfilment isn't supported.
        </p>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} onConfirm={() => void act()} loading={pending} tone="danger" title={`Cancel ${o.ref}?`} confirmLabel="Cancel order">
        <p className="mb-3">{o.status === 'confirmed' ? `The ${qty(units)} reserved units will be released back to available stock.` : 'This is a draft, so no stock is affected.'} Cancelled orders can't be reopened.</p>
        <Field label="Reason" optional>
          {(fid) => <Textarea id={fid} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer changed their mind" />}
        </Field>
      </ConfirmDialog>
    </Page>
  );
}

function StockImpact({ orderId }: { orderId: string }) {
  const { db } = useApp();
  const o = db.orders.find((x) => x.id === orderId)!;
  const units = orderUnits(o);
  if (o.status === 'draft') {
    const short = o.lines.filter((l) => l.qty > stockOf(db, l.productId).available);
    return short.length ? (
      <Alert tone="warning" title="Draft: not enough stock to confirm yet">
        {short.map((l) => `${l.productName}: needs ${l.qty}, ${Math.max(0, stockOf(db, l.productId).available)} available`).join(' · ')}
      </Alert>
    ) : (
      <Alert tone="info" title="Draft: no stock reserved">
        All {units} units are currently available. Confirm the order to reserve them.
      </Alert>
    );
  }
  if (o.status === 'confirmed')
    return (
      <Alert tone="info" title={`${qty(units)} units reserved`}>
        These units are held for this order and can't be sold to anyone else. They'll be deducted from on-hand stock when you mark the order fulfilled.
      </Alert>
    );
  if (o.status === 'fulfilled')
    return (
      <div className="flex items-start gap-3 rounded-ctl bg-success-soft px-3.5 py-3 text-[13px]">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-text" aria-hidden />
        <p className="text-ink/80">
          <span className="font-semibold text-success-text">Fulfilled.</span> {qty(units)} units were deducted from on-hand stock once, and the reservation was released.{' '}
          <Link to="/inventory?tab=history" className="font-medium text-primary-text hover:underline">
            View stock movements
          </Link>
        </p>
      </div>
    );
  const wasConfirmed = o.timeline.some((e) => e.type === 'confirmed');
  return (
    <Alert tone="danger" title="Cancelled">
      {wasConfirmed ? `The ${qty(units)} reserved units were released back to available stock.` : 'This was a draft, so stock was never affected.'}
    </Alert>
  );
}
