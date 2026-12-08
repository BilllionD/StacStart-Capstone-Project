import { useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { BarChart3, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { eventAt, inRange, inventoryTotals, orderStats, orderTotal, productRows, reconcile, resolveRange, BUSINESS_TIME_ZONE_LABEL, RANGE_LABELS, type DateRange } from '@/domain/selectors';
import { money, moneyCompact, qty } from '@/domain/format';
import { useApp } from '@/state/store';
import { useActions } from '@/features/actions/ActionsProvider';
import { Card, CardHeader, EmptyState, Stat, Tabs } from '@/ui/primitives';
import { DateRangeFilter, StockBadge } from '@/ui/domain';
import { Page, PageHeader } from '@/ui/page';
import { AuditLog } from './AuditLog';

export function ReportsPage() {
  const { db, user } = useApp();
  const actions = useActions();
  const [range, setRange] = useState<DateRange>({ preset: '30d' });
  const [tab, setTab] = useState<'orders' | 'inventory' | 'audit'>('orders');
  const isOwner = user?.role === 'owner';
  const r = useMemo(() => resolveRange(range), [range]);
  const check = useMemo(() => reconcile(db), [db]);

  if (!actions.allowed('reports.view')) return <Navigate to="/" replace />;
  const label = range.preset === 'custom' ? 'selected period' : RANGE_LABELS[range.preset].toLowerCase();

  return (
    <Page>
      <PageHeader
        title="Reports"
        description={`Figures are calculated directly from your orders and stock movements. Dates use ${BUSINESS_TIME_ZONE_LABEL}.`}
        actions={tab === 'audit' ? undefined : <DateRangeFilter value={range} onChange={setRange} />}
      />

      <details className="mb-5 rounded-card border border-line bg-white p-4 text-[13px] open:pb-4">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-ink">
          <Info className="h-4 w-4 text-primary-text" aria-hidden /> How these figures are defined
        </summary>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-muted sm:grid-cols-2">
          <Def t="Orders created">Orders whose creation date falls in the period, grouped by their current status.</Def>
          <Def t="Fulfilled order value">Sum of agreed line prices for orders fulfilled in the period. It is not profit, and not cash collected.</Def>
          <Def t="Ordered quantity">Units on non-cancelled orders created in the period.</Def>
          <Def t="Fulfilled quantity">Units deducted from stock by orders fulfilled in the period.</Def>
          <Def t="Low stock (available)">Available is above 0 and at or below the product's threshold.</Def>
          <Def t="Out of stock">Available is 0. Units may still be on hand but fully reserved.</Def>
          <Def t="Inventory exception">A physical count left fewer units on hand than are reserved. New reservations are blocked until it's resolved. Shown separately from low stock.</Def>
          <Def t="Date boundaries">Periods run from 00:00 to 23:59 in {BUSINESS_TIME_ZONE_LABEL}. Fulfilled figures use the fulfilment date; drafts and cancelled orders are excluded.</Def>
        </dl>
      </details>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs label="Report type" value={tab} onChange={setTab} items={[{ value: 'orders', label: 'Order report' }, { value: 'inventory', label: 'Inventory report' }, ...(isOwner ? [{ value: 'audit' as const, label: 'Audit log' }] : [])]} className="flex-1" />
        <span className={check.ok ? 'inline-flex items-center gap-1.5 text-xs font-medium text-success-text' : 'inline-flex items-center gap-1.5 text-xs font-medium text-danger-text'} title={check.problems.join('\n')}>
          {check.ok ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <ShieldAlert className="h-4 w-4" aria-hidden />}
          {check.ok ? 'Ledger reconciles: every balance matches its movements' : `${check.problems.length} reconciliation issues`}
        </span>
      </div>

      {tab === 'orders' ? <OrderReport range={r} label={label} /> : tab === 'audit' && isOwner ? <AuditLog /> : <InventoryReport range={r} label={label} />}
    </Page>
  );
}

function Def({ t, children }: { t: string; children: ReactNode }) {
  return (
    <div>
      <dt className="font-medium text-ink">{t}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function OrderReport({ range, label }: { range: { start: number; end: number }; label: string }) {
  const { db } = useApp();
  const s = useMemo(() => orderStats(db, range), [db, range]);

  const series = useMemo(() => {
    const fulfilled = s.fulfilledInPeriod.map((o) => ({ at: new Date(eventAt(o, 'fulfilled')!), v: orderTotal(o) }));
    if (!fulfilled.length) return [];
    const start = range.start > 0 ? new Date(range.start) : new Date(Math.min(...fulfilled.map((f) => f.at.getTime())));
    const end = range.end < Number.MAX_SAFE_INTEGER ? new Date(Math.min(range.end, Date.now())) : new Date();
    const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000));
    const bucketDays = days <= 31 ? 1 : 7;
    const buckets: { label: string; v: number; start: number }[] = [];
    const s0 = new Date(start);
    s0.setHours(0, 0, 0, 0);
    for (let t = s0.getTime(); t <= end.getTime(); t += bucketDays * 86_400_000) {
      buckets.push({ start: t, v: 0, label: new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) });
    }
    for (const f of fulfilled) {
      const idx = Math.floor((f.at.getTime() - s0.getTime()) / (bucketDays * 86_400_000));
      if (buckets[idx]) buckets[idx]!.v += f.v;
    }
    return buckets.slice(-31).map((b) => ({ ...b, bucketDays }));
  }, [s, range]);

  const byProduct = useMemo(() => {
    const m = new Map<string, { name: string; sku: string; units: number; value: number }>();
    for (const o of s.fulfilledInPeriod)
      for (const l of o.lines) {
        const cur = m.get(l.productId) ?? { name: l.productName, sku: l.sku, units: 0, value: 0 };
        cur.units += l.qty;
        cur.value += l.qty * l.unitPrice;
        m.set(l.productId, cur);
      }
    return [...m.values()].sort((a, b) => b.value - a.value);
  }, [s]);

  if (s.createdInPeriod === 0 && s.fulfilledInPeriod.length === 0)
    return (
      <Card>
        <EmptyState icon={<BarChart3 className="h-5 w-5" />} title={`No orders in the ${label}`} description="Choose a longer date range, or create an order to see it here." />
      </Card>
    );

  const max = Math.max(1, ...series.map((b) => b.v));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Orders created" value={s.createdInPeriod} sub={`in the ${label}`} />
        <Stat label="Fulfilled order value" value={moneyCompact(s.fulfilledValue)} title={money(s.fulfilledValue)} sub={`${s.fulfilledInPeriod.length} fulfilled orders`} tone="success" />
        <Stat label="Ordered quantity" value={qty(s.orderedUnits)} sub="units, excluding cancelled" />
        <Stat label="Fulfilled quantity" value={qty(s.fulfilledUnits)} sub="units deducted from stock" />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Orders by status" description={`Created in the ${label}`} />
          <ul className="divide-y divide-line">
            {(['draft', 'confirmed', 'fulfilled', 'cancelled'] as const).map((k) => (
              <li key={k}>
                <Link to={`/orders?status=${k}`} className="flex items-center justify-between px-5 py-3 text-sm hover:bg-canvas/60">
                  <span className="capitalize text-ink">{k}</span>
                  <span className="flex items-center gap-3">
                    <span className="h-1.5 w-24 overflow-hidden rounded-full bg-line" aria-hidden>
                      <span className="block h-full bg-primary" style={{ width: `${s.createdInPeriod ? (s.byStatus[k] / s.createdInPeriod) * 100 : 0}%` }} />
                    </span>
                    <span className="w-6 text-right font-semibold tabular-nums text-ink">{s.byStatus[k]}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Fulfilled order value over time" description={series[0]?.bucketDays === 7 ? 'Weekly totals' : 'Daily totals'} />
          {series.length === 0 ? (
            <EmptyState title="No fulfilled orders in this period" />
          ) : (
            <div className="p-4 sm:p-5">
              <div className="flex h-44 items-end gap-[3px]" role="img" aria-label={`Bar chart of fulfilled order value. Highest: ${money(max)}.`}>
                {series.map((b) => (
                  <div key={b.start} className="group relative flex h-full flex-1 items-end">
                    <div className={b.v ? 'w-full rounded-t-[3px] bg-primary transition-colors group-hover:bg-primary-hover' : 'w-full rounded-t-[3px] bg-line'} style={{ height: b.v ? `${Math.max(4, (b.v / max) * 100)}%` : '2px' }} title={`${b.label}: ${money(b.v)}`} />
                  </div>
                ))}
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-muted">
                <span>{series[0]!.label}</span>
                <span>{series[series.length - 1]!.label}</span>
              </div>
              <table className="sr-only">
                <caption>Fulfilled order value by {series[0]!.bucketDays === 7 ? 'week' : 'day'}</caption>
                <tbody>
                  {series.filter((b) => b.v).map((b) => (
                    <tr key={b.start}>
                      <th>{b.label}</th>
                      <td>{money(b.v)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Fulfilled by product" description="Units and value at agreed prices" />
        {byProduct.length === 0 ? (
          <EmptyState title="Nothing fulfilled in this period" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Product</th>
                  <th className="px-3 text-right font-medium">Units fulfilled</th>
                  <th className="px-3 pr-5 text-right font-medium">Fulfilled value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {byProduct.map((p) => (
                  <tr key={p.sku}>
                    <td className="py-2.5 pl-5 pr-3">
                      <span className="font-medium text-ink">{p.name}</span> <span className="text-xs text-muted">{p.sku}</span>
                    </td>
                    <td className="px-3 text-right tabular-nums text-ink">{qty(p.units)}</td>
                    <td className="px-3 pr-5 text-right tabular-nums text-ink">{money(p.value)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line font-semibold">
                  <td className="py-2.5 pl-5 pr-3 text-ink">Total</td>
                  <td className="px-3 text-right tabular-nums text-ink">{qty(s.fulfilledUnits)}</td>
                  <td className="px-3 pr-5 text-right tabular-nums text-ink">{money(s.fulfilledValue)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function InventoryReport({ range, label }: { range: { start: number; end: number }; label: string }) {
  const { db } = useApp();
  const t = useMemo(() => inventoryTotals(db), [db]);
  const rows = useMemo(() => productRows(db).sort((a, b) => a.name.localeCompare(b.name)), [db]);
  const movement = useMemo(() => {
    const m = new Map<string, { opening: number; receipt: number; adjIn: number; adjOut: number; fulfilment: number }>();
    for (const mv of db.movements) {
      if (!inRange(mv.at, range)) continue;
      const cur = m.get(mv.productId) ?? { opening: 0, receipt: 0, adjIn: 0, adjOut: 0, fulfilment: 0 };
      if (mv.type === 'adjustment') {
        if (mv.qty > 0) cur.adjIn += mv.qty;
        else cur.adjOut += -mv.qty;
      } else if (mv.type === 'fulfilment' || mv.type === 'reversal') cur.fulfilment += -mv.qty; // reversals net off mistaken fulfilments
      else cur[mv.type] += mv.qty;
      m.set(mv.productId, cur);
    }
    return m;
  }, [db, range]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="On hand" value={qty(t.onHand)} sub="units now" tone="neutral" />
        <Stat label="Reserved" value={qty(t.reserved)} sub="units now" />
        <Stat label="Available" value={qty(t.available)} sub="units now" tone="success" />
        <Stat label="Low stock (available)" value={t.low.length} sub={t.exceptions.length ? `products · ${t.exceptions.length} exception${t.exceptions.length === 1 ? '' : 's'}` : 'products'} tone="warning" />
        <Stat label="Out of stock" value={t.out.length} sub="products" tone="danger" />
      </div>

      <Card>
        <CardHeader title="Current stock levels" description="Snapshot as of now. Not affected by the date range." />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2.5 pl-5 pr-3 font-medium">Product</th>
                <th className="px-3 text-right font-medium">On hand</th>
                <th className="px-3 text-right font-medium">Reserved</th>
                <th className="px-3 text-right font-medium">Available</th>
                <th className="px-3 text-right font-medium">Threshold</th>
                <th className="px-3 pr-5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 pl-5 pr-3">
                    <Link to={`/products/${p.id}`} className="font-medium text-ink hover:text-primary-text">
                      {p.name}
                    </Link>{' '}
                    <span className="text-xs text-muted">{p.sku}</span>
                  </td>
                  <td className="px-3 text-right tabular-nums">{qty(p.onHand)}</td>
                  <td className="px-3 text-right tabular-nums text-muted">{qty(p.reserved)}</td>
                  <td className="px-3 text-right font-semibold tabular-nums">{qty(p.available)}</td>
                  <td className="px-3 text-right tabular-nums text-muted">{p.threshold}</td>
                  <td className="px-3 pr-5">
                    <StockBadge status={p.status} level={p} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader title="Stock movement summary" description={`Units moved in the ${label}`} action={<Link to="/inventory?tab=history" className="text-[13px] font-medium text-primary-text hover:underline">Full history</Link>} />
        {movement.size === 0 ? (
          <EmptyState title={`No stock movements in the ${label}`} description="Choose a longer date range." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Product</th>
                  <th className="px-3 text-right font-medium">Opening</th>
                  <th className="px-3 text-right font-medium">Received</th>
                  <th className="px-3 text-right font-medium">Adjusted +</th>
                  <th className="px-3 text-right font-medium">Adjusted −</th>
                  <th className="px-3 pr-5 text-right font-medium">Fulfilled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[...movement.entries()].map(([pid, m]) => {
                  const p = db.products.find((x) => x.id === pid);
                  return (
                    <tr key={pid}>
                      <td className="py-2.5 pl-5 pr-3 font-medium text-ink">
                        {p?.name}
                        {p?.archived && <span className="ml-1 text-xs font-normal text-muted">(archived)</span>}
                      </td>
                      <td className="px-3 text-right tabular-nums text-muted">{m.opening || '—'}</td>
                      <td className="px-3 text-right tabular-nums text-success-text">{m.receipt ? `+${m.receipt}` : '—'}</td>
                      <td className="px-3 text-right tabular-nums text-success-text">{m.adjIn ? `+${m.adjIn}` : '—'}</td>
                      <td className="px-3 text-right tabular-nums text-danger-text">{m.adjOut ? `−${m.adjOut}` : '—'}</td>
                      <td className="px-3 pr-5 text-right tabular-nums text-danger-text">{m.fulfilment ? `−${m.fulfilment}` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
