import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, Boxes, Building2, Check, PartyPopper, Plus, UserPlus } from 'lucide-react';
import { BUSINESS_CATEGORIES, CATEGORIES } from '@/domain/seed';
import { money } from '@/domain/format';
import { useApp } from '@/state/store';
import { Alert, Button, Card, Field, Input, Select, Switch } from '@/ui/primitives';
import { cx } from '@/ui/cx';

const STEPS = [
  { title: 'Welcome', icon: PartyPopper },
  { title: 'Business', icon: Building2 },
  { title: 'Products', icon: Boxes, optional: true },
  { title: 'Stock alerts', icon: Bell, optional: true },
  { title: 'Team', icon: UserPlus, optional: true },
  { title: 'Done', icon: Check },
];

export function OnboardingPage() {
  const { db, user, completeOnboarding } = useApp();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1));
  const back = () => setStep((s) => Math.max(s - 1, 0));
  const finish = () => {
    completeOnboarding();
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-white">{db.business.name.charAt(0)}</span>
            <span className="text-sm font-semibold text-ink">{db.business.name}</span>
          </div>
          {step > 0 && step < STEPS.length - 1 && (
            <button type="button" onClick={finish} className="text-[13px] font-medium text-muted hover:text-ink">
              Finish later
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 py-8">
        <ol className="mb-8 flex items-center gap-1.5" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex-1" aria-current={i === step ? 'step' : undefined}>
              <div className={cx('h-1.5 rounded-full transition-colors', i <= step ? 'bg-primary' : 'bg-line')} />
              <p className={cx('mt-2 hidden text-xs font-medium sm:block', i === step ? 'text-ink' : 'text-muted')}>{s.title}</p>
            </li>
          ))}
        </ol>

        {step > 0 && step < STEPS.length - 1 && (
          <button type="button" onClick={back} className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-ink">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back
          </button>
        )}

        {step === 0 && <Welcome name={user.name.split(' ')[0]!} onNext={next} />}
        {step === 1 && <BusinessStep onNext={next} />}
        {step === 2 && <ProductsStep onNext={next} />}
        {step === 3 && <AlertsStep onNext={next} />}
        {step === 4 && <TeamStep onNext={next} />}
        {step === 5 && (
          <Card className="p-8 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success-soft text-success">
              <Check className="h-7 w-7" aria-hidden />
            </span>
            <h1 className="mt-4 text-h1 text-ink">You're all set</h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              {db.business.name} has {db.products.length} product{db.products.length === 1 ? '' : 's'} and {db.users.length - 1} team invitation{db.users.length - 1 === 1 ? '' : 's'}. Next, try creating your first order.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
              <Button variant="primary" size="lg" onClick={finish}>
                Go to dashboard
              </Button>
              <Button size="lg" onClick={() => { completeOnboarding(); navigate('/products', { replace: true }); }}>
                Add more products
              </Button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function Welcome({ name, onNext }: { name: string; onNext: () => void }) {
    const { db } = useApp();
    return (
      <Card className="p-6 sm:p-8">
        <h1 className="text-h1 text-ink">Welcome, {name}</h1>
        <p className="mt-2 max-w-lg text-[15px] text-muted">Let's set up {db.business.name}. It takes about 5 minutes, and you can skip anything optional and come back to it.</p>
        <ul className="mt-6 grid gap-3 sm:grid-cols-3">
          {[
            ['Know your stock', 'On-hand, reserved and available, always up to date.'],
            ['Never oversell', 'Confirmed orders reserve stock automatically.'],
            ['Stay in control', 'Every stock change is recorded, with who made it and why.'],
          ].map(([t, d]) => (
            <li key={t} className="rounded-ctl border border-line p-4">
              <p className="text-sm font-semibold text-ink">{t}</p>
              <p className="mt-1 text-[13px] text-muted">{d}</p>
            </li>
          ))}
        </ul>
        <Button variant="primary" size="lg" className="mt-7" onClick={onNext}>
          Get started
        </Button>
      </Card>
    );
  }

function BusinessStep({ onNext }: { onNext: () => void }) {
    const { db, run } = useApp();
    const [f, setF] = useState({ name: db.business.name, category: db.business.category, location: db.business.location });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const onSubmit = (e: FormEvent) => {
      e.preventDefault();
      const errs: Record<string, string> = {};
      if (!f.name.trim()) errs.name = 'Enter your business name.';
      if (!f.location.trim()) errs.location = 'Enter your town or area, e.g. Ikeja, Lagos.';
      setErrors(errs);
      if (Object.keys(errs).length) return;
      const r = run({ type: 'settings.business', business: f }, { silent: true });
      if (r.ok) onNext();
      else setErrors({ name: r.error.message });
    };
    return (
      <Card className="p-6 sm:p-8">
        <h1 className="text-h1 text-ink">Business information</h1>
        <p className="mt-1 text-sm text-muted">Shown on your dashboard and to your team.</p>
        <form onSubmit={onSubmit} noValidate className="mt-6 grid gap-4 sm:grid-cols-2">
          <Field label="Business name" error={errors.name} className="sm:col-span-2">
            {(id, d) => <Input id={id} aria-describedby={d} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} invalid={!!errors.name} />}
          </Field>
          <Field label="Business category">
            {(id) => (
              <Select id={id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                {BUSINESS_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Location" error={errors.location}>
            {(id, d) => <Input id={id} aria-describedby={d} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} invalid={!!errors.location} placeholder="e.g. Ikeja, Lagos" />}
          </Field>
          <Field label="Currency" hint="Prime Inventory works in one currency per business." className="sm:col-span-2">
            {(id, d) => <Input id={id} aria-describedby={d} value="Nigerian Naira (₦ NGN)" disabled />}
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" size="lg">
              Continue
            </Button>
          </div>
        </form>
      </Card>
    );
  }

function ProductsStep({ onNext }: { onNext: () => void }) {
    const { db, run } = useApp();
    const blank = { name: '', sku: '', category: CATEGORIES[0]!, price: '', openingStock: '', threshold: String(db.settings.defaultThreshold) };
    const [f, setF] = useState(blank);
    const [error, setError] = useState<string>();
    const add = (e: FormEvent) => {
      e.preventDefault();
      const r = run(
        { type: 'product.create', input: { name: f.name, sku: f.sku, category: f.category, price: Number(f.price || 'x'), threshold: Number(f.threshold || 'x'), openingStock: Number(f.openingStock || '0') } },
        { inlineErrors: true },
      );
      if (r.ok) {
        setF(blank);
        setError(undefined);
      } else setError(r.error.message);
    };
    return (
      <Card className="p-6 sm:p-8">
        <h1 className="text-h1 text-ink">Add your first products</h1>
        <p className="mt-1 text-sm text-muted">Start with your best sellers. You can add the rest later from Products.</p>
        <form onSubmit={add} noValidate className="mt-6 grid gap-3 sm:grid-cols-6">
          {error && <Alert tone="danger" className="sm:col-span-6">{error}</Alert>}
          <Field label="Product name" className="sm:col-span-3">
            {(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}
          </Field>
          <Field label="SKU" className="sm:col-span-1">
            {(id) => <Input id={id} value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value.toUpperCase() })} />}
          </Field>
          <Field label="Category" className="sm:col-span-2">
            {(id) => (
              <Select id={id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Selling price" className="sm:col-span-2">
            {(id) => <Input id={id} prefix="₦" inputMode="numeric" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/\D/g, '') })} />}
          </Field>
          <Field label="Opening stock" className="sm:col-span-2">
            {(id) => <Input id={id} inputMode="numeric" value={f.openingStock} onChange={(e) => setF({ ...f, openingStock: e.target.value.replace(/\D/g, '') })} placeholder="0" />}
          </Field>
          <Field label="Low-stock threshold" className="sm:col-span-2">
            {(id) => <Input id={id} inputMode="numeric" value={f.threshold} onChange={(e) => setF({ ...f, threshold: e.target.value.replace(/\D/g, '') })} />}
          </Field>
          <div className="sm:col-span-6">
            <Button type="submit" icon={<Plus className="h-4 w-4" />}>
              Add product
            </Button>
          </div>
        </form>

        {db.products.length > 0 && (
          <ul className="mt-6 divide-y divide-line rounded-ctl border border-line">
            {db.products.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium text-ink">{p.name}</span> <span className="text-muted">· {p.sku}</span>
                </span>
                <span className="text-muted">{money(p.price)}</span>
              </li>
            ))}
          </ul>
        )}
        <StepFooter onNext={onNext} canSkip={db.products.length === 0} />
      </Card>
    );
  }

