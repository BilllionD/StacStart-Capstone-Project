/**
 * Business-logic layer. Every state change in the app goes through `execute`.
 * Commands are pure: (db, command, context) → Result with a new db, or an error and no change.
 *
 * Guarantees (brief §7):
 * - Permission is checked here, not just hidden in the UI.
 * - Validation happens fully before any write (all-or-nothing).
 * - Status guards make fulfil / cancel apply exactly once.
 * - An idempotency key makes a repeated submission return the original result with no new writes.
 */
import { can, permissionLabel } from './permissions';
import { stockOf } from './selectors';
import type {
  AuditEvent,
  DB,
  DomainError,
  PriceChange,
  Movement,
  Order,
  OrderLine,
  Permission,
  Product,
  Result,
  Role,
  Settings,
  Business,
} from './types';

export interface Ctx {
  userId: string;
  /** Idempotency key for this submission. Reusing a key replays the original result. */
  key?: string;
  now?: string;
}

export interface ProductInput {
  name: string;
  sku: string;
  category: string;
  description?: string;
  price: number;
  threshold: number;
  openingStock?: number;
}

export interface LineInput {
  productId: string;
  qty: number;
  unitPrice?: number;
}

export interface OrderInput {
  /** Optional customer reference. Phone numbers are not collected (PRD D-005). */
  customer?: string;
  lines: LineInput[];
}

export type AdjustDirection = 'increase' | 'decrease';

export type Command =
  | { type: 'product.create'; input: ProductInput }
  | { type: 'product.update'; id: string; input: Omit<ProductInput, 'openingStock'> }
  | { type: 'product.archive'; id: string }
  | { type: 'product.restore'; id: string }
  | { type: 'stock.receive'; productId: string; qty: number; reference?: string; note?: string }
  | { type: 'stock.adjust'; productId: string; direction: AdjustDirection; qty: number; reasonType: string; reason: string }
  /** Record a physical count; the engine works out the difference and records it as a Miscount adjustment. */
  | { type: 'stock.count'; productId: string; counted: number; note?: string }
  | { type: 'order.create'; input: OrderInput; confirm?: boolean; acknowledgePrices?: boolean }
  | { type: 'order.update'; id: string; input: OrderInput }
  | { type: 'order.confirm'; id: string; acknowledgePrices?: boolean }
  | { type: 'order.fulfil'; id: string }
  | { type: 'order.cancel'; id: string; reason: string }
  /** Owner-only correction of a mistaken fulfilment (PRD §6.8). */
  | { type: 'order.correctFulfilment'; id: string; goodsLeft: boolean; reason: string }
  | { type: 'team.invite'; name: string; contact: string; role: Role }
  | { type: 'team.setRole'; userId: string; role: Role }
  | { type: 'team.setStatus'; userId: string; status: 'active' | 'inactive' }
  | { type: 'team.setStaffPermission'; permission: Permission; granted: boolean }
  | { type: 'settings.business'; business: Partial<Business> }
  | { type: 'settings.update'; settings: Partial<Settings> }
  | { type: 'user.updateProfile'; name: string; contact: string };

const MAX_QTY = 100_000;

const fail = (code: DomainError['code'], message: string, extra?: Partial<DomainError>): Result<never> => ({
  ok: false,
  error: { code, message, ...extra },
});

function forbidden(perm: Permission): Result<never> {
  return fail('FORBIDDEN', `You don't have permission to ${permissionLabel(perm)}. Ask the business owner for access.`);
}

function isWholeQty(n: number, min = 1) {
  return Number.isInteger(n) && n >= min && n <= MAX_QTY;
}

function nextId(db: DB, prefix: string): [string, DB] {
  const n = db.seq.id + 1;
  return [`${prefix}${n.toString(36)}`, { ...db, seq: { ...db.seq, id: n } }];
}

function appendMovement(db: DB, m: Omit<Movement, 'id' | 'prevBalance' | 'newBalance'>): DB {
  const prev = stockOf(db, m.productId).onHand;
  const [id, next] = nextId(db, 'mv');
  return { ...next, movements: [...next.movements, { ...m, id, prevBalance: prev, newBalance: prev + m.qty }] };
}

