import { describe, expect, it } from 'vitest';
import { execute, type Command } from './engine';
import { buildDemoDb, DEMO_OWNER_ID, DEMO_STAFF_ID } from './seed';
import { inventoryExceptions, inventoryTotals, orderStats, orderTotal, reconcile, resolveRange, stockOf } from './selectors';
import type { DB } from './types';

const owner = { userId: DEMO_OWNER_ID };
const last = <T,>(xs: T[]): T | undefined => xs[xs.length - 1];
const staff = { userId: DEMO_STAFF_ID };

function ok(db: DB, cmd: Command, ctx: { userId: string; key?: string } = owner) {
  const r = execute<string>(db, cmd, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return r;
}

function newProduct(db: DB) {
  const r = ok(db, { type: 'product.create', input: { name: 'Laptop Sleeve', sku: 'SLV-009', category: 'Computer Accessories', price: 9000, threshold: 3 } });
  return { db: r.db, id: r.value };
}

describe('demo seed', () => {
  it('reconciles', () => {
    const db = buildDemoDb();
    expect(reconcile(db)).toEqual({ ok: true, problems: [] });
    const t = inventoryTotals(db);
    expect(t.low.map((p) => p.sku).sort()).toEqual(['EAR-003', 'SCR-005']);
    expect(t.out.map((p) => p.sku)).toEqual(['PWB-006']);
    expect(t.available).toBe(t.onHand - t.reserved);
  });
});

describe('primary demo journey (brief §15)', () => {
  it('create → receive 20 → draft 5 → confirm reserves → fulfil deducts once', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 20 }).db;
    expect(stockOf(db, id)).toEqual({ onHand: 20, reserved: 0, available: 20 });

    const created = ok(db, { type: 'order.create', input: { customer: 'Customer Z', lines: [{ productId: id, qty: 5 }] } }, staff);
    db = created.db;
    const orderId = created.value;
    expect(stockOf(db, id).reserved).toBe(0); // draft doesn't reserve

    db = ok(db, { type: 'order.confirm', id: orderId }, staff).db;
    expect(stockOf(db, id)).toEqual({ onHand: 20, reserved: 5, available: 15 });

    db = ok(db, { type: 'order.fulfil', id: orderId }, staff).db;
    expect(stockOf(db, id)).toEqual({ onHand: 15, reserved: 0, available: 15 });

    const again = execute(db, { type: 'order.fulfil', id: orderId }, staff);
    expect(again.ok).toBe(false);
    expect(stockOf(db, id).onHand).toBe(15);
    expect(reconcile(db).ok).toBe(true);
  });
});

