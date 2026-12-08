import { useState, type FormEvent, type ReactNode } from 'react';
import { BUSINESS_CATEGORIES } from '@/domain/seed';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { useActions } from '@/features/actions/ActionsProvider';
import { PasswordInput } from '@/features/auth/PasswordInput';
import { PasswordRules, passwordValid } from '@/features/auth/AuthLayout';
import { ConfirmDialog } from '@/ui/overlays';
import { Alert, Button, Card, CardHeader, Field, Input, Select, Switch } from '@/ui/primitives';
import { Page, PageHeader } from '@/ui/page';
import { cx } from '@/ui/cx';

type Section = 'business' | 'alerts' | 'profile' | 'security' | 'demo';

export function SettingsPage() {
  const { db } = useApp();
  const actions = useActions();
  const canBusiness = actions.allowed('settings.business');
  const sections: { id: Section; label: string }[] = [
    { id: 'business', label: 'Business profile' },
    { id: 'alerts', label: 'Stock alerts & notifications' },
    { id: 'profile', label: 'Your profile' },
    { id: 'security', label: 'Security' },
    ...(db.isDemo ? [{ id: 'demo' as const, label: 'Demo data' }] : []),
  ];
  const [active, setActive] = useState<Section>('business');

  return (
    <Page>
      <PageHeader title="Settings" description="Manage your business, notifications and account." />
      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Settings sections" className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActive(s.id)}
              aria-current={active === s.id ? 'page' : undefined}
              className={cx('shrink-0 rounded-ctl px-3 py-2 text-left text-sm font-medium', active === s.id ? 'bg-primary-soft text-primary-text' : 'text-muted hover:bg-white hover:text-ink')}
            >
              {s.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0">
          {active === 'business' && <BusinessSection readOnly={!canBusiness} />}
          {active === 'alerts' && <AlertsSection readOnly={!canBusiness} />}
          {active === 'profile' && <ProfileSection />}
          {active === 'security' && <SecuritySection />}
          {active === 'demo' && <DemoSection />}
        </div>
      </div>
    </Page>
  );
}

function ReadOnlyNote({ show }: { show: boolean }) {
  return show ? (
    <Alert tone="info" className="mb-4">
      Only owners can change these settings.
    </Alert>
  ) : null;
}

function SectionCard({ title, description, children, footer }: { title: string; description?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <div className="p-4 sm:p-5">{children}</div>
      {footer && <div className="flex justify-end border-t border-line px-4 py-3 sm:px-5">{footer}</div>}
    </Card>
  );
}

function BusinessSection({ readOnly }: { readOnly: boolean }) {
  const { db, run } = useApp();
  const [f, setF] = useState({ name: db.business.name, category: db.business.category, location: db.business.location, phone: db.business.phone ?? '', address: db.business.address ?? '' });
  const [error, setError] = useState<string>();
  const { pending, submit } = useSubmit();
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(() => {
      const r = run({ type: 'settings.business', business: f }, { inlineErrors: true });
      setError(r.ok ? undefined : r.error.message);
    });
  };
  return (
    <form onSubmit={onSubmit} noValidate>
      <ReadOnlyNote show={readOnly} />
      <SectionCard
        title="Business profile"
        description="Shown to your team across the app."
        footer={!readOnly && <Button type="submit" variant="primary" loading={pending}>Save changes</Button>}
      >
        {error && <Alert tone="danger" className="mb-4">{error}</Alert>}
        <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name" className="sm:col-span-2">
            {(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}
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
          <Field label="Location">{(id) => <Input id={id} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />}</Field>
          <Field label="Business phone" optional>
            {(id) => <Input id={id} type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}
          </Field>
          <Field label="Address" optional>
            {(id) => <Input id={id} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />}
          </Field>
          <Field label="Currency" hint="One currency per business. Multi-currency isn't supported.">
            {(id, d) => <Input id={id} aria-describedby={d} value="Nigerian Naira (₦ NGN)" disabled />}
          </Field>
          <Field label="Time zone" hint="Used for dates, times and report periods.">
            {(id, d) => <Input id={id} aria-describedby={d} value="West Africa Time (WAT, UTC+1), Lagos" disabled />}
          </Field>
        </fieldset>
      </SectionCard>
    </form>
  );
}

function AlertsSection({ readOnly }: { readOnly: boolean }) {
  const { db, run } = useApp();
  const [threshold, setThreshold] = useState(String(db.settings.defaultThreshold));
  const n = db.settings.notifications;
  const setN = (k: keyof typeof n) => (v: boolean) => run({ type: 'settings.update', settings: { notifications: { ...n, [k]: v } } });
  return (
    <div className="space-y-5">
      <ReadOnlyNote show={readOnly} />
      <SectionCard
        title="Default low-stock threshold"
        description="Applied to new products. Each product can override it."
        footer={!readOnly && <Button variant="primary" onClick={() => run({ type: 'settings.update', settings: { defaultThreshold: Number(threshold || 'x') } })}>Save</Button>}
      >
        <Field label="Threshold (units)" className="max-w-xs">
          {(id) => <Input id={id} inputMode="numeric" value={threshold} disabled={readOnly} onChange={(e) => setThreshold(e.target.value.replace(/\D/g, ''))} />}
        </Field>
      </SectionCard>
      <SectionCard title="Notification preferences" description="In this demo, alerts appear in the app (bell icon) only. No email or SMS is sent.">
        <div className="divide-y divide-line">
          <Switch disabled={readOnly} label="Low-stock alerts" description="When available stock reaches a product's threshold." checked={n.lowStock} onChange={setN('lowStock')} />
          <Switch disabled={readOnly} label="Out-of-stock alerts" description="When nothing is available to sell." checked={n.outOfStock} onChange={setN('outOfStock')} />
          <Switch disabled={readOnly} label="Order confirmed" description="When a team member confirms an order." checked={n.orderConfirmed} onChange={setN('orderConfirmed')} />
          <Switch disabled={readOnly} label="Daily summary" description="End-of-day stock and order summary." checked={n.dailySummary} onChange={setN('dailySummary')} />
        </div>
      </SectionCard>
    </div>
  );
}

function ProfileSection() {
  const { user, run } = useApp();
  const [f, setF] = useState({ name: user.name, contact: user.contact });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const { pending, submit } = useSubmit();
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(() => {
      const r = run({ type: 'user.updateProfile', ...f }, { inlineErrors: true });
      setErrors(r.ok ? {} : { [r.error.field ?? 'name']: r.error.message });
    });
  };
  return (
    <form onSubmit={onSubmit} noValidate>
      <SectionCard title="Your profile" description={`Signed in as ${user.role === 'owner' ? 'an owner' : 'staff'}.`} footer={<Button type="submit" variant="primary" loading={pending}>Save profile</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" error={errors.name}>
            {(id, d) => <Input id={id} aria-describedby={d} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} invalid={!!errors.name} />}
          </Field>
          <Field label="Email or phone" error={errors.contact}>
            {(id, d) => <Input id={id} aria-describedby={d} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} invalid={!!errors.contact} />}
          </Field>
        </div>
      </SectionCard>
    </form>
  );
}

