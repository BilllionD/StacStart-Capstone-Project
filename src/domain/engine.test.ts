import { describe, expect, it } from 'vitest';
import { execute, type Command } from './engine';
import { buildDemoDb, DEMO_OWNER_ID, DEMO_STAFF_ID } from './seed';
import { inventoryTotals, orderStats, orderTotal, reconcile, resolveRange, stockOf } from './selectors';
import type { DB } from './types';

const owner = { userId: DEMO_OWNER_ID };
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
    db = ok(db, { type: 'order.cancel', id: o.value }).db;
    expect(stockOf(db, id)).toEqual({ onHand: 10, reserved: 0, available: 10 });
    expect(execute(db, { type: 'order.cancel', id: o.value }, owner).ok).toBe(false);
  });

  it('repeated submission with the same key creates no duplicate movement', () => {
    let { db, id } = newProduct(buildDemoDb());
    const key = 'k-test';
    db = ok(db, { type: 'stock.receive', productId: id, qty: 7 }, { ...owner, key }).db;
    const again = ok(db, { type: 'stock.receive', productId: id, qty: 7 }, { ...owner, key });
    expect(again.duplicate).toBe(true);
    expect(stockOf(again.db, id).onHand).toBe(7);
  });

  it('adjustments cannot reduce on-hand below reserved', () => {
    let { db, id } = newProduct(buildDemoDb());
    db = ok(db, { type: 'stock.receive', productId: id, qty: 10 }).db;
    db = ok(db, { type: 'order.create', input: { customer: 'A', lines: [{ productId: id, qty: 8 }] }, confirm: true }).db;
    const r = execute(db, { type: 'stock.adjust', productId: id, direction: 'decrease', qty: 3, reasonType: 'Damaged', reason: 'Dropped' }, owner);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('RESERVATION_CONFLICT');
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
    expect(db.movements.filter((m) => m.productId === id)).toHaveLength(1);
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
