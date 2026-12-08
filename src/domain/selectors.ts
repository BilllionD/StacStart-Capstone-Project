import type { DB, Movement, Order, OrderStatus, Product, StockLevel, StockStatus, User } from './types';

/** On-hand is the balance of the movement ledger. */
export function onHandOf(db: DB, productId: string): number {
  let total = 0;
  for (const m of db.movements) if (m.productId === productId) total += m.qty;
  return total;
}

/** Reserved is derived from confirmed order lines — it is never stored, so it cannot drift. */
export function reservedOf(db: DB, productId: string): number {
  let total = 0;
  for (const o of db.orders) {
    if (o.status !== 'confirmed') continue;
    for (const l of o.lines) if (l.productId === productId) total += l.qty;
  }
  return total;
}

export function stockOf(db: DB, productId: string): StockLevel {
  const onHand = onHandOf(db, productId);
  const reserved = reservedOf(db, productId);
  return { onHand, reserved, available: onHand - reserved };
}

/** "Low stock (available)" uses available stock. An exception (reserved > on hand) is shown separately. */
export function stockStatus(level: StockLevel, threshold: number): StockStatus {
  if (level.available < 0) return 'exception';
  if (level.available <= 0) return 'out';
  if (level.available <= threshold) return 'low';
  return 'ok';
}

export interface ProductRow extends Product, StockLevel {
  status: StockStatus;
}

export function productRows(db: DB, includeArchived = false): ProductRow[] {
  return db.products
    .filter((p) => includeArchived || !p.archived)
    .map((p) => {
      const s = stockOf(db, p.id);
      return { ...p, ...s, status: stockStatus(s, p.threshold) };
    });
}

export interface InventoryException {
  product: Product;
  onHand: number;
  reserved: number;
  /** Confirmed orders holding reservations for this product, oldest first. */
  orders: Order[];
}

/** Products whose reservations exceed the recorded physical on-hand (PRD §6.3). */
export function inventoryExceptions(db: DB): InventoryException[] {
  const out: InventoryException[] = [];
  for (const p of db.products) {
    const s = stockOf(db, p.id);
    if (s.available >= 0) continue;
    const orders = db.orders
      .filter((o) => o.status === 'confirmed' && o.lines.some((l) => l.productId === p.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    out.push({ product: p, onHand: s.onHand, reserved: s.reserved, orders });
  }
  return out;
}

/** Exceptions that affect a given order (empty when none). */
export function orderExceptions(db: DB, order: Order): InventoryException[] {
  if (order.status !== 'confirmed') return [];
  return inventoryExceptions(db).filter((e) => e.orders.some((o) => o.id === order.id));
}

export function orderTotal(o: Pick<Order, 'lines'>): number {
  return o.lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
}

export function orderUnits(o: Pick<Order, 'lines'>): number {
  return o.lines.reduce((sum, l) => sum + l.qty, 0);
}

/** Time of the latest event of this type (an order can be fulfilled again after a correction). */
export function eventAt(o: Order, type: OrderStatus | 'created'): string | undefined {
  for (let i = o.timeline.length - 1; i >= 0; i--) if (o.timeline[i]!.type === type) return o.timeline[i]!.at;
  return undefined;
}

export function customerLabel(o: Pick<Order, 'customer'>): string {
  return o.customer.trim() || 'No customer reference';
}

export function userName(db: DB, id: string): string {
  return db.users.find((u) => u.id === id)?.name ?? 'Unknown user';
}

export function findUser(db: DB, id: string | null | undefined): User | undefined {
  return id ? db.users.find((u) => u.id === id) : undefined;
}

// ---------- Date ranges ----------

export type RangePreset = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom';

export interface DateRange {
  preset: RangePreset;
  from?: string; // yyyy-mm-dd (custom)
  to?: string;
}

export const RANGE_LABELS: Record<RangePreset, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  all: 'All time',
  custom: 'Custom range',
};

/**
 * Business time zone. The MVP serves Nigerian retailers, so dates are bucketed in
 * West Africa Time (Africa/Lagos, UTC+1, no daylight saving) regardless of the device's zone.
 */
export const BUSINESS_TIME_ZONE = 'Africa/Lagos';
export const BUSINESS_TIME_ZONE_LABEL = 'West Africa Time (WAT, UTC+1)';
const TZ_OFFSET_MS = 60 * 60 * 1000;

/** Midnight (as a UTC timestamp) that starts the business day containing `t`. */
function businessDayStart(t: number): number {
  const day = 86_400_000;
  return Math.floor((t + TZ_OFFSET_MS) / day) * day - TZ_OFFSET_MS;
}

/** yyyy-mm-dd at the start of that day in business time. */
function businessDate(ymd: string): number {
  return new Date(ymd + 'T00:00:00Z').getTime() - TZ_OFFSET_MS;
}

export function resolveRange(r: DateRange, now = new Date()): { start: number; end: number } {
  const day = 86_400_000;
  const startOfToday = new Date(businessDayStart(now.getTime()));
  const endOfToday = new Date(startOfToday.getTime() + day - 1);
  switch (r.preset) {
    case 'today':
      return { start: startOfToday.getTime(), end: endOfToday.getTime() };
    case '7d':
      return { start: startOfToday.getTime() - 6 * day, end: endOfToday.getTime() };
    case '30d':
      return { start: startOfToday.getTime() - 29 * day, end: endOfToday.getTime() };
    case '90d':
      return { start: startOfToday.getTime() - 89 * day, end: endOfToday.getTime() };
    case 'all':
      return { start: 0, end: Number.MAX_SAFE_INTEGER };
    case 'custom': {
      const s = r.from ? businessDate(r.from) : 0;
      const e = r.to ? businessDate(r.to) + day - 1 : Number.MAX_SAFE_INTEGER;
      return { start: s, end: e };
    }
  }
}

export function inRange(iso: string | undefined, r: { start: number; end: number }): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= r.start && t <= r.end;
}

