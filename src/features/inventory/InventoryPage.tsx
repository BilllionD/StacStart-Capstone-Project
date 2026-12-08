import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowDownToLine, Boxes, CheckCircle2, History, Lock, PackageX, SlidersHorizontal } from 'lucide-react';
import { inRange, inventoryTotals, productRows, resolveRange, userName, type DateRange } from '@/domain/selectors';
import { dateTime, qty } from '@/domain/format';
import type { MovementType } from '@/domain/types';
import { useApp } from '@/state/store';
import { ExceptionAlerts } from './ExceptionAlerts';
import { useActions } from '@/features/actions/ActionsProvider';
import { Button, Card, EmptyState, Pagination, SearchInput, Select, Stat, TableSkeleton, Tabs, usePaged } from '@/ui/primitives';
import { DateRangeFilter, MOVEMENT_LABEL, ProductThumb, QtyChange, StockBadge } from '@/ui/domain';
import { Page, PageHeader, useFakeLoad } from '@/ui/page';

type LevelFilter = 'all' | 'attention' | 'exception' | 'low' | 'out';

export function InventoryPage() {
  const { db } = useApp();
  const actions = useActions();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'history' ? 'history' : 'levels';
  const t = useMemo(() => inventoryTotals(db), [db]);

  return (
    <Page>
      <PageHeader
        title="Inventory"
        description="On hand is what's physically in the store. Reserved is held for confirmed orders. Available is what you can still sell."
        actions={
          <>
            <Button icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => actions.adjustStock()} locked={!actions.allowed('stock.adjust')}>
              Adjust stock
            </Button>
            <Button variant="primary" icon={<ArrowDownToLine className="h-4 w-4" />} onClick={() => actions.receiveStock()} locked={!actions.allowed('stock.receive')}>
              Receive stock
            </Button>
          </>
        }
      />

      <ExceptionAlerts className="mb-5" />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="On hand" value={qty(t.onHand)} sub="Units in store" icon={<Boxes className="h-4 w-4" />} tone="neutral" />
        <Stat label="Reserved" value={qty(t.reserved)} sub="For confirmed orders" icon={<Lock className="h-4 w-4" />} />
        <Stat label="Available" value={qty(t.available)} sub="Free to sell" icon={<CheckCircle2 className="h-4 w-4" />} tone="success" />
        <Stat label="Low stock (available)" value={t.low.length} sub="Available at or below threshold" icon={<AlertTriangle className="h-4 w-4" />} tone="warning" />
        <Stat label="Out of stock" value={t.out.length} sub="Nothing available" icon={<PackageX className="h-4 w-4" />} tone="danger" />
      </div>

      <Card>
        <div className="px-4 pt-3 sm:px-5">
          <Tabs
            label="Inventory views"
            value={tab}
            onChange={(v) => setParams(v === 'history' ? { tab: 'history' } : {})}
            items={[
              { value: 'levels', label: 'Stock levels' },
              { value: 'history', label: 'Movement history', count: db.movements.length },
            ]}
          />
        </div>
        {tab === 'levels' ? <Levels initial={(params.get('filter') as LevelFilter) ?? 'all'} /> : <HistoryTable />}
      </Card>
    </Page>
  );
}

function Levels({ initial }: { initial: LevelFilter }) {
  const { db } = useApp();
  const actions = useActions();
  const loading = useFakeLoad();
  const [filter, setFilter] = useState<LevelFilter>(initial);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const order = { exception: 0, out: 1, low: 2, ok: 3 };
    return productRows(db)
      .filter((p) => (filter === 'all' ? true : filter === 'attention' ? p.status !== 'ok' : p.status === filter))
      .filter((p) => !s || p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s))
      .sort((a, b) => order[a.status] - order[b.status] || a.available - b.available);
  }, [db, filter, q]);
  const paged = usePaged(rows, page);

  return (
    <>
      <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:p-4">
        <SearchInput aria-label="Search stock" placeholder="Search by name or SKU" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="sm:max-w-xs sm:flex-1" />
        <Select aria-label="Filter stock levels" value={filter} onChange={(e) => { setFilter(e.target.value as LevelFilter); setPage(1); }} className="sm:w-52">
          <option value="all">All products</option>
          <option value="attention">Needs attention</option>
          <option value="exception">Inventory exceptions</option>
          <option value="low">Low stock (available) only</option>
          <option value="out">Out of stock only</option>
        </Select>
      </div>
      {loading ? (
        <TableSkeleton />
      ) : rows.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title={filter === 'all' ? 'No products found' : 'Nothing needs attention'} description={filter === 'all' ? 'Try another search.' : 'All products are above their low-stock threshold.'} />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Product</th>
                  <th className="px-3 text-right font-medium">On hand</th>
                  <th className="px-3 text-right font-medium">Reserved</th>
                  <th className="px-3 text-right font-medium">Available</th>
                  <th className="px-3 text-right font-medium">Threshold</th>
                  <th className="px-3 font-medium">Status</th>
                  <th className="px-3 pr-5 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {paged.rows.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pl-5 pr-3">
                      <Link to={`/products/${p.id}`} className="flex items-center gap-3">
                        <ProductThumb name={p.name} />
                        <span>
                          <span className="block font-medium text-ink hover:text-primary-text">{p.name}</span>
                          <span className="text-xs text-muted">{p.sku}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 text-right tabular-nums text-ink">{qty(p.onHand)}</td>
                    <td className="px-3 text-right tabular-nums text-muted">{qty(p.reserved)}</td>
                    <td className="px-3 text-right font-semibold tabular-nums text-ink">{qty(p.available)}</td>
                    <td className="px-3 text-right tabular-nums text-muted">{p.threshold}</td>
                    <td className="px-3">
                      <StockBadge status={p.status} level={p} />
                    </td>
                    <td className="px-3 pr-5">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => actions.receiveStock(p.id)} locked={!actions.allowed('stock.receive')} aria-label={`Receive stock for ${p.name}`}>
                          Receive
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => actions.adjustStock(p.id)} locked={!actions.allowed('stock.adjust')} aria-label={`Adjust stock for ${p.name}`}>
                          Adjust
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-line md:hidden">
            {paged.rows.map((p) => (
              <li key={p.id} className="px-4 py-3">
                <Link to={`/products/${p.id}`} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">{p.name}</span>
                    <span className="text-xs text-muted">{p.sku}</span>
                  </span>
                  <StockBadge status={p.status} level={p} />
                </Link>
                <div className="mt-2 grid grid-cols-3 rounded-ctl bg-canvas py-2 text-center text-xs text-muted">
                  <span>
                    <span className="block text-sm font-semibold text-ink">{p.onHand}</span>on hand
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-ink">{p.reserved}</span>reserved
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-primary-text">{p.available}</span>available
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button size="md" onClick={() => actions.receiveStock(p.id)} locked={!actions.allowed('stock.receive')}>
                    Receive
                  </Button>
                  <Button size="md" onClick={() => actions.adjustStock(p.id)} locked={!actions.allowed('stock.adjust')}>
                    Adjust
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <Pagination {...paged} onChange={setPage} />
        </>
      )}
    </>
  );
}

