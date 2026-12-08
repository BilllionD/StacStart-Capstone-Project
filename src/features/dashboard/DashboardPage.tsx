import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  Ban,
  Boxes,
  CheckCircle2,
  CircleDollarSign,
  ClipboardCheck,
  FilePen,
  Package,
  PackageCheck,
  PackagePlus,
  Plus,
  ReceiptText,
  SlidersHorizontal,
  Truck,
  Lock,
  Undo2,
} from 'lucide-react';
import { activityFeed, inRange, inventoryTotals, orderStats, resolveRange, userName, BUSINESS_TIME_ZONE, BUSINESS_TIME_ZONE_LABEL, RANGE_LABELS, type ActivityKind, type DateRange } from '@/domain/selectors';
import { ExceptionAlerts } from '@/features/inventory/ExceptionAlerts';
import { greeting, money, moneyCompact, qty, relative } from '@/domain/format';
import type { OrderStatus } from '@/domain/types';
import { useApp } from '@/state/store';
import { useActions } from '@/features/actions/ActionsProvider';
import { Button, Card, CardHeader, EmptyState, Skeleton, Stat } from '@/ui/primitives';
import { DateRangeFilter, ORDER_LABEL, QtyChange, StockBadge } from '@/ui/domain';
import { Page, useFakeLoad } from '@/ui/page';
import { cx } from '@/ui/cx';

const ACTIVITY_ICON: Record<ActivityKind, { icon: typeof Package; cls: string }> = {
  opening: { icon: Package, cls: 'bg-fill text-muted' },
  receipt: { icon: ArrowDownToLine, cls: 'bg-success-soft text-success-text' },
  adjustment: { icon: SlidersHorizontal, cls: 'bg-warning-soft text-warning-text' },
  fulfilment: { icon: Truck, cls: 'bg-success-soft text-success-text' },
  reversal: { icon: Undo2, cls: 'bg-warning-soft text-warning-text' },
  'order.corrected': { icon: Undo2, cls: 'bg-warning-soft text-warning-text' },
  'order.created': { icon: FilePen, cls: 'bg-fill text-muted' },
  'order.edited': { icon: FilePen, cls: 'bg-fill text-muted' },
  'order.confirmed': { icon: ClipboardCheck, cls: 'bg-info-soft text-info-text' },
  'order.fulfilled': { icon: PackageCheck, cls: 'bg-success-soft text-success-text' },
  'order.cancelled': { icon: Ban, cls: 'bg-danger-soft text-danger-text' },
};

export function ActivityIcon({ kind }: { kind: ActivityKind }) {
  const { icon: Icon, cls } = ACTIVITY_ICON[kind];
  return (
    <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', cls)}>
      <Icon className="h-4 w-4" aria-hidden />
    </span>
  );
}

const STATUS_BAR: Record<OrderStatus, string> = { draft: 'bg-field', confirmed: 'bg-primary', fulfilled: 'bg-success', cancelled: 'bg-danger' };

