import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Minus, Plus } from 'lucide-react';
import { ADJUSTMENT_REASONS } from '@/domain/seed';
import { productRows, stockOf } from '@/domain/selectors';
import type { AdjustDirection } from '@/domain/engine';
import { qty } from '@/domain/format';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { Modal } from '@/ui/overlays';
import { Alert, Button, Field, Input, Select, Textarea } from '@/ui/primitives';
import { StockTriplet } from '@/ui/domain';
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

export function AdjustStockModal({ open, onClose, initialProductId }: { open: boolean; onClose: () => void; initialProductId?: string }) {
  const { db, run } = useApp();
  const [productId, setProductId] = useState('');
  const [direction, setDirection] = useState<AdjustDirection>('decrease');
  const [amount, setAmount] = useState('');
  const [reasonType, setReasonType] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ productId?: string; qty?: string; reasonType?: string; reason?: string; form?: string }>({});
  const { pending, submit, resetKey } = useSubmit();

  useEffect(() => {
    if (!open) return;
    setProductId(initialProductId ?? '');
    setDirection('decrease');
    setAmount('');
    setReasonType('');
    setReason('');
    setErrors({});
    resetKey();
  }, [open, initialProductId, resetKey]);

  const n = toInt(amount);
  const level = productId ? stockOf(db, productId) : null;
  const delta = Number.isInteger(n) && n > 0 ? (direction === 'increase' ? n : -n) : 0;
  const resulting = level ? level.onHand + delta : 0;
  const violatesReservation = !!level && delta < 0 && resulting < level.reserved;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!productId) errs.productId = 'Choose a product.';
    if (!Number.isInteger(n) || n < 1) errs.qty = 'Enter a whole number of at least 1.';
    if (!reasonType) errs.reasonType = 'Choose an adjustment type.';
    if (!reason.trim()) errs.reason = 'Explain why. This is kept in the stock history.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    void submit((key) => {
      // The engine is the source of truth: it rejects adjustments that break reservations even if the UI allowed it.
      const r = run({ type: 'stock.adjust', productId, direction, qty: n, reasonType, reason }, { key, inlineErrors: true });
      if (r.ok) onClose();
      else {
        resetKey();
        setErrors({ [r.error.field === 'qty' ? 'form' : r.error.field ?? 'form']: r.error.message });
      }
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adjust stock"
      description="Correct on-hand stock for damage, loss or a recount. Every adjustment needs a reason."
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="adjust-form" loading={pending}>
            Confirm adjustment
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
          <legend className="mb-1.5 text-[13px] font-medium text-ink">Adjustment type</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['decrease', 'increase'] as const).map((d) => (
              <label
                key={d}
                className={cx(
                  'flex h-11 cursor-pointer items-center justify-center gap-2 rounded-ctl border text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary-ring',
                  direction === d ? 'border-primary bg-primary-soft text-primary-text' : 'border-line text-muted hover:bg-canvas',
                )}
              >
                <input type="radio" name="direction" value={d} checked={direction === d} onChange={() => { setDirection(d); setReasonType(''); }} className="sr-only" />
                {d === 'decrease' ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {d === 'decrease' ? 'Remove units' : 'Add units'}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Quantity" error={errors.qty}>
            {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} invalid={!!errors.qty} placeholder="0" />}
          </Field>
          <Field label="Reason" error={errors.reasonType}>
            {(id, d) => (
              <Select id={id} aria-describedby={d} value={reasonType} onChange={(e) => setReasonType(e.target.value)} invalid={!!errors.reasonType}>
                <option value="">Choose…</option>
                {ADJUSTMENT_REASONS[direction].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label="Details" error={errors.reason} hint="Required. e.g. “2 units cracked in transit”">
          {(id, d) => <Textarea id={id} aria-describedby={d} value={reason} onChange={(e) => setReason(e.target.value)} invalid={!!errors.reason} rows={2} />}
        </Field>

        {level && (
          <div className={cx('rounded-ctl border p-3.5', violatesReservation ? 'border-danger/40 bg-danger-soft' : 'border-line bg-canvas')}>
            <p className="text-[13px] font-medium text-muted">Review the result</p>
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
            {violatesReservation && (
              <p className="mt-2 text-[13px] font-medium text-danger-text">
                {qty(level.reserved)} units are reserved for confirmed orders. You can remove at most {qty(Math.max(level.onHand - level.reserved, 0))}.
              </p>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
