import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DEMO_PASSWORD, useStore } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { Alert, Button, Field, Input } from '@/ui/primitives';
import { AuthLayout } from './AuthLayout';
import { PasswordInput } from './PasswordInput';

export function LoginPage() {
  const { login } = useStore();
  const navigate = useNavigate();
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ contact?: string; password?: string; form?: string }>({});
  const { pending, submit } = useSubmit(500);

  const doLogin = (c: string, p: string) =>
    submit(() => {
      const r = login(c, p);
      if (r.ok) navigate('/', { replace: true });
      else setErrors({ form: r.error });
    });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!contact.trim()) errs.contact = 'Enter your email or phone number.';
    if (!password) errs.password = 'Enter your password.';
    setErrors(errs);
    if (!Object.keys(errs).length) void doLogin(contact, password);
  };

  const signInDemo = (c: string) => {
    setContact(c);
    setPassword(DEMO_PASSWORD);
    setErrors({});
    void doLogin(c, DEMO_PASSWORD);
  };

  return (
    <AuthLayout>
      <h1 className="text-h1 text-ink">Sign in</h1>
      <p className="mt-1 text-sm text-muted">Welcome back. Sign in to manage your stock and orders.</p>

      <form onSubmit={onSubmit} noValidate className="mt-7 space-y-4">
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Field label="Email or phone number" error={errors.contact}>
          {(id, d) => <Input id={id} aria-describedby={d} autoComplete="username" value={contact} onChange={(e) => setContact(e.target.value)} invalid={!!errors.contact} placeholder="you@business.com or 0803…" />}
        </Field>
        <Field label="Password" error={errors.password}>
          {(id, d) => <PasswordInput id={id} aria-describedby={d} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />}
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-[13px] font-medium text-primary-text hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" variant="primary" size="lg" block loading={pending}>
          Sign in
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        New to ShelfFlow?{' '}
        <Link to="/register" className="font-medium text-primary-text hover:underline">
          Create a business account
        </Link>
      </p>
      <p className="mt-2 text-center text-[13px] text-muted">
        Invited by your employer?{' '}
        <Link to="/accept-invite" className="font-medium text-primary-text hover:underline">
          Join your team
        </Link>
      </p>

      <div className="mt-8 rounded-card border border-dashed border-primary/40 bg-primary-soft/60 p-4">
        <p className="text-[13px] font-semibold text-ink">Explore the demo store</p>
        <p className="mt-0.5 text-xs text-muted">Prime Accessories Store, with realistic sample data. Password for both: {DEMO_PASSWORD}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button size="sm" onClick={() => signInDemo('owner@prime.demo')} disabled={pending}>
            Owner · Amaka
          </Button>
          <Button size="sm" onClick={() => signInDemo('staff@prime.demo')} disabled={pending}>
            Staff · Tunde
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
}
