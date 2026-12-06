import { cx } from './cx';

/** ShelfFlow mark: an emerald tile with two shelves holding an amber box and a white box. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={cx('h-9 w-9 shrink-0', className)} aria-hidden>
      <rect width="36" height="36" rx="9" fill="#16856B" />
      <rect x="8" y="10" width="7" height="6" rx="1.5" fill="#F2B544" />
      <rect x="9" y="16.5" width="19" height="2" rx="1" fill="#FFFFFF" />
      <rect x="18" y="20" width="9" height="5.5" rx="1.5" fill="#FFFFFF" fillOpacity="0.85" />
      <rect x="8" y="26" width="20" height="2" rx="1" fill="#FFFFFF" />
    </svg>
  );
}

export function Logo({ tone = 'dark', className }: { tone?: 'dark' | 'light'; className?: string }) {
  return (
    <span className={cx('flex items-center gap-2.5', className)}>
      <LogoMark />
      <span className={cx('text-[16px] font-semibold tracking-tight', tone === 'light' ? 'text-white' : 'text-ink')}>ShelfFlow</span>
    </span>
  );
}
