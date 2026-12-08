/**
 * General audit trail (PRD FR-17), kept separate from the stock movement ledger.
 * Records actor, action, target and outcome, including denied attempts. Owner-only.
 */
import { useMemo, useState } from 'react';
import { userName } from '@/domain/selectors';
import { dateTime } from '@/domain/format';
import type { AuditOutcome } from '@/domain/types';
import { useApp } from '@/state/store';
import { Badge, Card, CardHeader, EmptyState, Pagination, Select, usePaged } from '@/ui/primitives';

const ACTION_LABEL: Record<string, string> = {
  'product.create': 'Created product',
  'product.update': 'Edited product',
  'product.archive': 'Archived product',
  'product.restore': 'Restored product',
  'stock.receive': 'Received stock',
  'stock.adjust': 'Adjusted stock',
  'stock.count': 'Recorded physical count',
  'inventory.exception': 'Inventory exception raised',
  'order.create': 'Created order',
  'order.update': 'Edited draft',
  'order.confirm': 'Confirmed order',
  'order.fulfil': 'Fulfilled order',
  'order.cancel': 'Cancelled order',
  'order.correctFulfilment': 'Corrected fulfilment',
  'team.invite': 'Invited team member',
  'team.setRole': 'Changed role',
  'team.setStatus': 'Changed access',
  'team.setStaffPermission': 'Changed staff permissions',
  'settings.business': 'Edited business details',
  'settings.update': 'Edited settings',
  'user.updateProfile': 'Edited profile',
};

const OUTCOME: Record<AuditOutcome, { label: string; tone: 'success' | 'danger' | 'warning' }> = {
  success: { label: 'Done', tone: 'success' },
  denied: { label: 'Denied', tone: 'danger' },
  rejected: { label: 'Rejected', tone: 'warning' },
};

export function AuditLog() {
  const { db } = useApp();
  const [outcome, setOutcome] = useState<AuditOutcome | 'all'>('all');
  const [page, setPage] = useState(1);
  const rows = useMemo(() => [...(db.audit ?? [])].reverse().filter((a) => outcome === 'all' || a.outcome === outcome), [db, outcome]);
  const paged = usePaged(rows, page, 15);

  return (
    <Card>
      <CardHeader
        title="Audit log"
        description="Who did what, and when, including denied attempts. Stock quantities are tracked separately in Inventory › Movement history."
        action={
          <Select aria-label="Filter by outcome" value={outcome} onChange={(e) => { setOutcome(e.target.value as typeof outcome); setPage(1); }} className="w-40 shrink-0">
            <option value="all">All outcomes</option>
            <option value="success">Done</option>
            <option value="denied">Denied</option>
            <option value="rejected">Rejected</option>
          </Select>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="No audit events" description="Actions taken in this business will appear here." />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2.5 pl-5 pr-3 font-medium">When</th>
                  <th className="px-3 font-medium">Who</th>
                  <th className="px-3 font-medium">Action</th>
                  <th className="px-3 font-medium">Target</th>
                  <th className="px-3 font-medium">Outcome</th>
                  <th className="px-3 pr-5 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {paged.rows.map((a) => (
                  <tr key={a.id} className="align-top">
                    <td className="whitespace-nowrap py-3 pl-5 pr-3 tabular-nums text-muted">{dateTime(a.at)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink">{userName(db, a.userId)}</td>
                    <td className="px-3 py-3 text-ink">{ACTION_LABEL[a.action] ?? a.action}</td>
                    <td className="px-3 py-3 text-ink">{a.target ?? '—'}</td>
                    <td className="px-3 py-3">
                      <Badge tone={OUTCOME[a.outcome].tone}>{OUTCOME[a.outcome].label}</Badge>
                    </td>
                    <td className="px-3 py-3 pr-5 text-[13px] text-muted">{a.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={paged.page} pageCount={paged.pageCount} total={rows.length} pageSize={15} onChange={setPage} />
        </>
      )}
    </Card>
  );
}