function validateProduct(db: DB, input: ProductInput, excludeId?: string): DomainError | null {
  if (!input.name.trim()) return { code: 'VALIDATION', field: 'name', message: 'Enter a product name.' };
  const sku = input.sku.trim().toUpperCase();
  if (!sku) return { code: 'VALIDATION', field: 'sku', message: 'Enter a SKU.' };
  if (!/^[A-Z0-9-]{2,20}$/.test(sku))
    return { code: 'VALIDATION', field: 'sku', message: 'Use 2–20 letters, numbers or dashes.' };
  if (db.products.some((p) => p.id !== excludeId && p.sku.toUpperCase() === sku))
    return { code: 'VALIDATION', field: 'sku', message: `SKU ${sku} is already used by another product.` };
  if (!input.category.trim()) return { code: 'VALIDATION', field: 'category', message: 'Choose a category.' };
  if (!Number.isInteger(input.price) || input.price <= 0)
    return { code: 'VALIDATION', field: 'price', message: 'Enter a selling price above ₦0, in whole Naira.' };
  if (!Number.isInteger(input.threshold) || input.threshold < 0)
    return { code: 'VALIDATION', field: 'threshold', message: 'Enter a threshold of 0 or more.' };
  if (input.openingStock !== undefined && !isWholeQty(input.openingStock, 0))
    return { code: 'VALIDATION', field: 'openingStock', message: 'Opening stock must be a whole number, 0 or more.' };
  return null;
}

/** Normalise order lines: merge duplicate products, snapshot name/SKU/price. */
function buildLines(
  db: DB,
  lines: LineInput[],
  allowPriceEdit: boolean,
  previouslyAgreed: OrderLine[] = [],
): OrderLine[] | DomainError {
  if (lines.length === 0) return { code: 'VALIDATION', field: 'lines', message: 'Add at least one product.' };
  const merged = new Map<string, LineInput>();
  for (const l of lines) {
    const existing = merged.get(l.productId);
    merged.set(l.productId, existing ? { ...existing, qty: existing.qty + l.qty } : { ...l });
  }
  const out: OrderLine[] = [];
  for (const l of merged.values()) {
    const p = db.products.find((x) => x.id === l.productId);
    if (!p) return { code: 'NOT_FOUND', message: 'A product on this order no longer exists.' };
    if (p.archived) return { code: 'ARCHIVED', message: `${p.name} is archived and can't be added to orders.` };
    if (!isWholeQty(l.qty)) return { code: 'VALIDATION', field: 'lines', message: `Quantity for ${p.name} must be a whole number of at least 1.` };
    const before = previouslyAgreed.find((x) => x.productId === p.id);
    // The displayed list price is kept from the draft so confirmation can detect a later price change.
    const listPrice = before?.listPrice ?? p.price;
    const unitPrice = l.unitPrice ?? before?.unitPrice ?? listPrice;
    if (!Number.isInteger(unitPrice) || unitPrice <= 0)
      return { code: 'VALIDATION', field: 'lines', message: `Agreed price for ${p.name} must be above ₦0.` };
    if (unitPrice !== p.price && unitPrice !== listPrice && unitPrice !== before?.unitPrice && !allowPriceEdit)
      return { code: 'FORBIDDEN', message: `You don't have permission to change agreed unit prices. Ask the business owner for access.` };
    out.push({ productId: p.id, productName: p.name, sku: p.sku, qty: l.qty, unitPrice, listPrice });
  }
  return out;
}

/** Validate every line before reserving anything. Returns all shortfalls, not just the first. */
function checkAvailability(db: DB, order: Order): DomainError | null {
  const shortfalls: string[] = [];
  for (const l of order.lines) {
    const p = db.products.find((x) => x.id === l.productId);
    if (!p) return { code: 'NOT_FOUND', message: `${l.productName} no longer exists.` };
    if (p.archived) return { code: 'ARCHIVED', message: `${p.name} has been archived. Remove it from the order to confirm.` };
    const s = stockOf(db, l.productId);
    if (s.available < 0)
      shortfalls.push(`${p.name}: inventory exception (${s.reserved} reserved but only ${s.onHand} on hand). New reservations are blocked until the owner resolves it.`);
    else if (l.qty > s.available) shortfalls.push(`${p.name}: needs ${l.qty}, only ${s.available} available`);
  }
  if (shortfalls.length)
    return {
      code: 'INSUFFICIENT_STOCK',
      message: `Not enough stock to confirm ${order.ref}. Nothing was reserved.`,
      details: shortfalls,
    };
  return null;
}

