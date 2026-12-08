import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, CheckCircle2, ClipboardCheck, FilePen, PackageCheck, Pencil, Undo2, User as UserIcon } from 'lucide-react';
import { customerLabel, orderExceptions, orderTotal, orderUnits, stockOf, userName } from '@/domain/selectors';
import { dateTime, money, qty } from '@/domain/format';
import type { DomainError, OrderEventType } from '@/domain/types';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { useActions } from '@/features/actions/ActionsProvider';
import { ConfirmDialog } from '@/ui/overlays';
import { Alert, Button, Card, CardHeader, EmptyState, Field, Textarea } from '@/ui/primitives';
import { OrderBadge } from '@/ui/domain';
import { Page } from '@/ui/page';
import { cx } from '@/ui/cx';
import { PriceChangeDialog } from './PriceChangeDialog';

const EVENT: Record<OrderEventType, { label: string; icon: typeof FilePen; cls: string }> = {
  created: { label: 'Created as draft', icon: FilePen, cls: 'bg-fill text-muted' },
  edited: { label: 'Draft edited', icon: Pencil, cls: 'bg-fill text-muted' },
  confirmed: { label: 'Confirmed: stock reserved', icon: ClipboardCheck, cls: 'bg-info-soft text-info-text' },
  fulfilled: { label: 'Fulfilled: stock deducted, reservation released', icon: PackageCheck, cls: 'bg-success-soft text-success-text' },
  cancelled: { label: 'Cancelled', icon: Ban, cls: 'bg-danger-soft text-danger-text' },
  corrected: { label: 'Fulfilment corrected by owner', icon: Undo2, cls: 'bg-warning-soft text-warning-text' },
};

type Pending = 'confirm' | 'fulfil' | 'cancel' | 'correct' | null;

