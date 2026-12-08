/** All displayed dates use the business time zone (see BUSINESS_TIME_ZONE in selectors). */
const TZ = 'Africa/Lagos';
const ngn = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('en-NG');

export const money = (n: number) => ngn.format(n).replace('NGN', '₦').replace(/\s/g, '');
export const qty = (n: number) => num.format(n);

/** Compact money for tight cards: ₦34.5k, ₦1.2m. Full value should be shown in a title. */
export function moneyCompact(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `₦${trim(n / 1_000_000)}m`;
  if (Math.abs(n) >= 100_000) return `₦${trim(n / 1_000)}k`;
  return money(n);
}
const trim = (n: number) => (Math.round(n * 10) / 10).toString();

export const signed = (n: number) => (n > 0 ? `+${qty(n)}` : n < 0 ? `−${qty(Math.abs(n))}` : '0');

export function dateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ });
}
export function dateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
}
export function relative(iso: string, now = Date.now()): string {
  const diff = (now - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} d ago`;
  return dateOnly(iso);
}
/** Today's date (yyyy-mm-dd) in business time. */
export const todayISODate = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join('');
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
