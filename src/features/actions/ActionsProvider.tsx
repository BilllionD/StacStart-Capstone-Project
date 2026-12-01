import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { can, permissionLabel } from '@/domain/permissions';
import type { Permission } from '@/domain/types';
import { useApp } from '@/state/store';
import { ProductFormDrawer } from './ProductFormDrawer';
import { AdjustStockModal, ReceiveStockModal } from './StockDialogs';

interface Actions {
  /** True if the current user holds the permission. */
  allowed: (p: Permission) => boolean;
  /** Runs `fn` if permitted, otherwise shows the permission error. */
  guard: (p: Permission, fn: () => void) => void;
  addProduct: () => void;
  editProduct: (id: string) => void;
  receiveStock: (productId?: string) => void;
  adjustStock: (productId?: string) => void;
  createOrder: (productId?: string) => void;
}

const Ctx = createContext<Actions | null>(null);

type Open =
  | { kind: 'product'; id?: string }
  | { kind: 'receive'; productId?: string }
  | { kind: 'adjust'; productId?: string }
  | null;

export function ActionsProvider({ children }: { children: ReactNode }) {
  const { db, user, toast } = useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open>(null);

  const allowed = useCallback((p: Permission) => can(db, user, p), [db, user]);
  const guard = useCallback(
    (p: Permission, fn: () => void) => {
      if (can(db, user, p)) fn();
      else toast({ kind: 'error', title: `You don't have permission to ${permissionLabel(p)}.`, description: 'Ask the business owner to change your access in Team › Roles & permissions.' });
    },
    [db, user, toast],
  );

  const value = useMemo<Actions>(
    () => ({
      allowed,
      guard,
      addProduct: () => guard('product.create', () => setOpen({ kind: 'product' })),
      editProduct: (id) => guard('product.edit', () => setOpen({ kind: 'product', id })),
      receiveStock: (productId) => guard('stock.receive', () => setOpen({ kind: 'receive', productId })),
      adjustStock: (productId) => guard('stock.adjust', () => setOpen({ kind: 'adjust', productId })),
      createOrder: (productId) => guard('order.create', () => navigate(productId ? `/orders/new?product=${productId}` : '/orders/new')),
    }),
    [allowed, guard, navigate],
  );

  const close = () => setOpen(null);
  return (
    <Ctx.Provider value={value}>
      {children}
      <ProductFormDrawer open={open?.kind === 'product'} productId={open?.kind === 'product' ? open.id : undefined} onClose={close} onSaved={(id) => open?.kind === 'product' && !open.id && navigate(`/products/${id}`)} />
      <ReceiveStockModal open={open?.kind === 'receive'} initialProductId={open?.kind === 'receive' ? open.productId : undefined} onClose={close} />
      <AdjustStockModal open={open?.kind === 'adjust'} initialProductId={open?.kind === 'adjust' ? open.productId : undefined} onClose={close} />
    </Ctx.Provider>
  );
}

export function useActions(): Actions {
  const v = useContext(Ctx);
  if (!v) throw new Error('useActions must be used inside ActionsProvider');
  return v;
}