export function OrderDetailPage() {
  const { id } = useParams();
  const { db, run, toast } = useApp();
  const actions = useActions();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<Pending>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const [goodsLeft, setGoodsLeft] = useState<boolean | null>(null);
  const [priceError, setPriceError] = useState<DomainError | null>(null);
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
      setReasonError(undefined);
      setGoodsLeft(null);
      setDialog(d);
    });

  const act = () => {
    if (dialog === 'cancel' && !reason.trim()) return setReasonError('Enter a reason for cancelling.');
    if (dialog === 'correct') {
      if (goodsLeft === null) return setReasonError('Say whether the goods physically left the shop.');
      if (!reason.trim()) return setReasonError('Explain what went wrong.');
    }
    void submit((key) => {
      if (dialog === 'confirm') {
        const r = run({ type: 'order.confirm', id: o.id }, { key, inlineErrors: true });
        setDialog(null);
        if (!r.ok) {
          resetKey();
          if (r.error.code === 'PRICE_CHANGED') setPriceError(r.error);
          else toast({ kind: 'error', title: r.error.message, details: r.error.details });
        }
        return r;
      }
      const r =
        dialog === 'fulfil'
          ? run({ type: 'order.fulfil', id: o.id }, { key })
          : dialog === 'correct'
            ? run({ type: 'order.correctFulfilment', id: o.id, goodsLeft: !!goodsLeft, reason }, { key })
            : run({ type: 'order.cancel', id: o.id, reason }, { key });
      setDialog(null);
      return r;
    });
  };

  const acceptPrices = () =>
    submit((key) => {
      const r = run({ type: 'order.confirm', id: o.id, acknowledgePrices: true }, { key });
      setPriceError(null);
      resetKey();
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
          {o.status === 'fulfilled' && actions.allowed('order.correct') && (
            <Button icon={<Undo2 className="h-4 w-4" />} onClick={() => open('correct', 'order.correct')}>
              Correct fulfilment
            </Button>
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
              <p className={cx('flex items-center gap-2', o.customer.trim() ? 'text-ink' : 'text-muted')}>
                <UserIcon className="h-4 w-4 text-muted" aria-hidden /> {customerLabel(o)}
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
        onConfirm={act}
        loading={pending}
        title={`Confirm ${o.ref}?`}
        confirmLabel="Confirm and reserve"
      >
        <p>
          This reserves {qty(units)} units across {o.lines.length} product{o.lines.length === 1 ? '' : 's'} and locks the agreed prices. Every line is checked first. If any product is short, nothing is reserved and the order stays a draft.
        </p>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'fulfil'} onClose={() => setDialog(null)} onConfirm={act} loading={pending} title={`Mark ${o.ref} as fulfilled?`} confirmLabel="Mark fulfilled">
        <p>
          Confirm the customer has received the goods. {qty(units)} units will be deducted from on-hand stock and the reservation released. Partial fulfilment isn't supported. If this is a mistake, only the business owner can correct it.
        </p>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} onConfirm={act} loading={pending} tone="danger" title={`Cancel ${o.ref}?`} confirmLabel="Cancel order">
        <p className="mb-3">{o.status === 'confirmed' ? `The ${qty(units)} reserved units will be released back to available stock.` : 'This is a draft, so no stock is affected.'} Cancelled orders can't be reopened.</p>
        <Field label="Reason" error={reasonError}>
          {(fid, d) => <Textarea id={fid} aria-describedby={d} rows={2} value={reason} invalid={!!reasonError} onChange={(e) => { setReason(e.target.value); setReasonError(undefined); }} placeholder="e.g. Customer changed their mind" />}
        </Field>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'correct'} onClose={() => setDialog(null)} onConfirm={act} loading={pending} tone="danger" title={`Correct fulfilment of ${o.ref}?`} confirmLabel="Record correction">
        <p className="mb-3">Use this only if the order was marked fulfilled by mistake. The original fulfilment stays in the history; a linked correction is added. This is not a customer return.</p>
        <fieldset className="mb-3 space-y-2">
          <legend className="mb-1.5 text-[13px] font-medium text-ink">Did the goods physically leave the shop?</legend>
          {[
            { v: false, label: 'No, the goods are still here', hint: `Reverses the deduction (${qty(units)} units back on hand) and returns the order to Confirmed.` },
            { v: true, label: 'Yes, the goods have left', hint: 'Stock is not restored. Record what physically happened with a stock adjustment.' },
          ].map((opt) => (
            <label key={String(opt.v)} className={cx('flex cursor-pointer gap-2.5 rounded-ctl border p-2.5', goodsLeft === opt.v ? 'border-primary bg-primary-soft' : 'border-line')}>
              <input type="radio" name="goods-left" className="mt-0.5 h-4 w-4 accent-primary" checked={goodsLeft === opt.v} onChange={() => { setGoodsLeft(opt.v); setReasonError(undefined); }} />
              <span>
                <span className="block font-medium text-ink">{opt.label}</span>
                <span className="text-xs">{opt.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field label="What went wrong?" error={reasonError}>
          {(fid, d) => <Textarea id={fid} aria-describedby={d} rows={2} value={reason} invalid={!!reasonError} onChange={(e) => { setReason(e.target.value); setReasonError(undefined); }} placeholder="e.g. Marked the wrong order as collected" />}
        </Field>
      </ConfirmDialog>
      <PriceChangeDialog error={priceError} orderRef={o.ref} onClose={() => setPriceError(null)} onAccept={() => void acceptPrices()} loading={pending} />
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
  const exceptions = orderExceptions(db, o);
  if (exceptions.length)
    return (
      <Alert tone="danger" title="Inventory exception: this order can't be fully supplied from recorded stock">
        {exceptions.map((e) => `${e.product.name}: ${qty(e.reserved)} reserved across ${e.orders.length} order${e.orders.length === 1 ? '' : 's'}, but only ${qty(e.onHand)} on hand after the last count`).join(' · ')}. Contact the customer, then cancel or replace this order, or receive more stock. Nothing is cancelled automatically.
      </Alert>
    );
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