function SecuritySection() {
  const { changePassword, toast, logout } = useApp();
  const [f, setF] = useState({ current: '', next: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const { pending, submit } = useSubmit();
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!passwordValid(f.next)) return setErrors({ next: 'Use at least 8 characters, including a number.' });
    void submit(() => {
      const r = changePassword(f.current, f.next);
      if (r.ok) {
        setF({ current: '', next: '' });
        setErrors({});
        toast({ kind: 'success', title: 'Password changed' });
      } else setErrors({ [r.field ?? 'form']: r.error });
    });
  };
  return (
    <div className="space-y-5">
      <form onSubmit={onSubmit} noValidate>
        <SectionCard title="Change password" footer={<Button type="submit" variant="primary" loading={pending}>Update password</Button>}>
          {errors.form && <Alert tone="danger" className="mb-4">{errors.form}</Alert>}
          <div className="grid max-w-md gap-4">
            <Field label="Current password" error={errors.current}>
              {(id, d) => <PasswordInput id={id} aria-describedby={d} autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} invalid={!!errors.current} />}
            </Field>
            <Field label="New password" error={errors.next}>
              {(id, d) => (
                <>
                  <PasswordInput id={id} aria-describedby={d} autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} invalid={!!errors.next} />
                  <PasswordRules value={f.next} />
                </>
              )}
            </Field>
          </div>
        </SectionCard>
      </form>
      <SectionCard title="Sessions" description="This prototype keeps you signed in on this browser only.">
        <Button variant="danger-ghost" onClick={logout}>
          Sign out
        </Button>
      </SectionCard>
    </div>
  );
}

function DemoSection() {
  const { resetDemo, storageOk } = useApp();
  const [confirm, setConfirm] = useState(false);
  return (
    <SectionCard title="Demo data" description="This workspace uses sample data for Prime Accessories Store. Data is saved only in this browser (localStorage).">
      {!storageOk && (
        <Alert tone="warning" className="mb-4" title="Browser storage unavailable">
          Changes will be lost when you reload.
        </Alert>
      )}
      <Button variant="danger-ghost" onClick={() => setConfirm(true)}>
        Reset demo data
      </Button>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          resetDemo();
          setConfirm(false);
        }}
        tone="danger"
        title="Reset demo data?"
        confirmLabel="Reset data"
      >
        All products, stock movements, orders and team changes in the demo workspace go back to their starting state. Accounts you registered are not affected. This can't be undone.
      </ConfirmDialog>
    </SectionCard>
  );
}
