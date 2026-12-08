import type { OrderStatus, StockLevel, StockStatus } from '@/domain/types';
import { qty } from '@/domain/format';
import { RANGE_LABELS, type DateRange, type RangePreset } from '@/domain/selectors';
import { Badge, Input, Select } from './primitives';
import { cx } from './cx';

export function StockBadge({ status, level }: { status: StockStatus; level?: StockLevel }) {
  if (status === 'exception') return <Badge tone="danger">Inventory exception</Badge>;
  if (status === 'out') {
    const heldByOrders = level && level.onHand > 0;
    return <Badge tone="danger">{heldByOrders ? 'All reserved' : 'Out of stock'}</Badge>;
  }
  if (status === 'low') return <Badge tone="warning">Low stock (available)</Badge>;
  return <Badge tone="success">In stock</Badge>;
}

const ORDER_TONE = { draft: 'neutral', confirmed: 'info', fulfilled: 'success', cancelled: 'danger' } as const;
export const ORDER_LABEL: Record<OrderStatus, string> = { draft: 'Draft', confirmed: 'Confirmed', fulfilled: 'Fulfilled', cancelled: 'Cancelled' };

export function OrderBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER_TONE[status]}>{ORDER_LABEL[status]}</Badge>;
}

/** The three stock numbers, always shown together with the same labels and order. */
export function StockTriplet({ level, size = 'md', className }: { level: StockLevel; size?: 'sm' | 'md'; className?: string }) {
  const items = [
    { label: 'On hand', value: level.onHand, hint: 'Physically in the store' },
    { label: 'Reserved', value: level.reserved, hint: 'Held for confirmed orders' },
    { label: 'Available', value: level.available, hint: 'On hand minus reserved', strong: true },
  ];
  return (
    <dl className={cx('grid grid-cols-3 divide-x divide-line rounded-ctl border border-line bg-canvas/50', className)}>
      {items.map((i) => (
        <div key={i.label} className={cx('px-3', size === 'sm' ? 'py-2' : 'py-3')} title={i.hint}>
          <dt className="text-xs text-muted">{i.label}</dt>
          <dd className={cx('mt-0.5 font-semibold tabular-nums', size === 'sm' ? 'text-base' : 'text-xl', i.strong ? 'text-primary-text' : 'text-ink')}>{qty(i.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DateRangeFilter({ value, onChange, className }: { value: DateRange; onChange: (r: DateRange) => void; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      <label className="sr-only" htmlFor="range-preset">
        Date range
      </label>
      <Select id="range-preset" value={value.preset} onChange={(e) => onChange({ ...value, preset: e.target.value as RangePreset })} className="w-[150px]">
        {(Object.keys(RANGE_LABELS) as RangePreset[]).map((k) => (
          <option key={k} value={k}>
            {RANGE_LABELS[k]}
          </option>
        ))}
      </Select>
      {value.preset === 'custom' && (
        <div className="flex items-center gap-2">
          <Input type="date" aria-label="From date" value={value.from ?? ''} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value })} className="w-[150px]" />
          <span className="text-sm text-muted">to</span>
          <Input type="date" aria-label="To date" value={value.to ?? ''} min={value.from} onChange={(e) => onChange({ ...value, to: e.target.value })} className="w-[150px]" />
        </div>
      )}
    </div>
  );
}

export function QtyChange({ n }: { n: number }) {
  return <span className={cx('font-semibold tabular-nums', n > 0 ? 'text-success-text' : n < 0 ? 'text-danger-text' : 'text-muted')}>{n > 0 ? `+${qty(n)}` : n < 0 ? `−${qty(-n)}` : '0'}</span>;
}

export function ProductThumb({ name, archived }: { name: string; archived?: boolean }) {
  const letters = name.split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
  return (
    <span aria-hidden className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold', archived ? 'bg-fill text-subtle' : 'bg-primary-soft text-primary-text')}>
      {letters}
    </span>
  );
}

export const MOVEMENT_LABEL = { opening: 'Opening stock', receipt: 'Stock received', adjustment: 'Adjustment', fulfilment: 'Order fulfilment', reversal: 'Fulfilment reversal' } as const;
