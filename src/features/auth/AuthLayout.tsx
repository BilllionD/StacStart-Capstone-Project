import type { ReactNode } from 'react';
import { Boxes, CheckCircle2, ReceiptText, ShieldCheck } from 'lucide-react';

export function AuthLayout({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-canvas">
      <aside className="relative hidden w-[44%] max-w-[560px] flex-col justify-between overflow-hidden bg-[#14204A] p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-sm font-bold">P</span>
          <span className="text-[15px] font-semibold">Prime Inventory</span>
        </div>
        <div>
          {aside ?? (
            <>
              <p className="text-[28px] font-semibold leading-tight tracking-tight">Know your stock. Manage your orders. Stay in control.</p>
              <p className="mt-3 max-w-sm text-[15px] text-white/70">Replace notebooks and spreadsheets with one simple place for products, stock and customer orders.</p>
              <ul className="mt-8 space-y-4 text-sm">
                {[
                  { icon: Boxes, t: 'See on-hand, reserved and available stock at a glance' },
                  { icon: ReceiptText, t: 'Confirmed orders reserve stock, so you never oversell' },
                  { icon: ShieldCheck, t: 'Give staff only the access they need' },
                ].map(({ icon: Icon, t }) => (
                  <li key={t} className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10">
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="pt-1.5 text-white/85">{t}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <p className="text-xs text-white/50">Demo prototype · data is stored only in this browser.</p>
      </aside>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="mb-8 flex items-center gap-2.5 lg:hidden">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-sm font-bold text-white">P</span>
          <span className="text-[15px] font-semibold text-ink">Prime Inventory</span>
        </div>
        <div className="w-full max-w-[420px]">{children}</div>
      </main>
    </div>
  );
}

export function PasswordRules({ value }: { value: string }) {
  const rules = [
    { ok: value.length >= 8, t: 'At least 8 characters' },
    { ok: /[a-zA-Z]/.test(value) && /\d/.test(value), t: 'Letters and at least one number' },
  ];
  return (
    <ul className="mt-1 space-y-1 text-xs" aria-label="Password requirements">
      {rules.map((r) => (
        <li key={r.t} className={r.ok ? 'flex items-center gap-1.5 text-success-text' : 'flex items-center gap-1.5 text-muted'}>
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {r.t}
          <span className="sr-only">{r.ok ? '(met)' : '(not met)'}</span>
        </li>
      ))}
    </ul>
  );
}

export const passwordValid = (v: string) => v.length >= 8 && /[a-zA-Z]/.test(v) && /\d/.test(v);