// ---------- Aggregates (dashboard + reports share these so they always agree) ----------

export interface InventoryTotals {
  products: number;
  onHand: number;
  reserved: number;
  available: number;
  low: ProductRow[];
  out: ProductRow[];
  exceptions: ProductRow[];
}

export function inventoryTotals(db: DB): InventoryTotals {
  const rows = productRows(db);
  return {
    products: rows.length,
    onHand: rows.reduce((s, r) => s + r.onHand, 0),
    reserved: rows.reduce((s, r) => s + r.reserved, 0),
    available: rows.reduce((s, r) => s + r.available, 0),
    low: rows.filter((r) => r.status === 'low'),
    out: rows.filter((r) => r.status === 'out'),
    exceptions: rows.filter((r) => r.status === 'exception'),
  };
}

export interface OrderStats {
  createdInPeriod: number;
  byStatus: Record<OrderStatus, number>;
  fulfilledInPeriod: Order[];
  fulfilledValue: number;
  orderedUnits: number;
  fulfilledUnits: number;
  openNow: { draft: number; confirmed: number };
}

/**
 * Period figures:
 * - "created in period" and status breakdown use the order's creation date, showing current status.
 * - Fulfilled value/units use the fulfilment date (an order created last month but fulfilled today counts today).
 * - Ordered units = units on non-cancelled orders created in the period.
 */
export function orderStats(db: DB, range: { start: number; end: number }): OrderStats {
  const created = db.orders.filter((o) => inRange(o.createdAt, range));
  const byStatus: Record<OrderStatus, number> = { draft: 0, confirmed: 0, fulfilled: 0, cancelled: 0 };
  for (const o of created) byStatus[o.status]++;
  const fulfilledInPeriod = db.orders.filter((o) => o.status === 'fulfilled' && inRange(eventAt(o, 'fulfilled'), range));
  return {
    createdInPeriod: created.length,
    byStatus,
    fulfilledInPeriod,
    fulfilledValue: fulfilledInPeriod.reduce((s, o) => s + orderTotal(o), 0),
    orderedUnits: created.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + orderUnits(o), 0),
    fulfilledUnits: fulfilledInPeriod.reduce((s, o) => s + orderUnits(o), 0),
    openNow: {
      draft: db.orders.filter((o) => o.status === 'draft').length,
      confirmed: db.orders.filter((o) => o.status === 'confirmed').length,
    },
  };
}