/** Lines drafted at a list price that has since changed (custom agreed prices are left alone). */
function priceChanges(db: DB, order: Order): PriceChange[] {
  const out: PriceChange[] = [];
  for (const l of order.lines) {
    const p = db.products.find((x) => x.id === l.productId);
    if (!p || l.unitPrice !== l.listPrice || p.price === l.listPrice) continue;
    out.push({ productId: p.id, productName: p.name, qty: l.qty, oldPrice: l.listPrice, newPrice: p.price });
  }
  return out;
}

const lineTotal = (lines: Pick<OrderLine, 'qty' | 'unitPrice'>[]) => lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);

function run(db: DB, cmd: Command, ctx: Ctx, now: string): Result<unknown> {
  const user = db.users.find((u) => u.id === ctx.userId);
  if (!user) return fail('FORBIDDEN', 'You are not signed in to this business.');
  if (user.status !== 'active') return fail('FORBIDDEN', 'Your access to this business has been deactivated.');
  const need = (p: Permission) => (can(db, user, p) ? null : forbidden(p));

  switch (cmd.type) {
    // ---------------- Products ----------------
    case 'product.create': {
      const denied = need('product.create');
      if (denied) return denied;
      const err = validateProduct(db, cmd.input);
      if (err) return { ok: false, error: err };
      const [id, d1] = nextId(db, 'p');
      const product: Product = {
        id,
        name: cmd.input.name.trim(),
        sku: cmd.input.sku.trim().toUpperCase(),
        category: cmd.input.category.trim(),
        description: cmd.input.description?.trim() || undefined,
        price: cmd.input.price,
        threshold: cmd.input.threshold,
        archived: false,
        createdAt: now,
        createdBy: user.id,
      };
      let next: DB = { ...d1, products: [...d1.products, product] };
      // Exactly one opening movement per product, even when the opening balance is zero (PRD §6.4).
      const opening = cmd.input.openingStock ?? 0;
      next = appendMovement(next, { productId: id, type: 'opening', qty: opening, reason: 'Opening balance', userId: user.id, at: now });
      return { ok: true, db: next, value: id, message: `${product.name} added with ${opening} unit${opening === 1 ? '' : 's'} opening stock.` };
    }
    case 'product.update': {
      const denied = need('product.edit');
      if (denied) return denied;
      const p = db.products.find((x) => x.id === cmd.id);
      if (!p) return fail('NOT_FOUND', 'Product not found.');
      const err = validateProduct(db, cmd.input, p.id);
      if (err) return { ok: false, error: err };
      const updated: Product = {
        ...p,
        name: cmd.input.name.trim(),
        sku: cmd.input.sku.trim().toUpperCase(),
        category: cmd.input.category.trim(),
        description: cmd.input.description?.trim() || undefined,
        price: cmd.input.price,
        threshold: cmd.input.threshold,
      };
      // Orders keep their own snapshot of name/SKU/price, so nothing historical changes here.
      return { ok: true, db: { ...db, products: db.products.map((x) => (x.id === p.id ? updated : x)) }, value: p.id, message: `${updated.name} updated.` };
    }
    case 'product.archive': {
      const denied = need('product.archive');
      if (denied) return denied;
      const p = db.products.find((x) => x.id === cmd.id);
      if (!p) return fail('NOT_FOUND', 'Product not found.');
      if (p.archived) return fail('INVALID_TRANSITION', `${p.name} is already archived.`);
      const { reserved } = stockOf(db, p.id);
      if (reserved > 0)
        return fail('RESERVATION_CONFLICT', `${p.name} has ${reserved} units reserved for confirmed orders. Fulfil or cancel those orders first.`);
      return {
        ok: true,
        db: { ...db, products: db.products.map((x) => (x.id === p.id ? { ...x, archived: true, archivedAt: now } : x)) },
        value: p.id,
        message: `${p.name} archived. Its history stays available.`,
      };
    }
    case 'product.restore': {
      const denied = need('product.archive');
      if (denied) return denied;
      const p = db.products.find((x) => x.id === cmd.id);
      if (!p) return fail('NOT_FOUND', 'Product not found.');
      if (!p.archived) return fail('INVALID_TRANSITION', `${p.name} is not archived.`);
      return {
        ok: true,
        db: { ...db, products: db.products.map((x) => (x.id === p.id ? { ...x, archived: false, archivedAt: undefined } : x)) },
        value: p.id,
        message: `${p.name} restored.`,
      };
    }

    // ---------------- Stock ----------------
    case 'stock.receive': {
      const denied = need('stock.receive');
      if (denied) return denied;
      const p = db.products.find((x) => x.id === cmd.productId);
      if (!p) return fail('NOT_FOUND', 'Choose a product.', { field: 'productId' });
      if (p.archived) return fail('ARCHIVED', `${p.name} is archived. Restore it before receiving stock.`);
      if (!isWholeQty(cmd.qty)) return fail('VALIDATION', `Enter a whole number between 1 and ${MAX_QTY.toLocaleString()}.`, { field: 'qty' });
      const next = appendMovement(db, {
        productId: p.id,
        type: 'receipt',
        qty: cmd.qty,
        reference: cmd.reference?.trim() || undefined,
        reason: cmd.note?.trim() || undefined,
        userId: user.id,
        at: now,
      });
      const after = stockOf(next, p.id);
      return { ok: true, db: next, value: p.id, message: `Received ${cmd.qty} × ${p.name}. On hand is now ${after.onHand}.` };
    }
    case 'stock.adjust': {
      const denied = need('stock.adjust');
      if (denied) return denied;
      const p = db.products.find((x) => x.id === cmd.productId);
      if (!p) return fail('NOT_FOUND', 'Choose a product.', { field: 'productId' });
      if (!isWholeQty(cmd.qty)) return fail('VALIDATION', 'Enter a whole number of at least 1.', { field: 'qty' });
      if (!cmd.reason.trim()) return fail('VALIDATION', 'A reason is required for every adjustment.', { field: 'reason' });
      const s = stockOf(db, p.id);
      const delta = cmd.direction === 'increase' ? cmd.qty : -cmd.qty;
      const result = s.onHand + delta;
      if (result < 0) return fail('VALIDATION', `Only ${s.onHand} on hand. You can't remove ${cmd.qty}.`, { field: 'qty' });
      // A genuine physical discrepancy is recorded even if reservations now exceed on-hand.
      // That creates an inventory exception rather than rejecting the count (PRD §6.3).
      const next = appendMovement(db, {
        productId: p.id,
        type: 'adjustment',
        qty: delta,
        reason: `${cmd.reasonType}: ${cmd.reason.trim()}`,
        userId: user.id,
        at: now,
      });
      return { ok: true, db: next, value: p.id, message: adjustedMessage(p.name, delta, result, s.reserved) };
    }
    case 'stock.count': {
      const denied = need('stock.adjust');
      if (denied) return denied;
      const p = db.products.find((x) => x.id === cmd.productId);
      if (!p) return fail('NOT_FOUND', 'Choose a product.', { field: 'productId' });
      if (!isWholeQty(cmd.counted, 0)) return fail('VALIDATION', 'Enter the counted quantity as a whole number, 0 or more.', { field: 'counted' });
      const s = stockOf(db, p.id);
      const delta = cmd.counted - s.onHand;
      if (delta === 0) return { ok: true, db, value: p.id, message: `Count matches the recorded ${s.onHand} on hand. Nothing was adjusted.` };
      const note = cmd.note?.trim();
      const next = appendMovement(db, {
        productId: p.id,
        type: 'adjustment',
        qty: delta,
        reason: `Miscount: physical count ${cmd.counted}, recorded ${s.onHand}${note ? ` · ${note}` : ''}`,
        userId: user.id,
        at: now,
      });
      return { ok: true, db: next, value: p.id, message: adjustedMessage(p.name, delta, cmd.counted, s.reserved) };
    }

    // ---------------- Orders ----------------
    case 'order.create': {
      const denied = need('order.create');
      if (denied) return denied;
      const lines = buildLines(db, cmd.input.lines, can(db, user, 'order.editPrice'));
      if (!Array.isArray(lines)) return { ok: false, error: lines };
      const [id, d1] = nextId(db, 'o');
      const n = d1.seq.order + 1;
      const order: Order = {
        id,
        ref: `ORD-${n}`,
        customer: cmd.input.customer?.trim() ?? '',
        lines,
        status: 'draft',
        createdBy: user.id,
        createdAt: now,
        timeline: [{ type: 'created', at: now, userId: user.id }],
      };
      const next: DB = { ...d1, seq: { ...d1.seq, order: n }, orders: [...d1.orders, order] };
      if (cmd.confirm) {
        const confirmed = run(next, { type: 'order.confirm', id, acknowledgePrices: cmd.acknowledgePrices }, ctx, now);
        if (!confirmed.ok) {
          // All-or-nothing: nothing is saved. The UI keeps the form so the user can fix it or save a draft.
          // The draft was never saved, so don't mention its reference number.
          const message =
            confirmed.error.code === 'INSUFFICIENT_STOCK'
              ? 'Not enough stock to confirm this order. Nothing was saved or reserved.'
              : `${confirmed.error.message.replace(order.ref, 'this order')} The order wasn't saved.`;
          return { ok: false, error: { ...confirmed.error, message } };
        }
        return { ok: true, db: confirmed.db, value: id, message: `${order.ref} confirmed. Stock reserved.` };
      }
      return { ok: true, db: next, value: id, message: `${order.ref} saved as draft. No stock reserved yet.` };
    }
    case 'order.update': {
      const denied = need('order.create');
      if (denied) return denied;
      const o = db.orders.find((x) => x.id === cmd.id);
      if (!o) return fail('NOT_FOUND', 'Order not found.');
      if (o.status !== 'draft') return fail('INVALID_TRANSITION', `${o.ref} is ${o.status}. Only draft orders can be edited.`);
      // Keep existing agreed prices for lines whose price wasn't changed.
      const lines = buildLines(db, cmd.input.lines, can(db, user, 'order.editPrice'), o.lines);
      if (!Array.isArray(lines)) return { ok: false, error: lines };
      const updated: Order = {
        ...o,
        customer: cmd.input.customer?.trim() ?? '',
        lines,
        timeline: [...o.timeline, { type: 'edited', at: now, userId: user.id }],
      };
      return { ok: true, db: { ...db, orders: db.orders.map((x) => (x.id === o.id ? updated : x)) }, value: o.id, message: `${o.ref} updated.` };
    }
    case 'order.confirm': {
      const denied = need('order.confirm');
      if (denied) return denied;
      const o = db.orders.find((x) => x.id === cmd.id);
      if (!o) return fail('NOT_FOUND', 'Order not found.');
      if (o.status !== 'draft')
        return fail('INVALID_TRANSITION', o.status === 'confirmed' ? `${o.ref} is already confirmed.` : `${o.ref} is ${o.status} and can't be confirmed.`);
      const err = checkAvailability(db, o);
      if (err) return { ok: false, error: err };
      // Price snapshot at confirmation (PRD §6.6): a changed list price needs explicit acknowledgement.
      const changes = priceChanges(db, o);
      let lines = o.lines;
      if (changes.length) {
        lines = o.lines.map((l) => {
          const c = changes.find((x) => x.productId === l.productId);
          return c ? { ...l, unitPrice: c.newPrice, listPrice: c.newPrice } : l;
        });
        if (!cmd.acknowledgePrices)
          return {
            ok: false,
            error: {
              code: 'PRICE_CHANGED',
              message: `Prices changed since ${o.ref} was drafted. Review the new total before confirming. Nothing was reserved.`,
              details: changes.map((c) => `${c.productName}: was ${c.oldPrice}, now ${c.newPrice}`),
              priceChanges: changes,
              previousTotal: lineTotal(o.lines),
              revisedTotal: lineTotal(lines),
            },
          };
      }
      const note = changes.length ? `Price change acknowledged: ${changes.map((c) => c.productName).join(', ')}` : undefined;
      const updated: Order = { ...o, lines, status: 'confirmed', timeline: [...o.timeline, { type: 'confirmed', at: now, userId: user.id, note }] };
      return {
        ok: true,
        db: { ...db, orders: db.orders.map((x) => (x.id === o.id ? updated : x)) },
        value: o.id,
        message: `${o.ref} confirmed. ${o.lines.reduce((s, l) => s + l.qty, 0)} units reserved.`,
      };
    }
    case 'order.fulfil': {
      const denied = need('order.fulfil');
      if (denied) return denied;
      const o = db.orders.find((x) => x.id === cmd.id);
      if (!o) return fail('NOT_FOUND', 'Order not found.');
      if (o.status === 'fulfilled') return fail('INVALID_TRANSITION', `${o.ref} was already fulfilled. Stock was not deducted again.`);
      if (o.status !== 'confirmed')
        return fail('INVALID_TRANSITION', o.status === 'draft' ? `Confirm ${o.ref} before fulfilling it.` : `${o.ref} is cancelled and can't be fulfilled.`);
      // Flip status first so reservation is released, then deduct on-hand once per line.
      let next: DB = {
        ...db,
        orders: db.orders.map((x) =>
          x.id === o.id ? { ...x, status: 'fulfilled' as const, timeline: [...x.timeline, { type: 'fulfilled' as const, at: now, userId: user.id }] } : x,
        ),
      };
      for (const l of o.lines) {
        next = appendMovement(next, { productId: l.productId, type: 'fulfilment', qty: -l.qty, orderId: o.id, reference: o.ref, userId: user.id, at: now });
        if (stockOf(next, l.productId).onHand < 0) return fail('INSUFFICIENT_STOCK', `On-hand stock for ${l.productName} would go negative. Nothing was changed.`);
      }
      return { ok: true, db: next, value: o.id, message: `${o.ref} fulfilled. Stock deducted and reservation released.` };
    }
    case 'order.cancel': {
      const o = db.orders.find((x) => x.id === cmd.id);
      if (!o) return fail('NOT_FOUND', 'Order not found.');
      if (o.status === 'cancelled') return fail('INVALID_TRANSITION', `${o.ref} is already cancelled.`);
      if (o.status === 'fulfilled') return fail('INVALID_TRANSITION', `${o.ref} is fulfilled and can't be cancelled. Refunds and returns are out of scope.`);
      const denied = need(o.status === 'draft' ? 'order.cancelDraft' : 'order.cancelConfirmed');
      if (denied) return denied;
      if (!cmd.reason?.trim()) return fail('VALIDATION', 'Enter a reason for cancelling.', { field: 'reason' });
      const wasConfirmed = o.status === 'confirmed';
      const updated: Order = {
        ...o,
        status: 'cancelled',
        timeline: [...o.timeline, { type: 'cancelled', at: now, userId: user.id, note: cmd.reason.trim() }],
      };
      return {
        ok: true,
        db: { ...db, orders: db.orders.map((x) => (x.id === o.id ? updated : x)) },
        value: o.id,
        message: wasConfirmed ? `${o.ref} cancelled. Reserved stock released.` : `${o.ref} cancelled. No stock was affected.`,
      };
    }
    case 'order.correctFulfilment': {
      const denied = need('order.correct');
      if (denied) return denied;
      const o = db.orders.find((x) => x.id === cmd.id);
      if (!o) return fail('NOT_FOUND', 'Order not found.');
      if (o.status !== 'fulfilled') return fail('INVALID_TRANSITION', `${o.ref} is ${o.status}. Only fulfilled orders can be corrected.`);
      const reason = cmd.reason.trim();
      if (!reason) return fail('VALIDATION', 'Explain why this fulfilment is being corrected.', { field: 'reason' });
      if (cmd.goodsLeft) {
        // Goods physically left: never restore stock automatically. The owner records the real outcome separately.
        const updated: Order = { ...o, timeline: [...o.timeline, { type: 'corrected', at: now, userId: user.id, note: `Goods had left the shop. Stock not restored. ${reason}` }] };
        return {
          ok: true,
          db: { ...db, orders: db.orders.map((x) => (x.id === o.id ? updated : x)) },
          value: o.id,
          message: `Correction noted on ${o.ref}. Stock was not restored; record what physically happened with a stock adjustment.`,
        };
      }
      // Goods are still in the shop: reverse each un-reversed fulfilment movement and return the order to Confirmed.
      const reversed = new Set(db.movements.filter((m) => m.reversalOf).map((m) => m.reversalOf));
      const originals = db.movements.filter((m) => m.orderId === o.id && m.type === 'fulfilment' && !reversed.has(m.id));
      let next: DB = {
        ...db,
        orders: db.orders.map((x) =>
          x.id === o.id
            ? { ...x, status: 'confirmed' as const, timeline: [...x.timeline, { type: 'corrected' as const, at: now, userId: user.id, note: `Fulfilment reversed; goods still in the shop. ${reason}` }] }
            : x,
        ),
      };
      for (const m of originals) {
        next = appendMovement(next, { productId: m.productId, type: 'reversal', qty: -m.qty, orderId: o.id, reference: o.ref, reversalOf: m.id, reason: `Correction: ${reason}`, userId: user.id, at: now });
      }
      return { ok: true, db: next, value: o.id, message: `${o.ref} fulfilment reversed. Stock restored and the order is confirmed again.` };
    }

    // ---------------- Team ----------------
    case 'team.invite': {
      const denied = need('team.manage');
      if (denied) return denied;
      if (!cmd.name.trim()) return fail('VALIDATION', 'Enter their name.', { field: 'name' });
      const contact = cmd.contact.trim();
      if (!isContact(contact)) return fail('VALIDATION', 'Enter a valid email address or Nigerian phone number.', { field: 'contact' });
      if (db.users.some((u) => u.contact.toLowerCase() === contact.toLowerCase()))
        return fail('VALIDATION', 'Someone with this email or phone is already on the team.', { field: 'contact' });
      const [id, d1] = nextId(db, 'u');
      return {
        ok: true,
        db: { ...d1, users: [...d1.users, { id, name: cmd.name.trim(), contact, role: cmd.role, status: 'invited', addedAt: now }] },
        value: id,
        message: `Invitation sent to ${cmd.name.trim()}.`,
      };
    }
    case 'team.setRole': {
      const denied = need('team.manage');
      if (denied) return denied;
      const target = db.users.find((u) => u.id === cmd.userId);
      if (!target) return fail('NOT_FOUND', 'Team member not found.');
      if (target.role === 'owner' && cmd.role !== 'owner' && db.users.filter((u) => u.role === 'owner' && u.status === 'active').length <= 1)
        return fail('VALIDATION', 'A business needs at least one active owner.');
      return { ok: true, db: { ...db, users: db.users.map((u) => (u.id === target.id ? { ...u, role: cmd.role } : u)) }, value: target.id, message: `${target.name} is now ${cmd.role === 'owner' ? 'an owner' : 'staff'}.` };
    }
    case 'team.setStatus': {
      const denied = need('team.manage');
      if (denied) return denied;
      const target = db.users.find((u) => u.id === cmd.userId);
      if (!target) return fail('NOT_FOUND', 'Team member not found.');
      if (target.id === user.id) return fail('VALIDATION', "You can't deactivate your own access.");
      if (target.role === 'owner' && cmd.status === 'inactive' && db.users.filter((u) => u.role === 'owner' && u.status === 'active').length <= 1)
        return fail('VALIDATION', 'A business needs at least one active owner.');
      return {
        ok: true,
        db: { ...db, users: db.users.map((u) => (u.id === target.id ? { ...u, status: cmd.status } : u)) },
        value: target.id,
        message: cmd.status === 'active' ? `${target.name}'s access is active.` : `${target.name}'s access is deactivated.`,
      };
    }
    case 'team.setStaffPermission': {
      const denied = need('team.manage');
      if (denied) return denied;
      const set = new Set(db.staffPermissions);
      if (cmd.granted) set.add(cmd.permission);
      else set.delete(cmd.permission);
      return { ok: true, db: { ...db, staffPermissions: [...set] }, value: undefined, message: `Staff permissions updated.` };
    }

    // ---------------- Settings ----------------
    case 'settings.business': {
      const denied = need('settings.business');
      if (denied) return denied;
      if (cmd.business.name !== undefined && !cmd.business.name.trim()) return fail('VALIDATION', 'Enter a business name.', { field: 'name' });
      return { ok: true, db: { ...db, business: { ...db.business, ...cmd.business, currency: 'NGN' } }, value: undefined, message: 'Business details saved.' };
    }
    case 'settings.update': {
      const denied = need('settings.business');
      if (denied) return denied;
      const t = cmd.settings.defaultThreshold;
      if (t !== undefined && (!Number.isInteger(t) || t < 0)) return fail('VALIDATION', 'Enter a threshold of 0 or more.', { field: 'defaultThreshold' });
      return { ok: true, db: { ...db, settings: { ...db.settings, ...cmd.settings, notifications: { ...db.settings.notifications, ...cmd.settings.notifications } } }, value: undefined, message: 'Settings saved.' };
    }
    case 'user.updateProfile': {
      if (!cmd.name.trim()) return fail('VALIDATION', 'Enter your name.', { field: 'name' });
      if (!isContact(cmd.contact.trim())) return fail('VALIDATION', 'Enter a valid email or phone number.', { field: 'contact' });
      return { ok: true, db: { ...db, users: db.users.map((u) => (u.id === user.id ? { ...u, name: cmd.name.trim(), contact: cmd.contact.trim() } : u)) }, value: undefined, message: 'Profile saved.' };
    }
  }
}

