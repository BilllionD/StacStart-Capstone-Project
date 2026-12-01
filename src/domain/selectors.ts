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

export function stockStatus(level: StockLevel, threshold: number): StockStatus {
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

export function orderTotal(o: Pick<Order, 'lines'>): number {
  return o.lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
}

export function orderUnits(o: Pick<Order, 'lines'>): number {
  return o.lines.reduce((sum, l) => sum + l.qty, 0);
}

export function eventAt(o: Order, type: OrderStatus | 'created'): string | undefined {
  return o.timeline.find((e) => e.type === type)?.at;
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

export function resolveRange(r: DateRange, now = new Date()): { start: number; end: number } {
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const day = 86_400_000;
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
      const s = r.from ? new Date(r.from + 'T00:00:00').getTime() : 0;
      const e = r.to ? new Date(r.to + 'T23:59:59.999').getTime() : Number.MAX_SAFE_INTEGER;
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
  | 'order.created'
  | 'order.confirmed'
  | 'order.fulfilled'
  | 'order.cancelled'
  | 'order.edited';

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
        subtitle: `${o.ref} · ${o.customer} · ${units} unit${units === 1 ? '' : 's'}`,
        qty: e.type === 'fulfilled' ? -units : undefined,
        orderId: o.id,
      });
    }
  }
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

/** Reconciliation check: ledger running balances must chain, and on-hand must cover reservations. */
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
    if (s.available < 0) problems.push(`${p.name}: reserved exceeds on-hand`);
  }
  for (const o of db.orders) {
    if (o.status === 'fulfilled') {
      const ms = db.movements.filter((m) => m.orderId === o.id);
      const moved = -ms.reduce((s, m) => s + m.qty, 0);
      if (moved !== orderUnits(o)) problems.push(`${o.ref}: fulfilment movements (${moved}) ≠ order units (${orderUnits(o)})`);
    } else if (db.movements.some((m) => m.orderId === o.id)) {
      problems.push(`${o.ref}: has stock movements but is ${o.status}`);
    }
  }
  return { ok: problems.length === 0, problems };
}
