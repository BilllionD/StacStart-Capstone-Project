/**
 * PRD §6.6: when a list price changed between drafting and confirming, show each affected line
 * (old price, new price) and the revised total, and require explicit acknowledgement.
 */
import { money, qty } from '@/domain/format';
import type { DomainError } from '@/domain/types';
import { ConfirmDialog } from '@/ui/overlays';

export function PriceChangeDialog({
  error,
  orderRef,
  onClose,
  onAccept,
  loading,
}: {
  error: DomainError | null;
  orderRef: string;
  onClose: () => void;
  onAccept: () => void;
  loading?: boolean;
}) {
  const changes = error?.priceChanges ?? [];
  return (
    <ConfirmDialog
      open={!!error && error.code === 'PRICE_CHANGED'}
      onClose={onClose}
      onConfirm={onAccept}
      loading={loading}
      title={`Prices changed since ${orderRef} was drafted`}
      confirmLabel="Accept new prices and confirm"
    >
      <p className="mb-3">Nothing has been reserved yet. Check the new prices with the customer before you confirm.</p>
      <div className="overflow-hidden rounded-ctl border border-line">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line bg-canvas text-left text-xs text-muted">
              <th className="px-3 py-2 font-medium">Product</th>
              <th className="px-3 py-2 text-right font-medium">Was</th>
              <th className="px-3 py-2 text-right font-medium">Now</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {changes.map((c) => (
              <tr key={c.productId}>
                <td className="px-3 py-2 text-ink">
                  {c.productName}
                  <span className="block text-xs text-muted">× {qty(c.qty)}</span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-muted line-through">{money(c.oldPrice)}</td>
                <td className="px-3 py-2 text-right font-medium tabular-nums text-ink">{money(c.newPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error?.previousTotal !== undefined && error.revisedTotal !== undefined && (
        <dl className="mt-3 space-y-1">
          <div className="flex justify-between">
            <dt>Previous total</dt>
            <dd className="tabular-nums">{money(error.previousTotal)}</dd>
          </div>
          <div className="flex justify-between font-semibold text-ink">
            <dt>Revised total</dt>
            <dd className="tabular-nums">{money(error.revisedTotal)}</dd>
          </div>
        </dl>
      )}
    </ConfirmDialog>
  );
}