function AlertsStep({ onNext }: { onNext: () => void }) {
    const { db, run } = useApp();
    const [threshold, setThreshold] = useState(String(db.settings.defaultThreshold));
    const [n, setN] = useState(db.settings.notifications);
    const save = () => {
      const r = run({ type: 'settings.update', settings: { defaultThreshold: Number(threshold || '0'), notifications: n } }, { silent: true });
      if (r.ok) onNext();
    };
    return (
      <Card className="p-6 sm:p-8">
        <h1 className="text-h1 text-ink">Stock alerts</h1>
        <p className="mt-1 text-sm text-muted">We'll flag products when available stock drops to their threshold.</p>
        <Field label="Default low-stock threshold" hint="Used for new products. Each product can have its own." className="mt-6 max-w-xs">
          {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value.replace(/\D/g, ''))} />}
        </Field>
        <div className="mt-4 divide-y divide-line">
          <Switch label="Low-stock alerts" description="When available stock is at or below the threshold." checked={n.lowStock} onChange={(v) => setN({ ...n, lowStock: v })} />
          <Switch label="Out-of-stock alerts" description="When nothing is available to sell." checked={n.outOfStock} onChange={(v) => setN({ ...n, outOfStock: v })} />
          <Switch label="Daily summary" description="A short end-of-day summary of stock and orders." checked={n.dailySummary} onChange={(v) => setN({ ...n, dailySummary: v })} />
        </div>
        <StepFooter onNext={save} canSkip onSkip={onNext} />
      </Card>
    );
  }