export function isContact(v: string): boolean {
  return isEmail(v) || isNgPhone(v);
}
export function isEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}
export function isNgPhone(v: string): boolean {
  return /^(\+?234|0)[789][01]\d{8}$/.test(v.replace(/[\s-]/g, ''));
}

function adjustedMessage(name: string, delta: number, onHand: number, reserved: number): string {
  const base = `${name} adjusted by ${delta > 0 ? '+' : ''}${delta}. On hand is now ${onHand}.`;
  return onHand < reserved
    ? `${base} Inventory exception: ${reserved} units are reserved, so new reservations are blocked until you resolve the affected orders.`
    : base;
}

function addAudit(db: DB, e: Omit<AuditEvent, 'id'>): DB {
  const audit = db.audit ?? [];
  return { ...db, audit: [...audit, { ...e, id: `a${audit.length + 1}` }] };
}

/** Human-readable target for the audit log. */
function auditTarget(db: DB, cmd: Command, value: unknown): string | undefined {
  const id =
    'productId' in cmd ? cmd.productId : 'userId' in cmd ? cmd.userId : 'id' in cmd ? cmd.id : typeof value === 'string' ? value : undefined;
  if (!id) return undefined;
  return db.products.find((p) => p.id === id)?.name ?? db.orders.find((o) => o.id === id)?.ref ?? db.users.find((u) => u.id === id)?.name;
}

