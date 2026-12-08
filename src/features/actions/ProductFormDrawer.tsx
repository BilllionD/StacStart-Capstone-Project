import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CATEGORIES } from '@/domain/seed';
import type { ProductInput } from '@/domain/engine';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { Drawer } from '@/ui/overlays';
import { Alert, Button, Field, Input, Select, Textarea } from '@/ui/primitives';

interface Props {
  open: boolean;
  productId?: string;
  onClose: () => void;
  onSaved?: (id: string) => void;
}

type Form = { name: string; sku: string; category: string; description: string; price: string; threshold: string; openingStock: string };
type Errors = Partial<Record<keyof Form, string>>;

function validate(f: Form, isEdit: boolean): Errors {
  const e: Errors = {};
  if (!f.name.trim()) e.name = 'Enter a product name.';
  if (!f.sku.trim()) e.sku = 'Enter a SKU.';
  else if (!/^[A-Za-z0-9-]{2,20}$/.test(f.sku.trim())) e.sku = 'Use 2–20 letters, numbers or dashes.';
  if (!f.category) e.category = 'Choose a category.';
  const price = Number(f.price);
  if (!f.price.trim()) e.price = 'Enter a selling price.';
  else if (!Number.isInteger(price) || price <= 0) e.price = 'Enter a whole Naira amount above 0.';
  const t = Number(f.threshold);
  if (f.threshold.trim() === '' || !Number.isInteger(t) || t < 0) e.threshold = 'Enter 0 or more.';
  if (!isEdit) {
    const o = Number(f.openingStock || '0');
    if (!Number.isInteger(o) || o < 0) e.openingStock = 'Enter a whole number, 0 or more.';
  }
  return e;
}

export function ProductFormDrawer({ open, productId, onClose, onSaved }: Props) {
  const { db, run } = useApp();
  const existing = productId ? db.products.find((p) => p.id === productId) : undefined;
  const isEdit = !!existing;
  const blank: Form = { name: '', sku: '', category: '', description: '', price: '', threshold: String(db.settings.defaultThreshold), openingStock: '0' };
  const [form, setForm] = useState<Form>(blank);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const { pending, submit, resetKey } = useSubmit();

  useEffect(() => {
    if (!open) return;
    resetKey();
    setErrors({});
    setFormError(null);
    setForm(
      existing
        ? { name: existing.name, sku: existing.sku, category: existing.category, description: existing.description ?? '', price: String(existing.price), threshold: String(existing.threshold), openingStock: '0' }
        : blank,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, productId]);

  const categories = useMemo(() => Array.from(new Set([...CATEGORIES, ...db.products.map((p) => p.category)])), [db.products]);
  const set = (k: keyof Form) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs = validate(form, isEdit);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const input: ProductInput = {
      name: form.name,
      sku: form.sku,
      category: form.category,
      description: form.description,
      price: Number(form.price),
      threshold: Number(form.threshold),
      openingStock: isEdit ? undefined : Number(form.openingStock || '0'),
    };
    void submit((key) => {
      const r = isEdit ? run<string>({ type: 'product.update', id: existing!.id, input }, { key, inlineErrors: true }) : run<string>({ type: 'product.create', input }, { key, inlineErrors: true });
      if (r.ok) {
        onSaved?.(r.value ?? existing?.id ?? '');
        onClose();
      } else if (r.error.field) setErrors({ [r.error.field]: r.error.message });
      else setFormError(r.error.message);
    });
  };

  const priceChanged = isEdit && form.price !== '' && Number(form.price) !== existing!.price;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit ${existing!.name}` : 'Add product'}
      description={isEdit ? 'Stock levels are changed through Receive stock or Adjust stock.' : 'Fields marked optional can be added later.'}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="product-form" loading={pending}>
            {isEdit ? 'Save changes' : 'Add product'}
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="danger">{formError}</Alert>}
        <Field label="Product name" error={errors.name}>
          {(id, d) => <Input id={id} aria-describedby={d} value={form.name} onChange={(e) => set('name')(e.target.value)} invalid={!!errors.name} placeholder="e.g. Laptop Sleeve 14”" data-autofocus />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="SKU" error={errors.sku} hint="Your own short code, e.g. SLV-009">
            {(id, d) => <Input id={id} aria-describedby={d} value={form.sku} onChange={(e) => set('sku')(e.target.value.toUpperCase())} invalid={!!errors.sku} autoCapitalize="characters" />}
          </Field>
          <Field label="Category" error={errors.category}>
            {(id, d) => (
              <Select id={id} aria-describedby={d} value={form.category} onChange={(e) => set('category')(e.target.value)} invalid={!!errors.category}>
                <option value="">Choose…</option>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label="Description" optional>
          {(id) => <Textarea id={id} value={form.description} onChange={(e) => set('description')(e.target.value)} rows={3} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Selling price" error={errors.price} hint={priceChanged ? 'Existing orders keep the price agreed at the time.' : undefined}>
            {(id, d) => <Input id={id} aria-describedby={d} prefix="₦" inputMode="numeric" value={form.price} onChange={(e) => set('price')(e.target.value.replace(/[^\d]/g, ''))} invalid={!!errors.price} />}
          </Field>
          <Field label="Low-stock threshold" error={errors.threshold} hint="Alert when available stock is at or below this.">
            {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={form.threshold} onChange={(e) => set('threshold')(e.target.value.replace(/[^\d]/g, ''))} invalid={!!errors.threshold} />}
          </Field>
        </div>
        {!isEdit && (
          <Field label="Opening stock" error={errors.openingStock} hint="Units in the store right now. Enter 0 if stock hasn't arrived yet. Recorded once as the opening-stock movement; fix mistakes later with an adjustment.">
            {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={form.openingStock} onChange={(e) => set('openingStock')(e.target.value.replace(/[^\d]/g, ''))} invalid={!!errors.openingStock} />}
          </Field>
        )}
      </form>
    </Drawer>
  );
}