function TeamStep({ onNext }: { onNext: () => void }) {
    const { db, run } = useApp();
    const [f, setF] = useState({ name: '', contact: '' });
    const [error, setError] = useState<string>();
    const invited = db.users.filter((u) => u.status === 'invited');
    const add = (e: FormEvent) => {
      e.preventDefault();
      const r = run({ type: 'team.invite', name: f.name, contact: f.contact, role: 'staff' }, { inlineErrors: true });
      if (r.ok) {
        setF({ name: '', contact: '' });
        setError(undefined);
      } else setError(r.error.message);
    };
    return (
      <Card className="p-6 sm:p-8">
        <h1 className="text-h1 text-ink">Invite your team</h1>
        <p className="mt-1 text-sm text-muted">Staff can sell, check stock and receive deliveries. They can't change prices, adjust stock, see reports or manage the team unless you allow it.</p>
        <form onSubmit={add} noValidate className="mt-6 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          {error && <Alert tone="danger" className="sm:col-span-3">{error}</Alert>}
          <Field label="Name">{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
          <Field label="Email or phone">{(id) => <Input id={id} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} />}</Field>
          <Button type="submit" icon={<UserPlus className="h-4 w-4" />}>
            Invite
          </Button>
        </form>
        {invited.length > 0 && (
          <ul className="mt-5 divide-y divide-line rounded-ctl border border-line">
            {invited.map((u) => (
              <li key={u.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <span>
                  <span className="font-medium text-ink">{u.name}</span> <span className="text-muted">· {u.contact}</span>
                </span>
                <span className="text-xs text-muted">Invited · staff</span>
              </li>
            ))}
          </ul>
        )}
        <StepFooter onNext={onNext} canSkip={invited.length === 0} />
      </Card>
    );
}

function StepFooter({ onNext, canSkip, onSkip }: { onNext: () => void; canSkip?: boolean; onSkip?: () => void }) {
  return (
    <div className="mt-8 flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:justify-between">
      {canSkip ? (
        <Button variant="ghost" onClick={onSkip ?? onNext}>
          Skip for now
        </Button>
      ) : (
        <span />
      )}
      <Button variant="primary" size="lg" onClick={onNext}>
        Continue
      </Button>
    </div>
  );
}
