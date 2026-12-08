import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, PackagePlus, PackageSearch } from 'lucide-react';
import { productRows, type ProductRow } from '@/domain/selectors';
import { money, qty } from '@/domain/format';
import { useApp } from '@/state/store';
import { useActions } from '@/features/actions/ActionsProvider';
import { Button, Card, EmptyState, Pagination, SearchInput, Select, TableSkeleton, usePaged } from '@/ui/primitives';
import { ProductThumb, StockBadge } from '@/ui/domain';
import { Page, PageHeader, useFakeLoad } from '@/ui/page';
import { cx } from '@/ui/cx';

type SortKey = 'createdAt' | 'name' | 'price' | 'onHand' | 'available';
type StatusFilter = 'all' | 'ok' | 'low' | 'out' | 'exception' | 'archived';

export function ProductsPage() {
  const { db } = useApp();
  const actions = useActions();
  const navigate = useNavigate();
  const loading = useFakeLoad();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'createdAt', dir: -1 });
  const [page, setPage] = useState(1);

  const all = useMemo(() => productRows(db, true), [db]);
  const categories = useMemo(() => Array.from(new Set(all.map((p) => p.category))).sort(), [all]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all
      .filter((p) => (status === 'archived' ? p.archived : !p.archived))
      .filter((p) => (status === 'all' || status === 'archived' ? true : p.status === status))
      .filter((p) => category === 'all' || p.category === category)
      .filter((p) => !s || p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s))
      .sort((a, b) => {
        const av = a[sort.key];
        const bv = b[sort.key];
        const cmp = (typeof av === 'string' ? av.localeCompare(bv as string) : (av as number) - (bv as number)) * sort.dir;
        return cmp || a.name.localeCompare(b.name);
      });
  }, [all, q, category, status, sort]);

  const paged = usePaged(filtered, page);
  const resetPage = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };
  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' ? 1 : -1 }));
  const activeCount = all.filter((p) => !p.archived).length;
  const hasFilters = q || category !== 'all' || status !== 'all';

  return (
    <Page>
      <PageHeader
        title="Products"
        description={`${activeCount} active product${activeCount === 1 ? '' : 's'} in your catalogue`}
        actions={
          <Button variant="primary" icon={<PackagePlus className="h-4 w-4" />} onClick={actions.addProduct} locked={!actions.allowed('product.create')}>
            Add product
          </Button>
        }
      />

      <Card>
        <div className="flex flex-col gap-2 border-b border-line p-3 sm:p-4 md:flex-row md:items-center">
          <SearchInput aria-label="Search products by name or SKU" placeholder="Search by name or SKU" value={q} onChange={(e) => resetPage(setQ)(e.target.value)} className="md:max-w-xs md:flex-1" />
          <div className="grid grid-cols-2 gap-2 md:flex">
            <Select aria-label="Filter by category" value={category} onChange={(e) => resetPage(setCategory)(e.target.value)} className="md:w-48">
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            <Select aria-label="Filter by stock status" value={status} onChange={(e) => resetPage(setStatus)(e.target.value as StatusFilter)} className="md:w-40">
              <option value="all">All stock levels</option>
              <option value="ok">In stock</option>
              <option value="exception">Inventory exception</option>
              <option value="low">Low stock (available)</option>
              <option value="out">Out of stock</option>
              <option value="archived">Archived</option>
            </Select>
          </div>
          <Select aria-label="Sort products" value={`${sort.key}:${sort.dir}`} onChange={(e) => { const [k, d] = e.target.value.split(':'); setSort({ key: k as SortKey, dir: Number(d) as 1 | -1 }); }} className="md:ml-auto md:w-44">
            <option value="createdAt:-1">Newest first</option>
            <option value="createdAt:1">Oldest first</option>
            <option value="name:1">Name A–Z</option>
            <option value="name:-1">Name Z–A</option>
            <option value="available:1">Available: lowest first</option>
            <option value="available:-1">Available: highest first</option>
            <option value="price:-1">Price: highest first</option>
            <option value="price:1">Price: lowest first</option>
            <option value="onHand:1">On hand: lowest first</option>
            <option value="onHand:-1">On hand: highest first</option>
          </Select>
        </div>

        {loading ? (
          <TableSkeleton />
        ) : filtered.length === 0 ? (
          hasFilters ? (
            <EmptyState icon={<PackageSearch className="h-5 w-5" />} title="No products match these filters" description="Try a different search or clear the filters." action={<Button onClick={() => { setQ(''); setCategory('all'); setStatus('all'); }}>Clear filters</Button>} />
          ) : (
            <EmptyState icon={<PackagePlus className="h-5 w-5" />} title="No products yet" description="Add your products with their opening stock to start tracking inventory." action={<Button variant="primary" onClick={actions.addProduct}>Add product</Button>} />
          )
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs font-medium text-muted">
                    <SortTh label="Product" k="name" sort={sort} onSort={toggleSort} className="pl-5" />
                    <th className="px-3 py-2.5 font-medium">Category</th>
                    <SortTh label="Price" k="price" sort={sort} onSort={toggleSort} align="right" />
                    <SortTh label="On hand" k="onHand" sort={sort} onSort={toggleSort} align="right" />
                    <th className="px-3 py-2.5 text-right font-medium">Reserved</th>
                    <SortTh label="Available" k="available" sort={sort} onSort={toggleSort} align="right" />
                    <th className="px-3 py-2.5 pr-5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {paged.rows.map((p) => (
                    <tr key={p.id} className="cursor-pointer hover:bg-canvas/60" onClick={() => navigate(`/products/${p.id}`)}>
                      <td className="py-3 pl-5 pr-3">
                        <div className="flex items-center gap-3">
                          <ProductThumb name={p.name} archived={p.archived} />
                          <div className="min-w-0">
                            <Link to={`/products/${p.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-ink hover:text-primary-text hover:underline">
                              {p.name}
                            </Link>
                            <p className="text-xs text-muted">{p.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 text-muted">{p.category}</td>
                      <td className="px-3 text-right tabular-nums text-ink">{money(p.price)}</td>
                      <td className="px-3 text-right tabular-nums text-ink">{qty(p.onHand)}</td>
                      <td className="px-3 text-right tabular-nums text-muted">{qty(p.reserved)}</td>
                      <td className="px-3 text-right font-semibold tabular-nums text-ink">{qty(p.available)}</td>
                      <td className="px-3 pr-5">{p.archived ? <span className="text-xs font-medium text-muted">Archived</span> : <StockBadge status={p.status} level={p} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="divide-y divide-line md:hidden">
              {paged.rows.map((p) => (
                <MobileProductRow key={p.id} p={p} />
              ))}
            </ul>
            <Pagination {...paged} onChange={setPage} />
          </>
        )}
      </Card>
    </Page>
  );
}

function SortTh({ label, k, sort, onSort, align, className }: { label: string; k: SortKey; sort: { key: SortKey; dir: 1 | -1 }; onSort: (k: SortKey) => void; align?: 'right'; className?: string }) {
  const active = sort.key === k;
  const Icon = !active ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
  return (
    <th className={cx('px-3 py-2.5 font-medium', align === 'right' && 'text-right', className)} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(k)} className={cx('inline-flex items-center gap-1 rounded hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ring', active && 'text-ink')}>
        {label} <Icon className="h-3 w-3" aria-hidden />
      </button>
    </th>
  );
}

function MobileProductRow({ p }: { p: ProductRow }) {
  return (
    <li>
      <Link to={`/products/${p.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-canvas">
        <ProductThumb name={p.name} archived={p.archived} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">{p.name}</p>
          <p className="text-xs text-muted">
            {p.sku} · {money(p.price)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold tabular-nums text-ink">{qty(p.available)}</p>
          <p className="text-[11px] text-muted">available</p>
        </div>
        {!p.archived && (p.status !== 'ok' ? <StockBadge status={p.status} level={p} /> : null)}
      </Link>
    </li>
  );
}