function HistoryTable() {
  const { db } = useApp();
  const [range, setRange] = useState<DateRange>({ preset: 'all' });
  const [type, setType] = useState<MovementType | 'all'>('all');
  const [productId, setProductId] = useState('all');
  const [page, setPage] = useState(1);
  const r = useMemo(() => resolveRange(range), [range]);
  const productName = (id: string) => db.products.find((p) => p.id === id);
  const rows = useMemo(
    () =>
      db.movements
        .filter((m) => inRange(m.at, r) && (type === 'all' || m.type === type) && (productId === 'all' || m.productId === productId))
        .sort((a, b) => b.at.localeCompare(a.at)),
    [db, r, type, productId],
  );
  const paged = usePaged(rows, page, 12);
  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); };

  return (
    <>
      <div className="flex flex-col gap-2 border-b border-line p-3 sm:p-4 lg:flex-row lg:flex-wrap lg:items-center">
        <Select aria-label="Filter by product" value={productId} onChange={(e) => reset(setProductId)(e.target.value)} className="lg:w-56">
          <option value="all">All products</option>
          {db.products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.archived ? ' (archived)' : ''}
            </option>
          ))}
        </Select>
        <Select aria-label="Filter by movement type" value={type} onChange={(e) => reset(setType)(e.target.value as MovementType | 'all')} className="lg:w-48">
          <option value="all">All movement types</option>
          {(Object.keys(MOVEMENT_LABEL) as MovementType[]).map((k) => (
            <option key={k} value={k}>
              {MOVEMENT_LABEL[k]}
            </option>
          ))}
        </Select>
        <DateRangeFilter value={range} onChange={reset(setRange)} />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<History className="h-5 w-5" />} title="No stock movements for these filters" description="Try another product, type or date range." />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Date &amp; time</th>
                  <th className="px-3 font-medium">Product</th>
                  <th className="px-3 font-medium">Movement</th>
                  <th className="px-3 text-right font-medium">Change</th>
                  <th className="px-3 text-right font-medium">Previous</th>
                  <th className="px-3 text-right font-medium">New</th>
                  <th className="px-3 font-medium">Reason / reference</th>
                  <th className="px-3 pr-5 font-medium">User</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {paged.rows.map((m) => {
                  const p = productName(m.productId);
                  return (
                    <tr key={m.id}>
                      <td className="whitespace-nowrap py-2.5 pl-5 pr-3 text-muted">{dateTime(m.at)}</td>
                      <td className="px-3">
                        <Link to={`/products/${m.productId}`} className="font-medium text-ink hover:text-primary-text">
                          {p?.name ?? 'Unknown'}
                        </Link>
                        {p?.archived && <span className="ml-1.5 text-xs text-muted">(archived)</span>}
                      </td>
                      <td className="px-3 text-ink">{MOVEMENT_LABEL[m.type]}</td>
                      <td className="px-3 text-right">
                        <QtyChange n={m.qty} />
                      </td>
                      <td className="px-3 text-right tabular-nums text-muted">{qty(m.prevBalance)}</td>
                      <td className="px-3 text-right font-medium tabular-nums text-ink">{qty(m.newBalance)}</td>
                      <td className="max-w-[220px] px-3 text-muted">
                        {m.orderId ? (
                          <Link to={`/orders/${m.orderId}`} className="font-medium text-primary-text hover:underline">
                            {m.reference}
                          </Link>
                        ) : (
                          <span className="line-clamp-2">{[m.reason, m.reference].filter(Boolean).join(' · ') || '—'}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 pr-5 text-muted">{userName(db, m.userId)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-line md:hidden">
            {paged.rows.map((m) => (
              <li key={m.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink">{productName(m.productId)?.name}</p>
                  <p className="text-xs text-muted">
                    {MOVEMENT_LABEL[m.type]} · {m.prevBalance} → {m.newBalance}
                  </p>
                  <p className="text-xs text-muted">
                    {dateTime(m.at)} · {userName(db, m.userId)}
                  </p>
                  {(m.reason || m.reference) && <p className="mt-0.5 text-xs text-muted">{[m.reason, m.reference].filter(Boolean).join(' · ')}</p>}
                </div>
                <QtyChange n={m.qty} />
              </li>
            ))}
          </ul>
          <Pagination {...paged} onChange={setPage} />
        </>
      )}
    </>
  );
}
