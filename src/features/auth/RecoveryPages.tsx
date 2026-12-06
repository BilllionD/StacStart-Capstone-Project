import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, MailCheck } from 'lucide-react';
import { isContact } from '@/domain/engine';
import { useStore } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { Alert, Button, Field, Input } from '@/ui/primitives';
import { AuthLayout, PasswordRules, passwordValid } from './AuthLayout';
import { PasswordInput } from './PasswordInput';

function BackToLogin() {
  return (
    <Link to="/login" className="mb-5 inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-ink">
      <ArrowLeft className="h-4 w-4" aria-hidden /> Back to sign in
    </Link>
  );
}

export function ForgotPasswordPage() {
  const { contactExists } = useStore();
  const navigate = useNavigate();
  const [contact, setContact] = useState('');
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [known, setKnown] = useState(false);
  const { pending, submit } = useSubmit(600);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isContact(contact.trim())) {
      setError('Enter the email or phone number you signed up with.');
      return;
    }
    void submit(() => {
      setKnown(contactExists(contact));
      setSent(true);
    });
  };

  return (
    <AuthLayout>
      <BackToLogin />
      {!sent ? (
        <>
          <h1 className="text-h1 text-ink">Reset your password</h1>
          <p className="mt-1 text-sm text-muted">Enter the email or phone number on your account and we'll send you a reset link.</p>
          <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
            <Field label="Email or phone number" error={error}>
              {(id, d) => <Input id={id} aria-describedby={d} value={contact} onChange={(e) => { setContact(e.target.value); setError(undefined); }} invalid={!!error} autoComplete="username" data-autofocus />}
            </Field>
            <Button type="submit" variant="primary" size="lg" block loading={pending}>
              Send reset link
            </Button>
          </form>
        </>
      ) : (
        <div>
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary-text">
            <MailCheck className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="mt-4 text-h1 text-ink">Check your messages</h1>
          {/* Same message whether or not the account exists, so the form can't be used to discover accounts. */}
          <p className="mt-1 text-sm text-muted">If an account exists for <span className="font-medium text-ink">{contact}</span>, a reset link is on its way. It expires in 30 minutes.</p>
          <Alert tone="info" className="mt-5" title="Demo mode">
            {known ? 'No message is sent. Open the reset link directly:' : 'No account matches this, so in a real system no link would be sent. Try owner@prime.demo.'}
          </Alert>
          {known && (
            <Button variant="primary" size="lg" block className="mt-4" onClick={() => navigate(`/reset-password?contact=${encodeURIComponent(contact.trim())}`)}>
              Open reset link
            </Button>
          )}
          <Button variant="ghost" block className="mt-2" onClick={() => setSent(false)}>
            Use a different email or phone
          </Button>
        </div>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const { resetPassword } = useStore();
  const [params] = useSearchParams();
  const contact = params.get('contact') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [done, setDone] = useState(false);
  const { pending, submit } = useSubmit(500);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!passwordValid(password)) errs.password = 'Use at least 8 characters, including a number.';
    if (confirm !== password) errs.confirm = "The passwords don't match.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    void submit(() => {
      const r = resetPassword(contact, password);
      if (r.ok) setDone(true);
      else setErrors({ form: r.error });
    });
  };

  if (done)
    return (
      <AuthLayout>
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-success-soft text-success">
          <CheckCircle2 className="h-6 w-6" aria-hidden />
        </span>
        <h1 className="mt-4 text-h1 text-ink">Password updated</h1>
        <p className="mt-1 text-sm text-muted">You can now sign in with your new password.</p>
        <Link to="/login" className="mt-6 flex h-12 items-center justify-center rounded-ctl bg-primary text-[15px] font-medium text-white hover:bg-primary-hover">
          Go to sign in
        </Link>
      </AuthLayout>
    );

  return (
    <AuthLayout>
      <BackToLogin />
      <h1 className="text-h1 text-ink">Choose a new password</h1>
      <p className="mt-1 text-sm text-muted">
        For <span className="font-medium text-ink">{contact || 'your account'}</span>
      </p>
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        {(errors.form || !contact) && (
          <Alert tone="danger" action={<Link to="/forgot-password" className="text-[13px] font-medium underline">Request a new link</Link>}>
            {errors.form ?? 'This reset link is incomplete.'}
          </Alert>
        )}
        <Field label="New password" error={errors.password}>
          {(id, d) => (
            <>
              <PasswordInput id={id} aria-describedby={d} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />
              <PasswordRules value={password} />
            </>
          )}
        </Field>
        <Field label="Confirm new password" error={errors.confirm}>
          {(id, d) => <PasswordInput id={id} aria-describedby={d} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={!!errors.confirm} />}
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={pending} disabled={!contact}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}

export function AcceptInvitePage() {
  const { findInvite, acceptInvite } = useStore();
  const navigate = useNavigate();
  const [contact, setContact] = useState('');
  const [invite, setInvite] = useState<ReturnType<typeof findInvite>>(null);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ contact?: string; password?: string; form?: string }>({});
  const { pending, submit } = useSubmit(500);

  const lookup = (e: FormEvent) => {
    e.preventDefault();
    const found = findInvite(contact);
    if (!found) setErrors({ contact: "We couldn't find a pending invitation for this. Ask the business owner to invite you." });
    else {
      setErrors({});
      setInvite(found);
    }
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    if (!passwordValid(password)) {
      setErrors({ password: 'Use at least 8 characters, including a number.' });
      return;
    }
    void submit(() => {
      const r = acceptInvite(contact, password);
      if (r.ok) navigate('/', { replace: true });
      else setErrors({ form: r.error });
    });
  };

  return (
    <AuthLayout>
      <BackToLogin />
      {!invite ? (
        <>
          <h1 className="text-h1 text-ink">Join your team</h1>
          <p className="mt-1 text-sm text-muted">Enter the email or phone number your employer invited.</p>
          <form onSubmit={lookup} noValidate className="mt-6 space-y-4">
            <Field label="Email or phone number" error={errors.contact} hint="Demo: try ibrahim@prime.demo">
              {(id, d) => <Input id={id} aria-describedby={d} value={contact} onChange={(e) => setContact(e.target.value)} invalid={!!errors.contact} data-autofocus />}
            </Field>
            <Button type="submit" variant="primary" size="lg" block>
              Find my invitation
            </Button>
          </form>
        </>
      ) : (
        <>
          <h1 className="text-h1 text-ink">Welcome, {invite.user.name.split(' ')[0]}</h1>
          <p className="mt-1 text-sm text-muted">
            You've been invited to <span className="font-medium text-ink">{invite.business}</span> as <span className="font-medium text-ink">{invite.user.role === 'owner' ? 'an owner' : 'staff'}</span>. Create a password to join.
          </p>
          <form onSubmit={join} noValidate className="mt-6 space-y-4">
            {errors.form && <Alert tone="danger">{errors.form}</Alert>}
            <Field label="Create a password" error={errors.password}>
              {(id, d) => (
                <>
                  <PasswordInput id={id} aria-describedby={d} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />
                  <PasswordRules value={password} />
                </>
              )}
            </Field>
            <Button type="submit" variant="primary" size="lg" block loading={pending}>
              Join {invite.business}
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