// ---------- Activity feed ----------

export type ActivityKind =
  | 'opening'
  | 'receipt'
  | 'adjustment'
  | 'fulfilment'
  | 'reversal'
  | 'order.created'
  | 'order.confirmed'
  | 'order.fulfilled'
  | 'order.cancelled'
  | 'order.edited'
  | 'order.corrected';

export interface Activity {
  id: string;
  kind: ActivityKind;
  at: string;
  userId: string;
  title: string;
  subtitle: string;
  qty?: number;
  orderId?: string;
  productId?: string;
}

const MOVEMENT_TITLES: Record<Movement['type'], string> = {
  opening: 'Opening stock',
  receipt: 'Stock received',
  adjustment: 'Stock adjusted',
  fulfilment: 'Stock out for order',
  reversal: 'Fulfilment reversed',
};

export function activityFeed(db: DB): Activity[] {
  const items: Activity[] = [];
  const productName = (id: string) => db.products.find((p) => p.id === id)?.name ?? 'Unknown product';
  for (const m of db.movements) {
    if (m.type === 'fulfilment') continue; // represented by the order.fulfilled event
    const order = m.orderId ? db.orders.find((o) => o.id === m.orderId) : undefined;
    items.push({
      id: 'm-' + m.id,
      kind: m.type,
      at: m.at,
      userId: m.userId,
      title: MOVEMENT_TITLES[m.type],
      subtitle: [productName(m.productId), m.reason ?? m.reference ?? order?.ref].filter(Boolean).join(' · '),
      qty: m.qty,
      productId: m.productId,
    });
  }
  for (const o of db.orders) {
    for (const [i, e] of o.timeline.entries()) {
      const units = orderUnits(o);
      items.push({
        id: `o-${o.id}-${i}`,
        kind: `order.${e.type}` as ActivityKind,
        at: e.at,
        userId: e.userId,
        title: `Order ${e.type}`,
        subtitle: [o.ref, o.customer.trim(), `${units} unit${units === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
        qty: e.type === 'fulfilled' ? -units : undefined,
        orderId: o.id,
      });
    }
  }
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * Reconciliation check: ledger running balances must chain, on-hand never negative, and each order's
 * net stock movements must match its state. Reservations exceeding on-hand are inventory
 * exceptions, surfaced separately, not reconciliation errors.
 */
export function reconcile(db: DB): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const balances = new Map<string, number>();
  const sorted = [...db.movements];
  for (const m of sorted) {
    const prev = balances.get(m.productId) ?? 0;
    if (m.prevBalance !== prev) problems.push(`Movement ${m.id}: previous balance ${m.prevBalance} ≠ ledger ${prev}`);
    if (m.newBalance !== m.prevBalance + m.qty) problems.push(`Movement ${m.id}: balance arithmetic mismatch`);
    balances.set(m.productId, m.newBalance);
  }
  for (const p of db.products) {
    const s = stockOf(db, p.id);
    if (s.onHand < 0) problems.push(`${p.name}: negative on-hand`);
    const openings = db.movements.filter((m) => m.productId === p.id && m.type === 'opening').length;
    if (openings > 1) problems.push(`${p.name}: more than one opening movement`);
  }
  for (const o of db.orders) {
    if (o.status === 'fulfilled') {
      const ms = db.movements.filter((m) => m.orderId === o.id);
      const moved = -ms.reduce((s, m) => s + m.qty, 0);
      if (moved !== orderUnits(o)) problems.push(`${o.ref}: fulfilment movements (${moved}) ≠ order units (${orderUnits(o)})`);
    } else {
      const net = db.movements.filter((m) => m.orderId === o.id).reduce((s, m) => s + m.qty, 0);
      if (net !== 0) problems.push(`${o.ref}: net stock movements (${net}) but is ${o.status}`);
    }
  }
  return { ok: problems.length === 0, problems };
}
