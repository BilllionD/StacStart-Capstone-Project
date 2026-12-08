import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, ReceiptText } from 'lucide-react';
import { customerLabel, inRange, orderTotal, resolveRange, userName, type DateRange } from '@/domain/selectors';
import { dateOnly, money } from '@/domain/format';
import type { OrderStatus } from '@/domain/types';
import { useApp } from '@/state/store';
import { useActions } from '@/features/actions/ActionsProvider';
import { Button, Card, EmptyState, Pagination, SearchInput, TableSkeleton, Tabs, usePaged } from '@/ui/primitives';
import { DateRangeFilter, OrderBadge } from '@/ui/domain';
import { Page, PageHeader, useFakeLoad } from '@/ui/page';

type Filter = 'all' | OrderStatus;

export function OrdersPage() {
  const { db } = useApp();
  const actions = useActions();
  const navigate = useNavigate();
  const loading = useFakeLoad();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') as Filter) || 'all';
  const [q, setQ] = useState('');
  const [range, setRange] = useState<DateRange>({ preset: 'all' });
  const [page, setPage] = useState(1);
  const r = useMemo(() => resolveRange(range), [range]);

  const base = useMemo(() => {
    const s = q.trim().toLowerCase();
    return db.orders
      .filter((o) => inRange(o.createdAt, r))
      .filter((o) => !s || o.ref.toLowerCase().includes(s) || o.customer.toLowerCase().includes(s) || o.lines.some((l) => l.productName.toLowerCase().includes(s)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [db, q, r]);
  const counts = useMemo(() => {
    const c = { all: base.length, draft: 0, confirmed: 0, fulfilled: 0, cancelled: 0 };
    for (const o of base) c[o.status]++;
    return c;
  }, [base]);
  const rows = status === 'all' ? base : base.filter((o) => o.status === status);
  const paged = usePaged(rows, page);

  return (
    <Page>
      <PageHeader
        title="Orders"
        description="Drafts don't hold stock. Confirming reserves it. Fulfilling deducts it."
        actions={
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => actions.createOrder()} locked={!actions.allowed('order.create')}>
            Create order
          </Button>
        }
      />
      <Card>
        <div className="px-4 pt-3 sm:px-5">
          <Tabs
            label="Order status"
            value={status}
            onChange={(v) => { setParams(v === 'all' ? {} : { status: v }); setPage(1); }}
            items={(['all', 'draft', 'confirmed', 'fulfilled', 'cancelled'] as const).map((s) => ({ value: s, label: s === 'all' ? 'All orders' : s[0]!.toUpperCase() + s.slice(1), count: counts[s] }))}
          />
        </div>
        <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:items-center sm:p-4">
          <SearchInput aria-label="Search orders" placeholder="Search order, customer or product" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="sm:max-w-xs sm:flex-1" />
          <DateRangeFilter value={range} onChange={(v) => { setRange(v); setPage(1); }} />
        </div>
        {loading ? (
          <TableSkeleton />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="h-5 w-5" />}
            title={db.orders.length === 0 ? 'No orders yet' : 'No orders match these filters'}
            description={db.orders.length === 0 ? 'Create your first order. Save it as a draft or confirm it to reserve stock.' : 'Try another status, search or date range.'}
            action={db.orders.length === 0 ? <Button variant="primary" onClick={() => actions.createOrder()}>Create order</Button> : undefined}
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="py-2.5 pl-5 pr-3 font-medium">Order</th>
                    <th className="px-3 font-medium">Customer</th>
                    <th className="px-3 font-medium">Created</th>
                    <th className="px-3 text-right font-medium">Products</th>
                    <th className="px-3 text-right font-medium">Order value</th>
                    <th className="px-3 font-medium">Status</th>
                    <th className="px-3 pr-5 font-medium">Created by</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {paged.rows.map((o) => (
                    <tr key={o.id} className="cursor-pointer hover:bg-canvas/60" onClick={() => navigate(`/orders/${o.id}`)}>
                      <td className="py-3 pl-5 pr-3">
                        <Link to={`/orders/${o.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-ink hover:text-primary-text hover:underline">
                          {o.ref}
                        </Link>
                      </td>
                      <td className={o.customer.trim() ? "px-3 text-ink" : "px-3 text-muted"}>{customerLabel(o)}</td>
                      <td className="px-3 text-muted">{dateOnly(o.createdAt)}</td>
                      <td className="px-3 text-right tabular-nums text-muted">{o.lines.length}</td>
                      <td className="px-3 text-right font-medium tabular-nums text-ink">{money(orderTotal(o))}</td>
                      <td className="px-3">
                        <OrderBadge status={o.status} />
                      </td>
                      <td className="px-3 pr-5 text-muted">{userName(db, o.createdBy)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {paged.rows.map((o) => (
                <li key={o.id}>
                  <Link to={`/orders/${o.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-canvas">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink">
                        {o.ref} · {customerLabel(o)}
                      </p>
                      <p className="text-xs text-muted">
                        {dateOnly(o.createdAt)} · {o.lines.length} product{o.lines.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="text-sm font-semibold tabular-nums text-ink">{money(orderTotal(o))}</span>
                      <OrderBadge status={o.status} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            <Pagination {...paged} onChange={setPage} />
          </>
        )}
      </Card>
    </Page>
  );
}
