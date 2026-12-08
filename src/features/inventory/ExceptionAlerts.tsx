/**
 * PRD §6.3 / FR-20: inventory exceptions are shown separately from low stock, naming the product,
 * recorded on-hand, reserved quantity and the affected confirmed orders. Nothing is auto-cancelled.
 */
import { Link } from 'react-router-dom';
import { inventoryExceptions, customerLabel, orderUnits } from '@/domain/selectors';
import { qty } from '@/domain/format';
import { useApp } from '@/state/store';
import { Alert } from '@/ui/primitives';

export function ExceptionAlerts({ productId, className }: { productId?: string; className?: string }) {
  const { db } = useApp();
  const list = inventoryExceptions(db).filter((e) => !productId || e.product.id === productId);
  if (!list.length) return null;
  return (
    <div className={className}>
      {list.map((e) => (
        <Alert
          key={e.product.id}
          tone="danger"
          title={`Inventory exception: ${e.product.name}`}
          className="mb-3 last:mb-0"
        >
          <p>
            The last count recorded {qty(e.onHand)} on hand, but {qty(e.reserved)} are reserved for confirmed orders ({qty(e.reserved - e.onHand)} short). New
            orders for this product are blocked. Contact the affected customers, then cancel or replace an order, or receive more stock.
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
            {e.orders.map((o) => (
              <li key={o.id}>
                <Link to={`/orders/${o.id}`} className="font-medium text-danger-text underline underline-offset-2 hover:no-underline">
                  {o.ref}
                </Link>{' '}
                <span className="text-ink/70">
                  · {customerLabel(o)} · {qty(orderUnits({ lines: o.lines.filter((l) => l.productId === e.product.id) }))} units
                </span>
              </li>
            ))}
          </ul>
        </Alert>
      ))}
    </div>
  );
}