const exceptionIds = (db: DB) => new Set(db.products.filter((p) => stockOf(db, p.id).available < 0).map((p) => p.id));

/**
 * Runs a command. With an idempotency key (scoped to the acting user):
 * - same key + same payload → returns the original result, no new writes;
 * - same key + different payload → rejected with IDEMPOTENCY_CONFLICT (PRD FR-18).
 * Successful commands and denied attempts are written to the audit log (PRD FR-17).
 */
export function execute<T = unknown>(db: DB, cmd: Command, ctx: Ctx): Result<T> {
  const now = ctx.now ?? new Date().toISOString();
  const scopedKey = ctx.key ? `${ctx.userId}:${ctx.key}` : undefined;
  const fingerprint = JSON.stringify(cmd);
  const prior = scopedKey ? db.processed[scopedKey] : undefined;
  if (prior) {
    if (prior.fingerprint && prior.fingerprint !== fingerprint) {
      const error: DomainError = {
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'This submission was already used for a different request, so nothing was changed. Reopen the form and try again.',
      };
      return { ok: false, error, db: addAudit(db, { at: now, userId: ctx.userId, action: cmd.type, outcome: 'rejected', summary: error.message }) };
    }
    return { ok: true, db, value: prior.value as T, duplicate: true, message: `Already processed: ${prior.summary} No changes were repeated.` };
  }
  const r = run(db, cmd, ctx, now);
  if (!r.ok) {
    if (r.error.code !== 'FORBIDDEN' || !db.users.some((u) => u.id === ctx.userId)) return r as Result<T>;
    return {
      ...r,
      db: addAudit(db, { at: now, userId: ctx.userId, action: cmd.type, target: auditTarget(db, cmd, undefined), outcome: 'denied', summary: r.error.message }),
    };
  }
  let next = addAudit(r.db, { at: now, userId: ctx.userId, action: cmd.type, target: auditTarget(r.db, cmd, r.value), outcome: 'success', summary: r.message });
  const before = exceptionIds(db);
  for (const pid of exceptionIds(r.db)) {
    if (before.has(pid)) continue;
    const s = stockOf(r.db, pid);
    const name = r.db.products.find((p) => p.id === pid)?.name ?? pid;
    next = addAudit(next, { at: now, userId: ctx.userId, action: 'inventory.exception', target: name, outcome: 'success', summary: `Inventory exception created: ${s.reserved} reserved, ${s.onHand} on hand.` });
  }
  if (scopedKey) next = { ...next, processed: { ...next.processed, [scopedKey]: { at: now, summary: r.message, fingerprint, value: r.value } } };
  return { ...r, db: next, value: r.value as T };
}

export function newKey(): string {
  return `k_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
