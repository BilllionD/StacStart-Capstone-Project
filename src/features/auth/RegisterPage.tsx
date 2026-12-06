/**
 * Business-owner sign-up. Three short steps so the first screen is not a wall of fields:
 *   1. Your account  2. Your business  3. Verify contact → then guided onboarding.
 * Staff never sign up here — they join through an owner's invitation (/accept-invite).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, Mail, Phone } from 'lucide-react';
import { isEmail, isNgPhone } from '@/domain/engine';
import { BUSINESS_CATEGORIES } from '@/domain/seed';
import { useStore } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { Alert, Button, Field, Input, Select } from '@/ui/primitives';
import { cx } from '@/ui/cx';
import { AuthLayout, PasswordRules, passwordValid } from './AuthLayout';
import { PasswordInput } from './PasswordInput';

type Step = 1 | 2 | 3;
type ContactMode = 'email' | 'phone';

const STEPS = ['Your account', 'Your business', 'Verify'];

export function RegisterPage() {
  const { register, contactExists } = useStore();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>(1);
  const [mode, setMode] = useState<ContactMode>('email');
  const [f, setF] = useState({ name: '', contact: '', password: '', terms: false, businessName: '', category: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [code, setCode] = useState('');
  const [demoCode] = useState(() => String(Math.floor(100000 + Math.random() * 900000)));
  const [resendIn, setResendIn] = useState(0);
  const { pending, submit } = useSubmit(500);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const set = (k: keyof typeof f) => (v: string | boolean) => {
    setF((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const step1 = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (f.name.trim().split(/\s+/).length < 2) errs.name = 'Enter your first and last name.';
    if (mode === 'email' && !isEmail(f.contact.trim())) errs.contact = 'Enter a valid email address, e.g. amaka@shop.com.';
    if (mode === 'phone' && !isNgPhone(f.contact.trim())) errs.contact = 'Enter a valid Nigerian mobile number, e.g. 0803 123 4567.';
    if (!errs.contact && contactExists(f.contact)) errs.contact = 'An account already uses this. Sign in instead, or reset your password.';
    if (!passwordValid(f.password)) errs.password = 'Your password needs at least 8 characters, including a number.';
    if (!f.terms) errs.terms = 'Accept the terms to continue.';
    setErrors(errs);
    if (!Object.keys(errs).length) setStep(2);
  };

  const step2 = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (f.businessName.trim().length < 2) errs.businessName = 'Enter your business name.';
    if (!f.category) errs.category = 'Choose what your business sells.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    void submit(() => {
      setResendIn(30);
      setStep(3);
    });
  };

  const step3 = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim() !== demoCode) {
      setErrors({ code: code.trim().length !== 6 ? 'Enter the 6-digit code.' : "That code doesn't match. Check it and try again." });
      return;
    }
    void submit(() => {
      const r = register({ name: f.name, contact: f.contact, password: f.password, businessName: f.businessName, category: f.category });
      if (r.ok) navigate('/onboarding', { replace: true });
      else {
        setErrors({ form: r.error });
        if (r.field === 'contact') setStep(1);
      }
    });
  };

  const first = f.name.trim().split(/\s+/)[0];

  return (
    <AuthLayout
      aside={
        <>
          <p className="text-[28px] font-semibold leading-tight tracking-tight">Set up your shop in about 5 minutes.</p>
          <ol className="mt-8 space-y-5 text-sm">
            {[
              ['Create your owner account', 'You get full control: products, stock, orders, reports and team.'],
              ['Add your products and opening stock', 'Start with a few. You can add the rest any time.'],
              ['Invite your sales staff', 'They can sell and record stock without touching your settings.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold">{i + 1}</span>
                <span>
                  <span className="block font-medium text-white">{t}</span>
                  <span className="text-white/65">{d}</span>
                </span>
              </li>
            ))}
          </ol>
        </>
      }
    >
      {/* Stepper */}
      <ol className="mb-7 flex items-center gap-2" aria-label="Sign-up progress">
        {STEPS.map((s, i) => {
          const n = (i + 1) as Step;
          const done = n < step;
          const current = n === step;
          return (
            <li key={s} className="flex flex-1 items-center gap-2" aria-current={current ? 'step' : undefined}>
              <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold', done ? 'bg-success text-white' : current ? 'bg-primary text-white' : 'bg-line text-muted')}>
                {done ? <Check className="h-3.5 w-3.5" aria-label="completed" /> : n}
              </span>
              <span className={cx('hidden text-xs font-medium sm:inline', current ? 'text-ink' : 'text-muted')}>{s}</span>
              {i < STEPS.length - 1 && <span className="h-px flex-1 bg-line" aria-hidden />}
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <>
          <h1 ref={heading} tabIndex={-1} className="text-h1 text-ink outline-none">
            Create your business account
          </h1>
          <p className="mt-1 text-sm text-muted">For business owners. Staff join through an invitation from you.</p>
          <form onSubmit={step1} noValidate className="mt-6 space-y-4">
            {errors.form && <Alert tone="danger">{errors.form}</Alert>}
            <Field label="Full name" error={errors.name}>
              {(id, d) => <Input id={id} aria-describedby={d} autoComplete="name" value={f.name} onChange={(e) => set('name')(e.target.value)} invalid={!!errors.name} placeholder="e.g. Amaka Eze" />}
            </Field>
            <div>
              <div role="radiogroup" aria-label="Sign up with" className="mb-2 inline-flex rounded-ctl border border-line bg-canvas p-0.5">
                {(['email', 'phone'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => { setMode(m); set('contact')(''); }}
                    className={cx('flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium', mode === m ? 'bg-white text-ink shadow-sm' : 'text-muted')}
                  >
                    {m === 'email' ? <Mail className="h-3.5 w-3.5" aria-hidden /> : <Phone className="h-3.5 w-3.5" aria-hidden />}
                    {m === 'email' ? 'Email' : 'Phone'}
                  </button>
                ))}
              </div>
              <Field label={mode === 'email' ? 'Email address' : 'Phone number'} error={errors.contact} hint={mode === 'phone' ? "We'll text you a code to verify it." : "We'll email you a code to verify it."}>
                {(id, d) => (
                  <Input
                    id={id}
                    aria-describedby={d}
                    type={mode === 'email' ? 'email' : 'tel'}
                    inputMode={mode === 'email' ? 'email' : 'tel'}
                    autoComplete={mode === 'email' ? 'email' : 'tel'}
                    value={f.contact}
                    onChange={(e) => set('contact')(e.target.value)}
                    invalid={!!errors.contact}
                    placeholder={mode === 'email' ? 'you@business.com' : '0803 123 4567'}
                  />
                )}
              </Field>
            </div>
            <Field label="Password" error={errors.password}>
              {(id, d) => (
                <>
                  <PasswordInput id={id} aria-describedby={d} autoComplete="new-password" value={f.password} onChange={(e) => set('password')(e.target.value)} invalid={!!errors.password} />
                  <PasswordRules value={f.password} />
                </>
              )}
            </Field>
            <div>
              <label className="flex items-start gap-2.5 text-[13px] text-muted">
                <input type="checkbox" checked={f.terms} onChange={(e) => set('terms')(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-line accent-primary" aria-invalid={!!errors.terms} />
                <span>I agree to the Terms of Service and Privacy Policy, and confirm I own or manage this business.</span>
              </label>
              {errors.terms && <p role="alert" className="mt-1 text-xs font-medium text-danger-text">{errors.terms}</p>}
            </div>
            <Button type="submit" variant="primary" size="lg" block>
              Continue
            </Button>
          </form>
          <p className="mt-6 text-center text-sm text-muted">
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-primary-text hover:underline">
              Sign in
            </Link>
          </p>
        </>
      )}

      {step === 2 && (
        <>
          <BackLink onClick={() => setStep(1)} />
          <h1 ref={heading} tabIndex={-1} className="text-h1 text-ink outline-none">
            {first ? `Nice to meet you, ${first}` : 'Your business'}
          </h1>
          <p className="mt-1 text-sm text-muted">This is what your team and documents will show. You can change it later.</p>
          <form onSubmit={step2} noValidate className="mt-6 space-y-4">
            <Field label="Business name" error={errors.businessName}>
              {(id, d) => <Input id={id} aria-describedby={d} autoComplete="organization" value={f.businessName} onChange={(e) => set('businessName')(e.target.value)} invalid={!!errors.businessName} placeholder="e.g. Prime Accessories Store" />}
            </Field>
            <Field label="What do you sell?" error={errors.category}>
              {(id, d) => (
                <Select id={id} aria-describedby={d} value={f.category} onChange={(e) => set('category')(e.target.value)} invalid={!!errors.category}>
                  <option value="">Choose a category…</option>
                  {BUSINESS_CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              )}
            </Field>
            <Button type="submit" variant="primary" size="lg" block loading={pending}>
              Send verification code
            </Button>
          </form>
        </>
      )}

      {step === 3 && (
        <>
          <BackLink onClick={() => setStep(2)} />
          <h1 ref={heading} tabIndex={-1} className="text-h1 text-ink outline-none">
            Verify your {mode === 'email' ? 'email' : 'phone'}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Enter the 6-digit code we sent to <span className="font-medium text-ink">{f.contact}</span>.
          </p>
          <Alert tone="info" className="mt-5" title="Demo mode">
            No message is actually sent. Your code is <span className="font-mono font-semibold tracking-widest">{demoCode}</span>
          </Alert>
          <form onSubmit={step3} noValidate className="mt-5 space-y-4">
            {errors.form && <Alert tone="danger">{errors.form}</Alert>}
            <Field label="Verification code" error={errors.code}>
              {(id, d) => (
                <Input
                  id={id}
                  aria-describedby={d}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => { setCode(e.target.value.replace(/\D/g, '')); setErrors({}); }}
                  invalid={!!errors.code}
                  className="h-12 text-center font-mono text-lg tracking-[0.5em]"
                  placeholder="••••••"
                />
              )}
            </Field>
            <Button type="submit" variant="primary" size="lg" block loading={pending}>
              Verify and create account
            </Button>
            <p className="text-center text-[13px] text-muted">
              Didn't get it?{' '}
              {resendIn > 0 ? (
                <span>Resend in {resendIn}s</span>
              ) : (
                <button type="button" className="font-medium text-primary-text hover:underline" onClick={() => setResendIn(30)}>
                  Resend code
                </button>
              )}
            </p>
          </form>
        </>
      )}
    </AuthLayout>
  );
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-ink">
      <ArrowLeft className="h-4 w-4" aria-hidden /> Back
    </button>
  );
}
