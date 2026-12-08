import type { DB, Permission, User } from './types';

export interface PermissionInfo {
  key: Permission;
  label: string;
  group: 'Products' | 'Inventory' | 'Orders' | 'Administration';
  /** Owner-only permissions can never be granted to staff. */
  ownerOnly?: boolean;
}

export const PERMISSIONS: PermissionInfo[] = [
  { key: 'product.create', label: 'Create products', group: 'Products' },
  { key: 'product.edit', label: 'Edit products and prices', group: 'Products' },
  { key: 'product.archive', label: 'Archive products', group: 'Products', ownerOnly: true },
  { key: 'stock.receive', label: 'Receive stock', group: 'Inventory' },
  { key: 'stock.adjust', label: 'Adjust stock', group: 'Inventory' },
  { key: 'order.create', label: 'Create and edit draft orders', group: 'Orders' },
  { key: 'order.editPrice', label: 'Change agreed unit prices', group: 'Orders' },
  { key: 'order.confirm', label: 'Confirm orders (reserve stock)', group: 'Orders' },
  { key: 'order.fulfil', label: 'Fulfil orders', group: 'Orders' },
  { key: 'order.cancelDraft', label: 'Cancel draft orders', group: 'Orders' },
  { key: 'order.cancelConfirmed', label: 'Cancel confirmed orders', group: 'Orders' },
  { key: 'order.correct', label: 'Correct mistaken fulfilments', group: 'Orders', ownerOnly: true },
  { key: 'reports.view', label: 'View reports', group: 'Administration' },
  { key: 'activity.viewAll', label: 'View all team activity', group: 'Administration' },
  { key: 'team.manage', label: 'Manage team', group: 'Administration', ownerOnly: true },
  { key: 'settings.business', label: 'Edit business settings', group: 'Administration', ownerOnly: true },
];

export const DEFAULT_STAFF_PERMISSIONS: Permission[] = [
  'stock.receive',
  'order.create',
  'order.confirm',
  'order.fulfil',
  'order.cancelDraft',
];

export function can(db: DB, user: User | undefined, perm: Permission): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.role === 'owner') return true;
  const info = PERMISSIONS.find((p) => p.key === perm);
  if (info?.ownerOnly) return false;
  return db.staffPermissions.includes(perm);
}

export function permissionLabel(perm: Permission): string {
  return PERMISSIONS.find((p) => p.key === perm)?.label.toLowerCase() ?? perm;
}