describe('business rules (brief §7)', () => {
  it('confirmation is all-or-nothing when one line lacks stock', () => {
    const db0 = buildDemoDb();
    const chg = db0.products.find((p) => p.sku === 'CHG-001')!.id;
    const pwb = db0.products.find((p) => p.sku === 'PWB-006')!.id; // out of stock
    const before = stockOf(db0, chg);
    const r = ok(db0, { type: 'order.create', input: { customer: 'X', lines: [{ productId: chg, qty: 2 }, { productId: pwb, qty: 1 }] } });
    const c = execute(r.db, { type: 'order.confirm', id: r.value }, owner);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.error.code).toBe('INSUFFICIENT_STOCK');
    expect(stockOf(r.db, chg)).toEqual(before);
  });

  it('only one of two confirmations for the last unit succeeds', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 1 }).db;
    const a = ok(db, { type: 'order.create', input: { customer: 'A', lines: [{ productId: id, qty: 1 }] } }, staff);
    const b = ok(a.db, { type: 'order.create', input: { customer: 'B', lines: [{ productId: id, qty: 1 }] } }, owner);
    db = b.db;
    const first = execute(db, { type: 'order.confirm', id: a.value }, staff);
    expect(first.ok).toBe(true);
    if (first.ok) db = first.db;
    const second = execute(db, { type: 'order.confirm', id: b.value }, owner);
    expect(second.ok).toBe(false);
    expect(stockOf(db, id).available).toBe(0);
  });

  it('cancelling a confirmed order releases the reservation exactly once', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 10 }).db;
    const o = ok(db, { type: 'order.create', input: { customer: 'A', lines: [{ productId: id, qty: 4 }] }, confirm: true });
    db = o.db;
    expect(stockOf(db, id).reserved).toBe(4);
    expect(execute(db, { type: 'order.cancel', id: o.value, reason: ' ' }, owner).ok).toBe(false); // reason required
    db = ok(db, { type: 'order.cancel', id: o.value, reason: 'Customer changed their mind' }).db;
    expect(stockOf(db, id)).toEqual({ onHand: 10, reserved: 0, available: 10 });
    expect(last(db.orders.find((x) => x.id === o.value)!.timeline)!.note).toBe('Customer changed their mind');
    expect(execute(db, { type: 'order.cancel', id: o.value, reason: 'again' }, owner).ok).toBe(false);
  });

  it('repeated submission with the same key creates no duplicate movement', () => {
    let { db, id } = newProduct(buildDemoDb());
    const key = 'k-test';
    db = ok(db, { type: 'stock.receive', productId: id, qty: 7 }, { ...owner, key }).db;
    const again = ok(db, { type: 'stock.receive', productId: id, qty: 7 }, { ...owner, key });
    expect(again.duplicate).toBe(true);
    expect(stockOf(again.db, id).onHand).toBe(7);
  });

  it('adjustments can never take on-hand below zero', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 2 }).db;
    const r = execute(db, { type: 'stock.adjust', productId: id, direction: 'decrease', qty: 3, reasonType: 'Lost', reason: 'Gone' }, owner);
    expect(r.ok).toBe(false);
  });

  it('price changes do not rewrite historical order prices', () => {
    const db = buildDemoDb();
    const historic = db.orders.find((o) => o.lines.some((l) => l.sku === 'SCR-005' && l.unitPrice === 2200));
    expect(historic).toBeDefined();
    expect(db.products.find((p) => p.sku === 'SCR-005')!.price).toBe(3000);
  });

  it('archived products keep history', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 3 }).db;
    db = ok(db, { type: 'product.archive', id }).db;
    expect(db.products.find((p) => p.id === id)!.archived).toBe(true);
    expect(db.movements.filter((m) => m.productId === id)).toHaveLength(2); // opening (0) + receipt
  });

  it('staff cannot perform restricted operations', () => {
    const db = buildDemoDb();
    const pid = db.products[0]!.id;
    const r = execute(db, { type: 'stock.adjust', productId: pid, direction: 'decrease', qty: 1, reasonType: 'Damaged', reason: 'x' }, staff);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('FORBIDDEN');
    expect(execute(db, { type: 'product.archive', id: pid }, staff).ok).toBe(false);
  });

  it('fulfilled order value equals the sum of fulfilled orders only', () => {
    const db = buildDemoDb();
    const s = orderStats(db, resolveRange({ preset: 'all' }));
    const expected = db.orders.filter((o) => o.status === 'fulfilled').reduce((t, o) => t + orderTotal(o), 0);
    expect(s.fulfilledValue).toBe(expected);
  });
});

