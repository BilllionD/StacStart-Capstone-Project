/** Core data model. Quantities are whole units; money is whole Naira. */

export type Role = 'owner' | 'staff';
export type UserStatus = 'active' | 'inactive' | 'invited';

export interface User {
  id: string;
  name: string;
  contact: string; // email or phone
  role: Role;
  status: UserStatus;
  addedAt: string; // ISO
}

export interface Business {
  name: string;
  category: string;
  location: string;
  currency: 'NGN';
  phone?: string;
  address?: string;
  /** IANA time zone used for date filters and displayed times. Fixed to WAT for the MVP. */
  timeZone?: string;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  category: string;
  description?: string;
  price: number;
  threshold: number;
  archived: boolean;
  archivedAt?: string;
  createdAt: string;
  createdBy: string;
}

export type MovementType = 'opening' | 'receipt' | 'adjustment' | 'fulfilment' | 'reversal';

export interface Movement {
  id: string;
  productId: string;
  type: MovementType;
  qty: number; // signed change in on-hand quantity
  prevBalance: number;
  newBalance: number;
  reason?: string;
  reference?: string;
  orderId?: string;
  /** For reversals: the id of the movement this one compensates. */
  reversalOf?: string;
  userId: string;
  at: string;
}

export type OrderStatus = 'draft' | 'confirmed' | 'fulfilled' | 'cancelled';

/**
 * A line snapshots name/SKU/price. `listPrice` is the product price that was displayed when the
 * line was drafted; at confirmation it is compared with the current price (PRD §6.6).
 * Once the order is confirmed, `unitPrice` is the stored snapshot and never changes.
 */
export interface OrderLine {
  productId: string;
  productName: string;
  sku: string;
  qty: number;
  unitPrice: number;
  listPrice: number;
}

export type OrderEventType = 'created' | 'edited' | 'confirmed' | 'fulfilled' | 'cancelled' | 'corrected';

export interface OrderEvent {
  type: OrderEventType;
  at: string;
  userId: string;
  note?: string;
}

export interface Order {
  id: string;
  ref: string;
  /** Optional customer reference (PRD D-005). Phone numbers are not collected. */
  customer: string;
  /** Legacy field from schema 1; no longer collected or shown. */
  phone?: string;
  lines: OrderLine[];
  status: OrderStatus;
  createdBy: string;
  createdAt: string;
  timeline: OrderEvent[];
}

export type Permission =
  | 'product.create'
  | 'product.edit'
  | 'product.archive'
  | 'stock.receive'
  | 'stock.adjust'
  | 'order.create'
  | 'order.editPrice'
  | 'order.confirm'
  | 'order.fulfil'
  | 'order.cancelDraft'
  | 'order.cancelConfirmed'
  | 'order.correct'
  | 'reports.view'
  | 'team.manage'
  | 'activity.viewAll'
  | 'settings.business';

export interface NotificationPrefs {
  lowStock: boolean;
  outOfStock: boolean;
  orderConfirmed: boolean;
  dailySummary: boolean;
}

export interface Settings {
  defaultThreshold: number;
  notifications: NotificationPrefs;
}

export interface ProcessedCommand {
  at: string;
  summary: string;
  /** Fingerprint of the command payload, so a reused key with a different payload is rejected. */
  fingerprint?: string;
  value?: unknown;
}

export type AuditOutcome = 'success' | 'denied' | 'rejected';

/** General audit trail, separate from the stock ledger (PRD FR-17). */
export interface AuditEvent {
  id: string;
  at: string;
  userId: string;
  action: string;
  target?: string;
  outcome: AuditOutcome;
  summary: string;
}

/** One business workspace. Everything shown in the app is derived from this. */
export interface DB {
  schema: 2;
  business: Business;
  users: User[];
  products: Product[];
  movements: Movement[];
  orders: Order[];
  staffPermissions: Permission[];
  settings: Settings;
  /** Idempotency ledger: command key → result summary. */
  processed: Record<string, ProcessedCommand>;
  audit: AuditEvent[];
  seq: { order: number; id: number };
  onboarded: boolean;
  isDemo: boolean;
}

export interface StockLevel {
  onHand: number;
  reserved: number;
  available: number;
}

/** `exception`: reservations exceed recorded on-hand after a physical count (PRD §6.3). */
export type StockStatus = 'ok' | 'low' | 'out' | 'exception';

export type ErrorCode =
  | 'FORBIDDEN'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_TRANSITION'
  | 'RESERVATION_CONFLICT'
  | 'ARCHIVED'
  | 'PRICE_CHANGED'
  | 'IDEMPOTENCY_CONFLICT';

export interface DomainError {
  code: ErrorCode;
  message: string;
  field?: string;
  details?: string[];
  /** PRICE_CHANGED: lines whose displayed price differs from the current product price. */
  priceChanges?: PriceChange[];
  previousTotal?: number;
  revisedTotal?: number;
}

export interface PriceChange {
  productId: string;
  productName: string;
  qty: number;
  oldPrice: number;
  newPrice: number;
}

export type Result<T = undefined> =
  | { ok: true; db: DB; value: T; message: string; duplicate?: boolean }
  | { ok: false; error: DomainError; /** Set when the failure itself was recorded (e.g. a denied action in the audit log). */ db?: DB };
