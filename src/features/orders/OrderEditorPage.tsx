/**
 * Create a new order, or edit a draft. Laid out as three numbered sections
 * (customer → products → review) with a sticky summary that holds the two decisions:
 * save as draft (no stock held) or confirm (reserves stock, all-or-nothing).
 */
import { useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Minus, Plus, Search, Trash2 } from 'lucide-react';
import { productRows, stockOf } from '@/domain/selectors';
import { money, qty as fmtQty } from '@/domain/format';
import type { DomainError } from '@/domain/types';
import type { LineInput } from '@/domain/engine';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { useActions } from '@/features/actions/ActionsProvider';
import { Alert, Button, Card, Field, Input } from '@/ui/primitives';
import { Page } from '@/ui/page';
import { cx } from '@/ui/cx';
import { PriceChangeDialog } from './PriceChangeDialog';

interface DraftLine {
  productId: string;
  qty: string;
  unitPrice: string;
}

export function OrderEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { db, run } = useApp();
  const actions = useActions();
  const navigate = useNavigate();
  const existing = id ? db.orders.find((o) => o.id === id) : undefined;

  const initialLines = (): DraftLine[] => {
    if (existing) return existing.lines.map((l) => ({ productId: l.productId, qty: String(l.qty), unitPrice: String(l.unitPrice) }));
    const pid = params.get('product');
    const p = pid ? db.products.find((x) => x.id === pid && !x.archived) : undefined;
    return p ? [{ productId: p.id, qty: '1', unitPrice: String(p.price) }] : [];
  };

  const [customer, setCustomer] = useState(existing?.customer ?? '');
  const [lines, setLines] = useState<DraftLine[]>(initialLines);
  const [errors, setErrors] = useState<{ lines?: string }>({});
  const [priceError, setPriceError] = useState<DomainError | null>(null);
  const [serverError, setServerError] = useState<DomainError | null>(null);
  const [mode, setMode] = useState<'draft' | 'confirm' | null>(null);
  const { pending, submit, resetKey } = useSubmit();
  const canEditPrice = actions.allowed('order.editPrice');
  const canConfirm = actions.allowed('order.confirm');

  if (id && !existing) return <Navigate to="/orders" replace />;
  if (existing && existing.status !== 'draft') return <Navigate to={`/orders/${existing.id}`} replace />;

  const productMap = new Map(db.products.map((p) => [p.id, p]));
  const parsed = lines.map((l) => ({ ...l, q: Number(l.qty), price: Number(l.unitPrice) }));
  const total = parsed.reduce((s, l) => s + (Number.isFinite(l.q) && Number.isFinite(l.price) ? l.q * l.price : 0), 0);
  const units = parsed.reduce((s, l) => s + (Number.isFinite(l.q) ? l.q : 0), 0);
  const shortLines = parsed.filter((l) => l.q > stockOf(db, l.productId).available);

  const addProduct = (pid: string) => {
    setErrors((e) => ({ ...e, lines: undefined }));
    setLines((ls) => {
      const found = ls.find((l) => l.productId === pid);
      if (found) return ls.map((l) => (l.productId === pid ? { ...l, qty: String(Number(l.qty || 0) + 1) } : l));
      return [...ls, { productId: pid, qty: '1', unitPrice: String(productMap.get(pid)!.price) }];
    });
  };
  const update = (pid: string, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l) => (l.productId === pid ? { ...l, ...patch } : l)));
  const remove = (pid: string) => setLines((ls) => ls.filter((l) => l.productId !== pid));

  const validate = () => {
    const e: typeof errors = {};
    if (lines.length === 0) e.lines = 'Add at least one product.';
    else if (parsed.some((l) => !Number.isInteger(l.q) || l.q < 1)) e.lines = 'Each quantity must be a whole number of at least 1.';
    else if (parsed.some((l) => !Number.isInteger(l.price) || l.price < 1)) e.lines = 'Each agreed price must be above ₦0.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = (confirm: boolean) => {
    setServerError(null);
    if (!validate()) return;
    setMode(confirm ? 'confirm' : 'draft');
    const input = { customer, lines: parsed.map<LineInput>((l) => ({ productId: l.productId, qty: l.q, unitPrice: l.price })) };
    void submit((key) => {
      if (!existing) {
        const r = run<string>({ type: 'order.create', input, confirm }, { key, inlineErrors: true });
        if (r.ok) navigate(`/orders/${r.value}`, { replace: true });
        else {
          setServerError(r.error);
          resetKey();
        }
        return;
      }
      const u = run({ type: 'order.update', id: existing.id, input }, { key, inlineErrors: true, silent: confirm });
      if (!u.ok) {
        setServerError(u.error);
        resetKey();
        return;
      }
      if (!confirm) {
        navigate(`/orders/${existing.id}`, { replace: true });
        return;
      }
      const c = run({ type: 'order.confirm', id: existing.id }, { key: key + ':confirm', inlineErrors: true });
      if (c.ok) navigate(`/orders/${existing.id}`, { replace: true });
      else {
        // The draft update succeeded under this key; a fresh key keeps the next attempt from replaying or conflicting.
        resetKey();
        if (c.error.code === 'PRICE_CHANGED') setPriceError(c.error);
        else setServerError({ ...c.error, message: `Your changes were saved to the draft, but it couldn't be confirmed. ${c.error.message}` });
      }
    });
  };

  const acceptPrices = () => {
    if (!existing) return;
    void submit((key) => {
      const c = run({ type: 'order.confirm', id: existing.id, acknowledgePrices: true }, { key, inlineErrors: true });
      setPriceError(null);
      resetKey();
      if (c.ok) navigate(`/orders/${existing.id}`, { replace: true });
      else setServerError({ ...c.error, message: `Your changes were saved to the draft, but it couldn't be confirmed. ${c.error.message}` });
    });
  };

  return (
    <Page className="pb-36 lg:pb-7">
      <Link to={existing ? `/orders/${existing.id}` : '/orders'} className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {existing ? existing.ref : 'Orders'}
      </Link>
      <h1 className="text-h1 text-ink">{existing ? `Edit draft ${existing.ref}` : 'New order'}</h1>
      <p className="mt-1 text-sm text-muted">Save as a draft to hold the details without reserving stock, or confirm to reserve it now.</p>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_360px] lg:items-start">
        <div className="space-y-5">
          <Card className="p-4 sm:p-5">
            <SectionTitle n={1} title="Customer" />
            <div className="mt-4 max-w-md">
              <Field label="Customer reference" optional hint="A name or short reference that helps you find this order later. Don't enter phone numbers.">
                {(fid, d) => <Input id={fid} aria-describedby={d} value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="e.g. Customer A" autoFocus={!existing} />}
              </Field>
            </div>
          </Card>

          <Card className="p-4 sm:p-5">
            <SectionTitle n={2} title="Products" />
            <ProductSearch onPick={addProduct} selected={lines.map((l) => l.productId)} />
            {errors.lines && <p role="alert" className="mt-2 text-xs font-medium text-danger-text">{errors.lines}</p>}

            {lines.length === 0 ? (
              <p className="mt-4 rounded-ctl border border-dashed border-line p-6 text-center text-[13px] text-muted">Search above to add products to this order.</p>
            ) : (
              <ul className="mt-4 divide-y divide-line rounded-ctl border border-line">
                {parsed.map((l) => {
                  const p = productMap.get(l.productId)!;
                  const s = stockOf(db, l.productId);
                  const short = l.q > s.available;
                  const saved = existing?.lines.find((x) => x.productId === l.productId);
                  // List price moved since this draft was saved, and the line still uses the old list price.
                  const listMoved = !!saved && l.price === saved.listPrice && saved.listPrice !== p.price;
                  const customPrice = l.price !== p.price && !listMoved;
                  return (
                    <li key={l.productId} className="p-3 sm:p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">{p.name}</p>
                          <p className={cx('text-xs', short ? 'font-medium text-warning-text' : 'text-muted')}>
                            {p.sku} · {fmtQty(Math.max(s.available, 0))} available{short && ` · ${l.q - Math.max(s.available, 0)} short`}
                            {p.archived && ' · archived'}
                          </p>
                        </div>
                        <button type="button" onClick={() => remove(l.productId)} aria-label={`Remove ${p.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ctl text-muted hover:bg-danger-soft hover:text-danger-text">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="mt-3 grid grid-cols-[auto_1fr_auto] items-end gap-3">
                        <div>
                          <span className="mb-1 block text-xs text-muted" id={`q-${l.productId}`}>Quantity</span>
                          <div className="flex h-10 items-center rounded-ctl border border-line" role="group" aria-labelledby={`q-${l.productId}`}>
                            <button type="button" aria-label="Decrease quantity" className="flex h-full w-10 items-center justify-center text-muted hover:text-ink disabled:opacity-40" disabled={l.q <= 1} onClick={() => update(l.productId, { qty: String(Math.max(1, l.q - 1)) })}>
                              <Minus className="h-4 w-4" />
                            </button>
                            <input aria-label={`Quantity of ${p.name}`} inputMode="numeric" value={l.qty} onChange={(e) => update(l.productId, { qty: e.target.value.replace(/\D/g, '') })} className="h-full w-12 border-x border-line text-center text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary-ring" />
                            <button type="button" aria-label="Increase quantity" className="flex h-full w-10 items-center justify-center text-muted hover:text-ink" onClick={() => update(l.productId, { qty: String((l.q || 0) + 1) })}>
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <div className="min-w-0">
                          <span className="mb-1 block text-xs text-muted">Agreed unit price{!canEditPrice && ' (list price)'}</span>
                          <Input aria-label={`Agreed unit price for ${p.name}`} prefix="₦" inputMode="numeric" value={l.unitPrice} disabled={!canEditPrice} onChange={(e) => update(l.productId, { unitPrice: e.target.value.replace(/\D/g, '') })} />
                        </div>
                        <div className="text-right">
                          <span className="mb-1 block text-xs text-muted">Line total</span>
                          <span className="flex h-10 items-center justify-end text-sm font-semibold tabular-nums text-ink">{money(Number.isFinite(l.q * l.price) ? l.q * l.price : 0)}</span>
                        </div>
                      </div>
                      {listMoved && (
                        <p className="mt-2 text-xs font-medium text-warning-text">
                          List price changed from {money(saved!.listPrice)} to {money(p.price)} since this draft was saved. You'll be asked to accept the new price when you confirm.
                        </p>
                      )}
                      {customPrice && <p className="mt-2 text-xs text-muted">List price is {money(p.price)}. This order keeps the agreed {money(l.price)}; the price is locked when the order is confirmed.</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {/* Summary */}
        <aside className="lg:sticky lg:top-24">
          <Card className="p-4 sm:p-5">
            <SectionTitle n={3} title="Review" />
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Customer</dt>
                <dd className="max-w-[60%] truncate text-right text-ink">{customer.trim() || 'No reference'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Products</dt>
                <dd className="text-ink">
                  {lines.length} ({fmtQty(units)} units)
                </dd>
              </div>
              <div className="flex justify-between border-t border-line pt-3 text-base">
                <dt className="font-medium text-ink">Order value</dt>
                <dd className="font-semibold tabular-nums text-ink">{money(total)}</dd>
              </div>
            </dl>

            {serverError && (
              <Alert tone="danger" className="mt-4" title={serverError.code === 'INSUFFICIENT_STOCK' ? 'Not enough stock' : 'Something went wrong'}>
                <p>{serverError.message}</p>
                {serverError.details && (
                  <ul className="mt-1 list-disc pl-4">
                    {serverError.details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                )}
              </Alert>
            )}
            {!serverError && shortLines.length > 0 && (
              <Alert tone="warning" className="mt-4" title="Some products are short">
                You can save this as a draft. It can't be confirmed until enough stock is available.
              </Alert>
            )}

            <div className="mt-4 hidden flex-col gap-2 lg:flex">
              <Button variant="primary" size="lg" loading={pending && mode === 'confirm'} disabled={pending} onClick={() => save(true)} locked={!canConfirm}>
                Confirm and reserve stock
              </Button>
              <Button size="lg" loading={pending && mode === 'draft'} disabled={pending} onClick={() => save(false)}>
                Save as draft
              </Button>
            </div>
            <p className="mt-3 hidden text-xs text-muted lg:block">Confirming checks every line first and locks the prices. If any product is short, nothing is reserved.</p>
          </Card>
        </aside>
      </div>

      {/* Mobile sticky action bar */}
      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-line bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(37,51,50,0.06)] lg:hidden">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="text-muted">{lines.length} products · {fmtQty(units)} units</span>
          <span className="font-semibold tabular-nums text-ink">{money(total)}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" loading={pending && mode === 'draft'} disabled={pending} onClick={() => save(false)}>
            Save draft
          </Button>
          <Button variant="primary" size="lg" loading={pending && mode === 'confirm'} disabled={pending} onClick={() => save(true)} locked={!canConfirm}>
            Confirm
          </Button>
        </div>
      </div>
      {existing && <PriceChangeDialog error={priceError} orderRef={existing.ref} onClose={() => setPriceError(null)} onAccept={acceptPrices} loading={pending} />}
    </Page>
  );
}

function SectionTitle({ n, title }: { n: number; title: string }) {
  return (
    <h2 className="flex items-center gap-2.5 text-h3 text-ink">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary-text">{n}</span>
      {title}
    </h2>
  );
}

function ProductSearch({ onPick, selected }: { onPick: (id: string) => void; selected: string[] }) {
  const { db } = useApp();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return productRows(db)
      .filter((p) => !s || p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [db, q]);

  const pick = (id: string) => {
    onPick(id);
    setQ('');
    setActive(0);
    // Close the list so it doesn't cover the line just added; typing or ↓ reopens it.
    setOpen(false);
    input.current?.focus();
  };

  return (
    <div className="relative mt-4">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        ref={input}
        role="combobox"
        aria-expanded={open}
        aria-controls="order-product-results"
        aria-label="Search products to add"
        placeholder="Search products by name or SKU"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onClick={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, results.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); if (results[active]) pick(results[active]!.id); }
          if (e.key === 'Escape') setOpen(false);
        }}
        className="h-11 w-full rounded-ctl border border-line bg-white pl-9 pr-3 text-sm placeholder:text-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-ring"
      />
      {open && (
        <ul id="order-product-results" role="listbox" className="absolute inset-x-0 top-12 z-30 max-h-72 overflow-auto rounded-card border border-line bg-white p-1 shadow-pop">
          {results.length === 0 && <li className="px-3 py-5 text-center text-sm text-muted">No products match “{q}”.</li>}
          {results.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p.id)}
                className={cx('flex w-full items-center justify-between gap-3 rounded-md px-3 py-2.5 text-left', i === active ? 'bg-primary-soft' : 'hover:bg-canvas')}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">{p.name}</span>
                  <span className="text-xs text-muted">
                    {p.sku} · {money(p.price)}
                    {selected.includes(p.id) && ' · in order'}
                  </span>
                </span>
                <span className={cx('shrink-0 text-xs font-medium', p.available <= 0 ? 'text-danger-text' : p.status === 'low' ? 'text-warning-text' : 'text-success-text')}>
                  {p.available <= 0 ? 'None available' : `${p.available} available`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