// ---------------------------------------------------------------------------
// PRD Appendix B: acceptance scenarios
// ---------------------------------------------------------------------------
describe('PRD Appendix B scenarios', () => {
  it('B1 duplicate lines (4 + 4) are aggregated and rejected against 6 available', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 6 }).db;
    const o = ok(db, { type: 'order.create', input: { lines: [{ productId: id, qty: 4 }, { productId: id, qty: 4 }] } });
    expect(o.db.orders.find((x) => x.id === o.value)!.lines).toHaveLength(1);
    expect(o.db.orders.find((x) => x.id === o.value)!.lines[0]!.qty).toBe(8);
    const c = execute(o.db, { type: 'order.confirm', id: o.value }, owner);
    expect(c.ok).toBe(false);
    if (!c.ok) {
      expect(c.error.code).toBe('INSUFFICIENT_STOCK');
      expect(c.error.details?.[0]).toContain('needs 8, only 6 available');
    }
    expect(stockOf(o.db, id).reserved).toBe(0);
  });

  it('B2 two users confirm the last unit: exactly one succeeds', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 1 }).db;
    const a = ok(db, { type: 'order.create', input: { lines: [{ productId: id, qty: 1 }] } }, staff);
    const b = ok(a.db, { type: 'order.create', input: { lines: [{ productId: id, qty: 1 }] } }, owner);
    const r1 = execute(b.db, { type: 'order.confirm', id: a.value }, staff);
    expect(r1.ok).toBe(true);
    const r2 = execute(r1.ok ? r1.db : b.db, { type: 'order.confirm', id: b.value }, owner);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('B3 physical count 7 against 8 reserved creates an exception and blocks new reservations', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 10 }).db;
    const held = ok(db, { type: 'order.create', input: { customer: 'A', lines: [{ productId: id, qty: 8 }] }, confirm: true });
    db = held.db;
    const counted = ok(db, { type: 'stock.count', productId: id, counted: 7, note: 'Shelf count' });
    db = counted.db;
    expect(stockOf(db, id)).toEqual({ onHand: 7, reserved: 8, available: -1 });
    const mv = last(db.movements)!;
    expect(mv).toMatchObject({ type: 'adjustment', qty: -3, prevBalance: 10, newBalance: 7 });
    expect(mv.reason).toContain('Miscount');

    const ex = inventoryExceptions(db);
    expect(ex).toHaveLength(1);
    expect(ex[0]).toMatchObject({ onHand: 7, reserved: 8 });
    expect(ex[0]!.orders.map((o) => o.id)).toEqual([held.value]);
    expect(db.orders.find((o) => o.id === held.value)!.status).toBe('confirmed'); // never auto-cancelled
    expect(db.audit.some((a) => a.action === 'inventory.exception')).toBe(true);

    db = ok(db, { type: 'stock.receive', productId: id, qty: 5 }).db; // now 12 on hand, 8 reserved → resolved
    expect(inventoryExceptions(db)).toHaveLength(0);
    db = ok(db, { type: 'stock.count', productId: id, counted: 7 }).db; // back into exception
    const another = ok(db, { type: 'order.create', input: { lines: [{ productId: id, qty: 1 }] } });
    const blocked = execute(another.db, { type: 'order.confirm', id: another.value }, owner);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.details?.[0]).toContain('inventory exception');
    expect(reconcile(db).ok).toBe(true);
  });

  it('B4 price change ₦5,000 → ₦5,500 between draft and confirm requires acknowledgement', () => {
    let db = buildDemoDb();
    const p = ok(db, { type: 'product.create', input: { name: 'Desk Lamp', sku: 'LMP-010', category: 'Household', price: 5000, threshold: 1, openingStock: 10 } });
    db = p.db;
    const draft = ok(db, { type: 'order.create', input: { lines: [{ productId: p.value, qty: 2 }] } }, staff);
    db = ok(draft.db, { type: 'product.update', id: p.value, input: { name: 'Desk Lamp', sku: 'LMP-010', category: 'Household', price: 5500, threshold: 1 } }).db;

    const first = execute(db, { type: 'order.confirm', id: draft.value }, staff);
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.error.code).toBe('PRICE_CHANGED');
      expect(first.error.priceChanges).toEqual([{ productId: p.value, productName: 'Desk Lamp', qty: 2, oldPrice: 5000, newPrice: 5500 }]);
      expect(first.error.previousTotal).toBe(10000);
      expect(first.error.revisedTotal).toBe(11000);
    }
    expect(stockOf(db, p.value).reserved).toBe(0);

    db = ok(db, { type: 'order.confirm', id: draft.value, acknowledgePrices: true }, staff).db;
    const o = db.orders.find((x) => x.id === draft.value)!;
    expect(o.lines[0]!.unitPrice).toBe(5500);
    expect(orderTotal(o)).toBe(11000);

    // Later price changes don't alter the confirmed snapshot.
    db = ok(db, { type: 'product.update', id: p.value, input: { name: 'Desk Lamp', sku: 'LMP-010', category: 'Household', price: 6000, threshold: 1 } }).db;
    expect(orderTotal(db.orders.find((x) => x.id === draft.value)!)).toBe(11000);
  });

  it('B5 the same key and payload twice returns the original result with no duplicate effect', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 10 }).db;
    const cmd: Command = { type: 'order.create', input: { lines: [{ productId: id, qty: 2 }] }, confirm: true };
    const first = ok(db, cmd, { ...staff, key: 'retry-1' });
    const again = ok(first.db, cmd, { ...staff, key: 'retry-1' }); // simulated lost response, then retry
    expect(again.duplicate).toBe(true);
    expect(again.value).toBe(first.value);
    expect(again.db.orders).toHaveLength(first.db.orders.length);
    expect(stockOf(again.db, id).reserved).toBe(2);
  });

  it('B6 the same key with a different payload is rejected', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 7 }, { ...owner, key: 'k-1' }).db;
    const r = execute(db, { type: 'stock.receive', productId: id, qty: 9 }, { ...owner, key: 'k-1' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(stockOf(db, id).onHand).toBe(7);
    // Keys are scoped to the user: another user's identical key is independent.
    expect(execute(db, { type: 'stock.receive', productId: id, qty: 9 }, { ...staff, key: 'k-1' }).ok).toBe(true);
  });

  it('B7 staff cannot change an agreed price, and the denial is audited with no data change', () => {
    const db = buildDemoDb();
    const chg = db.products.find((p) => p.sku === 'CHG-001')!;
    const r = execute(db, { type: 'order.create', input: { lines: [{ productId: chg.id, qty: 1, unitPrice: chg.price - 500 }] } }, staff);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('FORBIDDEN');
      expect(r.db!.orders).toHaveLength(db.orders.length);
      expect(last(r.db!.audit)).toMatchObject({ userId: DEMO_STAFF_ID, outcome: 'denied', action: 'order.create' });
    }
  });

  it('B8 owner corrects a mistaken fulfilment with a linked reversal; staff cannot', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 10 }).db;
    const o = ok(db, { type: 'order.create', input: { lines: [{ productId: id, qty: 3 }] }, confirm: true });
    db = ok(o.db, { type: 'order.fulfil', id: o.value }).db;
    const fulfilment = last(db.movements)!;
    expect(stockOf(db, id).onHand).toBe(7);

    const denied = execute(db, { type: 'order.correctFulfilment', id: o.value, goodsLeft: false, reason: 'Marked by mistake' }, staff);
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN');

    db = ok(db, { type: 'order.correctFulfilment', id: o.value, goodsLeft: false, reason: 'Marked by mistake' }).db;
    const reversal = last(db.movements)!;
    expect(reversal).toMatchObject({ type: 'reversal', qty: 3, reversalOf: fulfilment.id, orderId: o.value });
    expect(db.movements.find((m) => m.id === fulfilment.id)).toEqual(fulfilment); // original untouched
    expect(stockOf(db, id)).toEqual({ onHand: 10, reserved: 3, available: 7 });
    expect(db.orders.find((x) => x.id === o.value)!.status).toBe('confirmed');
    expect(orderStats(db, resolveRange({ preset: 'all' })).fulfilledInPeriod.some((x) => x.id === o.value)).toBe(false);
    expect(reconcile(db).ok).toBe(true);

    // Fulfil again for real: deducts once more and reconciles.
    db = ok(db, { type: 'order.fulfil', id: o.value }).db;
    expect(stockOf(db, id).onHand).toBe(7);
    expect(reconcile(db).ok).toBe(true);
  });

  it('B8b if goods already left the shop, the correction does not restore stock', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 5 }).db;
    const o = ok(db, { type: 'order.create', input: { lines: [{ productId: id, qty: 2 }] }, confirm: true });
    db = ok(o.db, { type: 'order.fulfil', id: o.value }).db;
    const before = db.movements.length;
    db = ok(db, { type: 'order.correctFulfilment', id: o.value, goodsLeft: true, reason: 'Wrong customer collected' }).db;
    expect(db.movements).toHaveLength(before);
    expect(stockOf(db, id).onHand).toBe(3);
    expect(last(db.orders.find((x) => x.id === o.value)!.timeline)!.type).toBe('corrected');
  });

  it('B9 archived products are rejected in drafts and receipts', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'product.archive', id }).db;
    const d = execute(db, { type: 'order.create', input: { lines: [{ productId: id, qty: 1 }] } }, owner);
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.error.code).toBe('ARCHIVED');
    const r = execute(db, { type: 'stock.receive', productId: id, qty: 1 }, owner);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('ARCHIVED');
  });

  it('B10 dashboard counts only fulfilled orders, by fulfilment date in business time', () => {
    const db = buildDemoDb();
    const all = orderStats(db, resolveRange({ preset: 'all' }));
    expect(all.fulfilledInPeriod.every((o) => o.status === 'fulfilled')).toBe(true);
    expect(all.fulfilledInPeriod).toHaveLength(db.orders.filter((o) => o.status === 'fulfilled').length);
    // 23:30 UTC on 1 Mar is 00:30 WAT on 2 Mar, so it belongs to 2 Mar.
    const r = resolveRange({ preset: 'custom', from: '2026-03-02', to: '2026-03-02' });
    expect(r.start).toBe(Date.parse('2026-03-01T23:00:00Z'));
    expect(r.end).toBe(Date.parse('2026-03-02T22:59:59.999Z'));
  });

  it('zero opening stock still records exactly one opening movement', () => {
    const { db, id } = newProduct(buildDemoDb());
    const opening = db.movements.filter((m) => m.productId === id && m.type === 'opening');
    expect(opening).toHaveLength(1);
    expect(opening[0]!.qty).toBe(0);
  });

  it('customer reference is optional', () => {
    const { db, id } = newProduct(buildDemoDb());
    const r = execute(db, { type: 'order.create', input: { lines: [{ productId: id, qty: 1 }] } }, staff);
    expect(r.ok).toBe(true);
  });

  it('the demo includes a draft that needs price acknowledgement', () => {
    const db = buildDemoDb();
    const draft = db.orders.find((o) => o.customer === 'Customer I')!;
    const r = execute(db, { type: 'order.confirm', id: draft.id }, staff);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('PRICE_CHANGED');
  });
});
