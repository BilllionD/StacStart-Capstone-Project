import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, ClipboardList, Minus, Plus } from 'lucide-react';
import { ADJUSTMENT_REASONS } from '@/domain/seed';
import { productRows, stockOf } from '@/domain/selectors';
import type { AdjustDirection } from '@/domain/engine';
import { qty } from '@/domain/format';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { Modal } from '@/ui/overlays';
import { Alert, Button, Field, Input, Select, Textarea } from '@/ui/primitives';
import { QtyChange, StockTriplet } from '@/ui/domain';
import { cx } from '@/ui/cx';

function ProductSelect({ value, onChange, error, id, describedBy }: { value: string; onChange: (v: string) => void; error?: string; id: string; describedBy?: string }) {
  const { db } = useApp();
  const rows = productRows(db).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Select id={id} aria-describedby={describedBy} value={value} onChange={(e) => onChange(e.target.value)} invalid={!!error} data-autofocus>
      <option value="">Choose a product…</option>
      {rows.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name} · {p.sku} ({qty(p.available)} available)
        </option>
      ))}
    </Select>
  );
}

const toInt = (s: string) => (s.trim() === '' ? NaN : Number(s));

export function ReceiveStockModal({ open, onClose, initialProductId }: { open: boolean; onClose: () => void; initialProductId?: string }) {
  const { db, run } = useApp();
  const [productId, setProductId] = useState('');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ productId?: string; qty?: string; form?: string }>({});
  const [done, setDone] = useState<{ productId: string; received: number } | null>(null);
  const { pending, submit, resetKey } = useSubmit();

  useEffect(() => {
    if (!open) return;
    setProductId(initialProductId ?? '');
    setAmount('');
    setReference('');
    setNote('');
    setErrors({});
    setDone(null);
    resetKey();
  }, [open, initialProductId, resetKey]);

  const n = toInt(amount);
  const level = productId ? stockOf(db, productId) : null;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!productId) errs.productId = 'Choose a product.';
    if (!Number.isInteger(n) || n < 1) errs.qty = 'Enter a whole number of at least 1.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    void submit((key) => {
      const r = run({ type: 'stock.receive', productId, qty: n, reference, note }, { key, inlineErrors: true });
      if (r.ok) setDone({ productId, received: n });
      else setErrors({ [r.error.field ?? 'form']: r.error.message });
    });
  };

  const receiveAnother = () => {
    setDone(null);
    setAmount('');
    setReference('');
    setNote('');
    resetKey();
  };

  if (done) {
    const p = db.products.find((x) => x.id === done.productId)!;
    return (
      <Modal
        open={open}
        onClose={onClose}
        title="Stock received"
        description={`${qty(done.received)} × ${p.name} added to on-hand stock.`}
        size="sm"
        footer={
          <>
            <Button onClick={receiveAnother}>Receive more</Button>
            <Button variant="primary" onClick={onClose} data-autofocus>
              Done
            </Button>
          </>
        }
      >
        <p className="mb-2 text-[13px] font-medium text-muted">Updated inventory</p>
        <StockTriplet level={stockOf(db, p.id)} />
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Receive stock"
      description="Record new units arriving from a supplier. This increases on-hand stock."
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="receive-form" loading={pending}>
            Confirm receipt
          </Button>
        </>
      }
    >
      <form id="receive-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Field label="Product" error={errors.productId}>
          {(id, d) => <ProductSelect id={id} describedBy={d} value={productId} onChange={setProductId} error={errors.productId} />}
        </Field>
        <Field label="Quantity received" error={errors.qty}>
          {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} invalid={!!errors.qty} placeholder="0" />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reference" optional hint="Supplier invoice or delivery note">
            {(id, d) => <Input id={id} aria-describedby={d} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. INV-0931" />}
          </Field>
          <Field label="Note" optional>
            {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </div>
        {level && (
          <div className="rounded-ctl bg-canvas p-3 text-[13px]">
            <p className="text-muted">On hand after receipt</p>
            <p className="mt-1 flex items-center gap-2 text-base font-semibold tabular-nums text-ink">
              {qty(level.onHand)} <ArrowRight className="h-4 w-4 text-muted" aria-label="becomes" /> {qty(level.onHand + (Number.isInteger(n) && n > 0 ? n : 0))}
            </p>
          </div>
        )}
      </form>
    </Modal>
  );
}

type AdjustMode = 'count' | AdjustDirection;

const MODES: { value: AdjustMode; label: string; icon: typeof Plus }[] = [
  { value: 'count', label: 'Physical count', icon: ClipboardList },
  { value: 'decrease', label: 'Remove units', icon: Minus },
  { value: 'increase', label: 'Add units', icon: Plus },
];

/**
 * Owner adjustment (PRD Feature C). "Physical count" records what is on the shelf; the difference is
 * worked out and recorded as a Miscount adjustment. A count below reserved stock is still recorded and
 * raises an inventory exception instead of being rejected (PRD §6.3).
 */
export function AdjustStockModal({ open, onClose, initialProductId }: { open: boolean; onClose: () => void; initialProductId?: string }) {
  const { db, run } = useApp();
  const [productId, setProductId] = useState('');
  const [mode, setMode] = useState<AdjustMode>('count');
  const [amount, setAmount] = useState('');
  const [reasonType, setReasonType] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ productId?: string; qty?: string; reasonType?: string; reason?: string; form?: string }>({});
  const { pending, submit, resetKey } = useSubmit();

  useEffect(() => {
    if (!open) return;
    setProductId(initialProductId ?? '');
    setMode('count');
    setAmount('');
    setReasonType('');
    setReason('');
    setErrors({});
    resetKey();
  }, [open, initialProductId, resetKey]);

  const n = toInt(amount);
  const level = productId ? stockOf(db, productId) : null;
  const isCount = mode === 'count';
  const entered = amount !== '' && Number.isInteger(n) && n >= (isCount ? 0 : 1);
  const delta = !level || !entered ? 0 : isCount ? n - level.onHand : mode === 'increase' ? n : -n;
  const resulting = level ? level.onHand + delta : 0;
  const createsException = !!level && entered && resulting >= 0 && resulting < level.reserved;
  const belowZero = !!level && resulting < 0;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!productId) errs.productId = 'Choose a product.';
    if (!entered) errs.qty = isCount ? 'Enter the number you counted, 0 or more.' : 'Enter a whole number of at least 1.';
    if (!isCount && !reasonType) errs.reasonType = 'Choose a reason.';
    if (!isCount && !reason.trim()) errs.reason = 'Explain why. This is kept in the stock history.';
    if (isCount && entered && level && delta === 0) errs.qty = `That matches the recorded ${qty(level.onHand)} on hand. There's nothing to adjust.`;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    void submit((key) => {
      const r = isCount
        ? run({ type: 'stock.count', productId, counted: n, note: reason }, { key, inlineErrors: true })
        : run({ type: 'stock.adjust', productId, direction: mode, qty: n, reasonType, reason }, { key, inlineErrors: true });
      if (r.ok) onClose();
      else {
        resetKey();
        setErrors({ [r.error.field === 'qty' || r.error.field === 'counted' ? 'form' : r.error.field ?? 'form']: r.error.message });
      }
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adjust stock"
      description="Record a physical count, or correct on-hand stock for damage, loss or found items. Every adjustment is kept in the stock history."
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="adjust-form" loading={pending}>
            {isCount ? 'Record count' : 'Confirm adjustment'}
          </Button>
        </>
      }
    >
      <form id="adjust-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {errors.form && (
          <Alert tone="danger" title="Adjustment rejected">
            {errors.form}
          </Alert>
        )}
        <Field label="Product" error={errors.productId}>
          {(id, d) => <ProductSelect id={id} describedBy={d} value={productId} onChange={setProductId} error={errors.productId} />}
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-ink">What are you recording?</legend>
          <div className="grid grid-cols-3 gap-2">
            {MODES.map((m) => (
              <label
                key={m.value}
                className={cx(
                  'flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-ctl border px-1 text-center text-[13px] font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary-ring',
                  mode === m.value ? 'border-primary bg-primary-soft text-primary-text' : 'border-line text-muted hover:bg-canvas',
                )}
              >
                <input type="radio" name="mode" value={m.value} checked={mode === m.value} onChange={() => { setMode(m.value); setReasonType(''); setErrors({}); }} className="sr-only" />
                <m.icon className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>
        {isCount ? (
          <>
            <Field label="Counted on the shelf" error={errors.qty} hint={level ? `Recorded on hand: ${qty(level.onHand)}. The difference is saved as a Miscount adjustment.` : 'Count every unit physically in the shop.'}>
              {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} invalid={!!errors.qty} placeholder="0" />}
            </Field>
            <Field label="Note" optional hint="e.g. “Monthly count, back shelf included”">
              {(id, d) => <Textarea id={id} aria-describedby={d} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />}
            </Field>
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Quantity" error={errors.qty}>
                {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} invalid={!!errors.qty} placeholder="0" />}
              </Field>
              <Field label="Reason" error={errors.reasonType}>
                {(id, d) => (
                  <Select id={id} aria-describedby={d} value={reasonType} onChange={(e) => setReasonType(e.target.value)} invalid={!!errors.reasonType}>
                    <option value="">Choose…</option>
                    {ADJUSTMENT_REASONS[mode].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Field label="Details" error={errors.reason} hint="Required. e.g. “2 units cracked in transit”">
              {(id, d) => <Textarea id={id} aria-describedby={d} value={reason} onChange={(e) => setReason(e.target.value)} invalid={!!errors.reason} rows={2} />}
            </Field>
          </>
        )}

        {level && (
          <div className={cx('rounded-ctl border p-3.5', belowZero || createsException ? 'border-danger/40 bg-danger-soft' : 'border-line bg-canvas')}>
            <p className="flex items-center justify-between text-[13px] font-medium text-muted">
              Review the result
              {entered && <span className="text-ink">Difference: <QtyChange n={delta} /></span>}
            </p>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-[13px]">
              <div>
                <dt className="text-muted">On hand</dt>
                <dd className="mt-0.5 flex items-center gap-1 font-semibold tabular-nums text-ink">
                  {qty(level.onHand)} <ArrowRight className="h-3.5 w-3.5 text-muted" aria-label="becomes" /> {qty(resulting)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Reserved</dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-ink">{qty(level.reserved)}</dd>
              </div>
              <div>
                <dt className="text-muted">Available</dt>
                <dd className="mt-0.5 flex items-center gap-1 font-semibold tabular-nums text-ink">
                  {qty(level.available)} <ArrowRight className="h-3.5 w-3.5 text-muted" aria-label="becomes" /> {qty(resulting - level.reserved)}
                </dd>
              </div>
            </dl>
            {belowZero && <p className="mt-2 text-[13px] font-medium text-danger-text">Only {qty(level.onHand)} on hand. You can't remove more than that.</p>}
            {createsException && (
              <p className="mt-2 text-[13px] font-medium text-danger-text">
                This leaves {qty(resulting)} on hand but {qty(level.reserved)} are reserved for confirmed orders. It will still be recorded, and it will raise an inventory exception: new orders for this product are blocked until you contact the affected customers and cancel, replace or restock.
              </p>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
