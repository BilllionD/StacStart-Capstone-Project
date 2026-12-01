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

export type MovementType = 'opening' | 'receipt' | 'adjustment' | 'fulfilment';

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
  userId: string;
  at: string;
}

export type OrderStatus = 'draft' | 'confirmed' | 'fulfilled' | 'cancelled';

/** A line snapshots name/SKU/price at the time it is agreed so history never changes. */
export interface OrderLine {
  productId: string;
  productName: string;
  sku: string;
  qty: number;
  unitPrice: number;
}

export type OrderEventType = 'created' | 'edited' | 'confirmed' | 'fulfilled' | 'cancelled';

export interface OrderEvent {
  type: OrderEventType;
  at: string;
  userId: string;
  note?: string;
}

export interface Order {
  id: string;
  ref: string;
  customer: string;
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
}

/** One business workspace. Everything shown in the app is derived from this. */
export interface DB {
  schema: 1;
  business: Business;
  users: User[];
  products: Product[];
  movements: Movement[];
  orders: Order[];
  staffPermissions: Permission[];
  settings: Settings;
  /** Idempotency ledger: command key → result summary. */
  processed: Record<string, ProcessedCommand>;
  seq: { order: number; id: number };
  onboarded: boolean;
  isDemo: boolean;
}

export interface StockLevel {
  onHand: number;
  reserved: number;
  available: number;
}

export type StockStatus = 'ok' | 'low' | 'out';

export type ErrorCode =
  | 'FORBIDDEN'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_TRANSITION'
  | 'RESERVATION_CONFLICT'
  | 'ARCHIVED';

export interface DomainError {
  code: ErrorCode;
  message: string;
  field?: string;
  details?: string[];
}

export type Result<T = undefined> =
  | { ok: true; db: DB; value: T; message: string; duplicate?: boolean }
  | { ok: false; error: DomainError };
