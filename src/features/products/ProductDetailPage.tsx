import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Archive, ArrowDownToLine, ArrowLeft, ArchiveRestore, Pencil, Plus, SlidersHorizontal } from 'lucide-react';
import { customerLabel, stockStatus, stockOf, userName } from '@/domain/selectors';
import { dateOnly, dateTime, money, qty } from '@/domain/format';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { useActions } from '@/features/actions/ActionsProvider';
import { ConfirmDialog } from '@/ui/overlays';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Pagination, Tabs, usePaged } from '@/ui/primitives';
import { MOVEMENT_LABEL, OrderBadge, ProductThumb, QtyChange, StockBadge, StockTriplet } from '@/ui/domain';
import { Page } from '@/ui/page';
import { ExceptionAlerts } from '@/features/inventory/ExceptionAlerts';

export function ProductDetailPage() {
  const { id } = useParams();
  const { db, run } = useApp();
  const actions = useActions();
  const [tab, setTab] = useState<'movements' | 'orders'>('movements');
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [page, setPage] = useState(1);
  const { pending, submit } = useSubmit();

  const p = db.products.find((x) => x.id === id);
  const movements = useMemo(() => db.movements.filter((m) => m.productId === id).sort((a, b) => b.at.localeCompare(a.at)), [db, id]);
  const orders = useMemo(() => db.orders.filter((o) => o.lines.some((l) => l.productId === id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db, id]);
  const pagedMoves = usePaged(movements, page);

  if (!p)
    return (
      <Page>
        <EmptyState title="Product not found" description="It may have been removed, or the link is wrong." action={<Link to="/products" className="text-sm font-medium text-primary-text">Back to products</Link>} />
      </Page>
    );

  const level = stockOf(db, p.id);
  const status = stockStatus(level, p.threshold);

  const doArchive = () =>
    submit((key) => {
      const r = run({ type: p.archived ? 'product.restore' : 'product.archive', id: p.id }, { key });
      setConfirmArchive(false);
      return r;
    });

  return (
    <Page>
      <Link to="/products" className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Products
      </Link>

      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <ProductThumb name={p.name} archived={p.archived} />
          <div>
            <h1 className="text-h1 text-ink">{p.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
              <span>{p.sku}</span>·<span>{p.category}</span>·<span>{money(p.price)}</span>
              {p.archived ? <Badge>Archived</Badge> : <StockBadge status={status} level={level} />}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {!p.archived && (
            <>
              <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => actions.createOrder(p.id)} locked={!actions.allowed('order.create')}>
                Create order
              </Button>
              <Button icon={<ArrowDownToLine className="h-4 w-4" />} onClick={() => actions.receiveStock(p.id)} locked={!actions.allowed('stock.receive')}>
                Receive
              </Button>
              <Button icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => actions.adjustStock(p.id)} locked={!actions.allowed('stock.adjust')}>
                Adjust
              </Button>
              <Button icon={<Pencil className="h-4 w-4" />} onClick={() => actions.editProduct(p.id)} locked={!actions.allowed('product.edit')}>
                Edit
              </Button>
            </>
          )}
          <Button
            variant={p.archived ? 'secondary' : 'danger-ghost'}
            icon={p.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
            locked={!actions.allowed('product.archive')}
            onClick={() => actions.guard('product.archive', () => setConfirmArchive(true))}
          >
            {p.archived ? 'Restore' : 'Archive'}
          </Button>
        </div>
      </div>

      {p.archived && (
        <Alert tone="warning" className="mb-5" title={`Archived on ${dateOnly(p.archivedAt!)}`}>
          This product is hidden from the catalogue and can't be ordered or restocked. Its stock history and past orders stay readable below.
        </Alert>
      )}

      <ExceptionAlerts productId={p.id} className="mb-5" />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Inventory" description="Available = on hand − reserved" />
          <div className="p-4 sm:p-5">
            <StockTriplet level={level} />
            <p className="mt-3 text-[13px] text-muted">
              Low stock (available) when available is at or below <span className="font-medium text-ink">{p.threshold}</span>.
              {level.reserved > 0 && ` ${level.reserved} units are held for confirmed orders until they're fulfilled or cancelled.`}
            </p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Details" />
          <dl className="divide-y divide-line text-sm">
            {[
              ['Selling price', money(p.price)],
              ['Category', p.category],
              ['Added', `${dateOnly(p.createdAt)} by ${userName(db, p.createdBy)}`],
              ['Description', p.description ?? '—'],
            ].map(([k, v]) => (
              <div key={k} className="flex gap-4 px-4 py-2.5 sm:px-5">
                <dt className="w-28 shrink-0 text-muted">{k}</dt>
                <dd className="text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <Card className="mt-5">
        <div className="px-4 pt-3 sm:px-5">
          <Tabs
            label="Product history"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'movements', label: 'Stock movements', count: movements.length },
              { value: 'orders', label: 'Orders', count: orders.length },
            ]}
          />
        </div>
        {tab === 'movements' ? (
          movements.length === 0 ? (
            <EmptyState title="No stock movements yet" description="Receive stock to record the first movement." />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-muted">
                      <th className="py-2.5 pl-5 pr-3 font-medium">Date</th>
                      <th className="px-3 font-medium">Type</th>
                      <th className="px-3 text-right font-medium">Change</th>
                      <th className="px-3 text-right font-medium">Balance</th>
                      <th className="px-3 font-medium">Reason / reference</th>
                      <th className="px-3 pr-5 font-medium">By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pagedMoves.rows.map((m) => (
                      <tr key={m.id}>
                        <td className="whitespace-nowrap py-2.5 pl-5 pr-3 text-muted">{dateTime(m.at)}</td>
                        <td className="px-3 text-ink">{MOVEMENT_LABEL[m.type]}</td>
                        <td className="px-3 text-right">
                          <QtyChange n={m.qty} />
                        </td>
                        <td className="whitespace-nowrap px-3 text-right tabular-nums text-muted">
                          {qty(m.prevBalance)} → <span className="font-medium text-ink">{qty(m.newBalance)}</span>
                        </td>
                        <td className="px-3 text-muted">
                          {m.orderId ? (
                            <Link to={`/orders/${m.orderId}`} className="font-medium text-primary-text hover:underline">
                              {m.reference}
                            </Link>
                          ) : (
                            [m.reason, m.reference].filter(Boolean).join(' · ') || '—'
                          )}
                        </td>
                        <td className="px-3 pr-5 text-muted">{userName(db, m.userId)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination {...pagedMoves} onChange={setPage} />
            </>
          )
        ) : orders.length === 0 ? (
          <EmptyState title="No orders include this product yet" />
        ) : (
          <ul className="divide-y divide-line">
            {orders.map((o) => {
              const line = o.lines.find((l) => l.productId === p.id)!;
              return (
                <li key={o.id}>
                  <Link to={`/orders/${o.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-canvas/60 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink">
                        {o.ref} · {customerLabel(o)}
                      </p>
                      <p className="text-xs text-muted">{dateOnly(o.createdAt)}</p>
                    </div>
                    <div className="text-right text-sm">
                      <p className="tabular-nums text-ink">
                        {line.qty} × {money(line.unitPrice)}
                      </p>
                      {line.unitPrice !== p.price && <p className="text-[11px] text-muted">agreed price (now {money(p.price)})</p>}
                    </div>
                    <OrderBadge status={o.status} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => void doArchive()}
        loading={pending}
        tone={p.archived ? 'primary' : 'danger'}
        title={p.archived ? `Restore ${p.name}?` : `Archive ${p.name}?`}
        confirmLabel={p.archived ? 'Restore product' : 'Archive product'}
      >
        {p.archived ? (
          <p>It will return to the catalogue and can be ordered and restocked again.</p>
        ) : (
          <p>
            It will be hidden from the catalogue and can't be ordered or restocked. Stock history and past orders are kept.{' '}
            {level.reserved > 0 && <strong className="text-danger-text">It has {level.reserved} reserved units, so archiving will be blocked.</strong>}
          </p>
        )}
      </ConfirmDialog>
    </Page>
  );
}
