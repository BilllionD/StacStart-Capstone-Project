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
  DB,
  DomainError,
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
  customer: string;
  phone?: string;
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
  | { type: 'order.create'; input: OrderInput; confirm?: boolean }
  | { type: 'order.update'; id: string; input: OrderInput }
  | { type: 'order.confirm'; id: string }
  | { type: 'order.fulfil'; id: string }
  | { type: 'order.cancel'; id: string; reason?: string }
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
    const unitPrice = l.unitPrice ?? p.price;
    if (!Number.isInteger(unitPrice) || unitPrice <= 0)
      return { code: 'VALIDATION', field: 'lines', message: `Agreed price for ${p.name} must be above ₦0.` };
    const agreedBefore = previouslyAgreed.find((x) => x.productId === p.id)?.unitPrice;
    if (unitPrice !== p.price && unitPrice !== agreedBefore && !allowPriceEdit)
      return { code: 'FORBIDDEN', message: `You don't have permission to change agreed unit prices. Ask the business owner for access.` };
    out.push({ productId: p.id, productName: p.name, sku: p.sku, qty: l.qty, unitPrice });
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
    const { available } = stockOf(db, l.productId);
    if (l.qty > available) shortfalls.push(`${p.name}: needs ${l.qty}, only ${Math.max(available, 0)} available`);
  }
  if (shortfalls.length)
    return {
      code: 'INSUFFICIENT_STOCK',
      message: `Not enough stock to confirm ${order.ref}. Nothing was reserved.`,
      details: shortfalls,
    };
  return null;
}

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
      const opening = cmd.input.openingStock ?? 0;
      if (opening > 0) {
        next = appendMovement(next, { productId: id, type: 'opening', qty: opening, reason: 'Opening balance', userId: user.id, at: now });
      }
      return { ok: true, db: next, value: id, message: `${product.name} added${opening ? ` with ${opening} units` : ''}.` };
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
      if (result < s.reserved)
        return fail(
          'RESERVATION_CONFLICT',
          `This would leave ${result} on hand, but ${s.reserved} units are reserved for confirmed orders. You can remove at most ${s.onHand - s.reserved}.`,
          { field: 'qty' },
        );
      const next = appendMovement(db, {
        productId: p.id,
        type: 'adjustment',
        qty: delta,
        reason: `${cmd.reasonType}: ${cmd.reason.trim()}`,
        userId: user.id,
        at: now,
      });
      return { ok: true, db: next, value: p.id, message: `${p.name} adjusted by ${delta > 0 ? '+' : ''}${delta}. On hand is now ${result}.` };
    }

    // ---------------- Orders ----------------
    case 'order.create': {
      const denied = need('order.create');
      if (denied) return denied;
      if (!cmd.input.customer.trim()) return fail('VALIDATION', 'Enter a customer name or reference.', { field: 'customer' });
      const lines = buildLines(db, cmd.input.lines, can(db, user, 'order.editPrice'));
      if (!Array.isArray(lines)) return { ok: false, error: lines };
      const [id, d1] = nextId(db, 'o');
      const n = d1.seq.order + 1;
      const order: Order = {
        id,
        ref: `ORD-${n}`,
        customer: cmd.input.customer.trim(),
        phone: cmd.input.phone?.trim() || undefined,
        lines,
        status: 'draft',
        createdBy: user.id,
        createdAt: now,
        timeline: [{ type: 'created', at: now, userId: user.id }],
      };
      const next: DB = { ...d1, seq: { ...d1.seq, order: n }, orders: [...d1.orders, order] };
      if (cmd.confirm) {
        const confirmed = run(next, { type: 'order.confirm', id }, ctx, now);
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
      if (!cmd.input.customer.trim()) return fail('VALIDATION', 'Enter a customer name or reference.', { field: 'customer' });
      // Keep existing agreed prices for lines whose price wasn't changed.
      const lines = buildLines(db, cmd.input.lines, can(db, user, 'order.editPrice'), o.lines);
      if (!Array.isArray(lines)) return { ok: false, error: lines };
      const updated: Order = {
        ...o,
        customer: cmd.input.customer.trim(),
        phone: cmd.input.phone?.trim() || undefined,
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
      const updated: Order = { ...o, status: 'confirmed', timeline: [...o.timeline, { type: 'confirmed', at: now, userId: user.id }] };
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
      const wasConfirmed = o.status === 'confirmed';
      const updated: Order = {
        ...o,
        status: 'cancelled',
        timeline: [...o.timeline, { type: 'cancelled', at: now, userId: user.id, note: cmd.reason?.trim() || undefined }],
      };
      return {
        ok: true,
        db: { ...db, orders: db.orders.map((x) => (x.id === o.id ? updated : x)) },
        value: o.id,
        message: wasConfirmed ? `${o.ref} cancelled. Reserved stock released.` : `${o.ref} cancelled. No stock was affected.`,
      };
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

export function execute<T = unknown>(db: DB, cmd: Command, ctx: Ctx): Result<T> {
  const now = ctx.now ?? new Date().toISOString();
  if (ctx.key && db.processed[ctx.key]) {
    return { ok: true, db, value: undefined as T, duplicate: true, message: `Already processed: ${db.processed[ctx.key].summary} No changes were repeated.` };
  }
  const r = run(db, cmd, ctx, now);
  if (!r.ok) return r as Result<T>;
  const next = ctx.key ? { ...r.db, processed: { ...r.db.processed, [ctx.key]: { at: now, summary: r.message } } } : r.db;
  return { ...r, db: next, value: r.value as T };
}

export function newKey(): string {
  return `k_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