export function DashboardPage() {
  const { db, user } = useApp();
  const actions = useActions();
  const [range, setRange] = useState<DateRange>({ preset: '30d' });
  const loading = useFakeLoad();
  const r = useMemo(() => resolveRange(range), [range]);
  const inv = useMemo(() => inventoryTotals(db), [db]);
  const os = useMemo(() => orderStats(db, r), [db, r]);
  const canSeeAll = actions.allowed('activity.viewAll');
  // Sales value is report data: only shown to people who can view Reports.
  const canSeeSales = actions.allowed('reports.view');
  const feed = useMemo(() => activityFeed(db).filter((a) => inRange(a.at, r) && (canSeeAll || a.userId === user.id)).slice(0, 8), [db, r, canSeeAll, user.id]);
  const attention = [...inv.exceptions, ...inv.out, ...inv.low].slice(0, 5);
  const periodLabel = range.preset === 'custom' ? 'selected period' : RANGE_LABELS[range.preset].toLowerCase();
  const empty = db.products.length === 0;

  return (
    <Page>
      <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-primary-text">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: BUSINESS_TIME_ZONE })}</p>
          <h1 className="text-h1 text-ink">
            {greeting()}, {user.name.split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm text-muted">Here's what needs your attention at {db.business.name}.</p>
        </div>
        <div className="flex flex-col gap-1 sm:items-end">
          <DateRangeFilter value={range} onChange={setRange} />
          <p className="text-xs text-muted">Dates use {BUSINESS_TIME_ZONE_LABEL}</p>
        </div>
      </div>

      {/* Quick actions */}
      <Card className="mb-5 flex flex-col gap-3 bg-primary-soft/50 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0">
          <h2 className="text-h3 text-ink">Quick actions</h2>
          <p className="text-[13px] text-muted">Common tasks, one tap away</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
          <Button onClick={actions.addProduct} locked={!actions.allowed('product.create')} icon={<PackagePlus className="h-4 w-4" />}>
            Add product
          </Button>
          <Button onClick={() => actions.receiveStock()} locked={!actions.allowed('stock.receive')} icon={<ArrowDownToLine className="h-4 w-4" />}>
            Receive stock
          </Button>
          <Button onClick={() => actions.adjustStock()} locked={!actions.allowed('stock.adjust')} icon={<SlidersHorizontal className="h-4 w-4" />}>
            Adjust stock
          </Button>
          <Button variant="primary" onClick={() => actions.createOrder()} locked={!actions.allowed('order.create')} icon={<Plus className="h-4 w-4" />}>
            Create order
          </Button>
        </div>
      </Card>

      {empty ? (
        <Card>
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title="Add your first product to get started"
            description="Your dashboard fills in as you add products, receive stock and take orders."
            action={<Button variant="primary" onClick={actions.addProduct}>Add product</Button>}
          />
        </Card>
      ) : (
        <>
          {/* Summary: snapshot vs period clearly separated */}
          <ExceptionAlerts className="mb-5" />

          <section aria-labelledby="now-h" className="mb-5">
            <h2 id="now-h" className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
              Right now
            </h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[118px] rounded-card" />)
              ) : (
                <>
                  <Stat label="Active products" value={qty(inv.products)} sub="Not archived" icon={<Package className="h-4 w-4" />} />
                  <Stat label="On-hand units" value={qty(inv.onHand)} sub="Physically in store" icon={<Boxes className="h-4 w-4" />} tone="neutral" />
                  <Stat label="Reserved units" value={qty(inv.reserved)} sub="Held for confirmed orders" icon={<Lock className="h-4 w-4" />} />
                  <Stat label="Available units" value={qty(inv.available)} sub="On hand − reserved" icon={<CheckCircle2 className="h-4 w-4" />} tone="success" />
                  <Stat label="Confirmed orders" value={qty(os.openNow.confirmed)} sub={`Awaiting fulfilment · ${os.openNow.draft} draft${os.openNow.draft === 1 ? '' : 's'}`} icon={<ReceiptText className="h-4 w-4" />} />
                  <Stat
                    label="Low stock (available)"
                    value={qty(inv.low.length + inv.out.length)}
                    sub={inv.exceptions.length ? `${inv.out.length} out · ${inv.exceptions.length} exception${inv.exceptions.length === 1 ? '' : 's'}` : `${inv.out.length} out of stock`}
                    icon={<AlertTriangle className="h-4 w-4" />}
                    tone={inv.out.length || inv.exceptions.length ? 'danger' : 'warning'}
                  />
                </>
              )}
            </div>
          </section>

          <div className="mb-5 grid gap-5 lg:grid-cols-3">
            {/* Period figures */}
            <Card className="lg:col-span-1">
              <CardHeader title="Orders" description={`Created in the ${periodLabel}`} action={<Link to="/orders" className="text-[13px] font-medium text-primary-text hover:underline">View all</Link>} />
              <div className="p-4 sm:p-5">
                {canSeeSales ? (
                  <>
                    <div className="flex items-baseline justify-between">
                      <span className="text-[13px] text-muted">Fulfilled order value</span>
                      <CircleDollarSign className="h-4 w-4 text-muted" aria-hidden />
                    </div>
                    <p className="mt-1 text-2xl font-semibold tabular-nums text-ink" title={money(os.fulfilledValue)}>
                      {moneyCompact(os.fulfilledValue)}
                    </p>
                    <p className="text-xs text-muted">
                      {os.fulfilledInPeriod.length} order{os.fulfilledInPeriod.length === 1 ? '' : 's'} fulfilled in the {periodLabel}. Order value, not profit or cash collected.
                    </p>
                  </>
                ) : (
                  <>
                    <span className="text-[13px] text-muted">Orders fulfilled</span>
                    <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{qty(os.fulfilledInPeriod.length)}</p>
                    <p className="text-xs text-muted">Fulfilled in the {periodLabel}.</p>
                  </>
                )}

                {os.createdInPeriod > 0 ? (
                  <>
                    <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-line" role="img" aria-label={`Order status split: ${(['draft', 'confirmed', 'fulfilled', 'cancelled'] as const).map((s) => `${os.byStatus[s]} ${s}`).join(', ')}`}>
                      {(['fulfilled', 'confirmed', 'draft', 'cancelled'] as const).map((s) => (
                        <span key={s} className={STATUS_BAR[s]} style={{ width: `${(os.byStatus[s] / os.createdInPeriod) * 100}%` }} />
                      ))}
                    </div>
                    <ul className="mt-3 space-y-0.5">
                      {(['draft', 'confirmed', 'fulfilled', 'cancelled'] as const).map((s) => (
                        <li key={s}>
                          <Link to={`/orders?status=${s}`} className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-canvas">
                            <span className="flex items-center gap-2 text-ink">
                              <span className={cx('h-2.5 w-2.5 rounded-sm', STATUS_BAR[s])} aria-hidden /> {ORDER_LABEL[s]}
                            </span>
                            <span className="font-semibold tabular-nums text-ink">{os.byStatus[s]}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="mt-5 rounded-ctl bg-canvas p-4 text-center text-[13px] text-muted">No orders were created in the {periodLabel}.</p>
                )}
              </div>
            </Card>

            {/* Inventory attention */}
            <Card className="lg:col-span-2">
              <CardHeader
                title="Inventory attention"
                description="Products at or below their low-stock threshold. Bars compare available stock with 2× the threshold."
                action={
                  <Link to="/inventory?filter=attention" className="inline-flex items-center gap-1 text-[13px] font-medium text-primary-text hover:underline">
                    View inventory <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                }
              />
              {attention.length === 0 ? (
                <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="All products are well stocked" description="Nothing is at or below its threshold right now." />
              ) : (
                <ul className="divide-y divide-line">
                  {attention.map((p) => {
                    const pct = Math.min(100, (p.available / Math.max(1, p.threshold * 2)) * 100);
                    return (
                      <li key={p.id}>
                        <Link to={`/products/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-canvas/60 sm:px-5">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-ink">{p.name}</p>
                            <p className="text-xs text-muted">
                              {p.sku} · threshold {p.threshold}
                            </p>
                          </div>
                          <div className="hidden w-40 sm:block" aria-hidden>
                            <div className="h-1.5 rounded-full bg-line">
                              <div className={cx('h-1.5 rounded-full', p.status === 'out' || p.status === 'exception' ? 'bg-danger' : 'bg-warning')} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                          <div className="w-[118px] text-right">
                            <p className="text-sm font-semibold tabular-nums text-ink">{p.available} available</p>
                            {p.reserved > 0 && <p className="text-xs text-muted">{p.reserved} reserved</p>}
                          </div>
                          <StockBadge status={p.status} level={p} />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          {/* Recent activity */}
          <Card>
            <CardHeader
              title="Recent activity"
              description={canSeeAll ? `Stock and order events in the ${periodLabel}` : `Your stock and order events in the ${periodLabel}`}
              action={
                <Link to="/inventory?tab=history" className="text-[13px] font-medium text-primary-text hover:underline">
                  Stock history
                </Link>
              }
            />
            {feed.length === 0 ? (
              <EmptyState title="No activity in this period" description="Try a longer date range." />
            ) : (
              <ul className="divide-y divide-line">
                {feed.map((a) => (
                  <li key={a.id}>
                    <Link to={a.orderId ? `/orders/${a.orderId}` : a.productId ? `/products/${a.productId}` : '#'} className="flex items-center gap-3 px-4 py-3 hover:bg-canvas/60 sm:px-5">
                      <ActivityIcon kind={a.kind} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-ink">{a.title}</p>
                        <p className="truncate text-xs text-muted">
                          {a.subtitle} · {userName(db, a.userId)}
                        </p>
                      </div>
                      {a.qty !== undefined && <QtyChange n={a.qty} />}
                      <time dateTime={a.at} className="hidden w-24 text-right text-xs text-muted sm:block" title={new Date(a.at).toLocaleString()}>
                        {relative(a.at)}
                      </time>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </Page>
  );
}
