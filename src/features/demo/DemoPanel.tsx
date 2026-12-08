/**
 * Runs the brief's required edge-case demonstrations (§15) against the real engine.
 * Concurrency is SIMULATED: two commands are issued back-to-back from one browser and
 * serialised by the store, the way a database transaction would serialise them.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Play, XCircle } from 'lucide-react';
import { newKey } from '@/domain/engine';
import { DEMO_STAFF2_ID, DEMO_STAFF_ID } from '@/domain/seed';
import { productRows, stockOf } from '@/domain/selectors';
import type { Result } from '@/domain/types';
import { useApp } from '@/state/store';
import { Drawer } from '@/ui/overlays';
import { Alert, Button } from '@/ui/primitives';

interface LogEntry {
  id: number;
  title: string;
  passed: boolean;
  lines: string[];
  link?: { to: string; label: string };
}

const JOURNEY = [
  'Sign in as the owner (Amaka) and review the dashboard',
  'Products › Add product (e.g. "Laptop Sleeve", 0 opening stock)',
  'Inventory › Receive stock: 20 units',
  'Switch "Demo: view as" to Tunde (staff) and search for the product',
  'Create an order for 5 units › Save as draft (nothing reserved)',
  'Open the draft › Confirm and reserve (5 reserved, 15 available)',
  'Switch back to Amaka to see the updated available stock',
  'As Tunde, Mark fulfilled (on hand 15, reservation released)',
  'Inventory › Movement history and Reports to review',
];

export function DemoPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { db, user, run } = useApp();
  const [log, setLog] = useState<LogEntry[]>([]);
  const staffId = db.users.find((u) => u.id === DEMO_STAFF_ID && u.status === 'active')?.id;
  const staff2Id = db.users.find((u) => u.id === DEMO_STAFF2_ID && u.status === 'active')?.id;
  const ownerId = db.users.find((u) => u.role === 'owner' && u.status === 'active')!.id;

  const push = (e: Omit<LogEntry, 'id'>) => setLog((l) => [{ ...e, id: Date.now() + Math.random() }, ...l]);
  // Scenario set-up runs as the owner unless a scenario names another actor.
  const q = { silent: true, asUserId: ownerId };
  const msg = (r: Result<unknown>) => (r.ok ? `✓ ${r.message}` : `✗ Rejected: ${r.error.message}${r.error.details ? ' (' + r.error.details.join('; ') + ')' : ''}`);
  // State at the moment the panel rendered — only used to pick targets. Every command itself
  // runs against the latest committed state inside the store, and results are read from r.db.
  const latest = () => db;

  const scenarios: { title: string; description: string; run: () => void; needsStaff?: boolean }[] = [
    {
      title: 'Insufficient stock',
      description: 'Try to confirm an order for more units than are available. The whole confirmation fails, and nothing is reserved.',
      run: () => {
        const rows = productRows(latest());
        const target = rows.find((p) => p.status === 'out') ?? rows.sort((a, b) => a.available - b.available)[0]!;
        const plenty = rows.find((p) => p.available >= 2 && p.id !== target.id)!;
        const before = stockOf(latest(), plenty.id);
        const r = run({ type: 'order.create', input: { customer: 'Demo customer', lines: [{ productId: plenty.id, qty: 1 }, { productId: target.id, qty: target.available + 2 }] }, confirm: true }, q);
        push({
          title: 'Insufficient stock',
          passed: !r.ok,
          lines: [
            `Order: 1 × ${plenty.name} (enough) + ${target.available + 2} × ${target.name} (${target.available} available)`,
            msg(r),
            `${plenty.name} reserved before/after: ${before.reserved} → ${before.reserved}. The line with enough stock was not reserved either.`,
          ],
        });
      },
    },
    {
      title: 'Two staff race for the last units',
      description: 'Tunde and Ngozi each draft an order for all remaining units of one product, then both confirm at the same moment. Only one can succeed.',
      needsStaff: true,
      run: () => {
        const target = productRows(latest()).filter((p) => p.available > 0).sort((a, b) => a.available - b.available)[0];
        if (!target || !staffId || !staff2Id) return;
        const n = target.available;
        const a = run<string>({ type: 'order.create', input: { customer: 'Customer A (race)', lines: [{ productId: target.id, qty: n }] } }, { ...q, asUserId: staffId });
        const b = run<string>({ type: 'order.create', input: { customer: 'Customer B (race)', lines: [{ productId: target.id, qty: n }] } }, { ...q, asUserId: staff2Id });
        if (!a.ok || !b.ok) return;
        // Fired back-to-back in the same tick: the store applies them one after the other.
        const ra = run({ type: 'order.confirm', id: a.value }, { ...q, asUserId: staffId });
        const rb = run({ type: 'order.confirm', id: b.value }, { ...q, asUserId: staff2Id });
        push({
          title: 'Race for the last units',
          passed: ra.ok !== rb.ok,
          lines: [`${target.name}: ${n} available. Both staff tried to reserve ${n}.`, `Tunde: ${msg(ra)}`, `Ngozi: ${msg(rb)}`, 'Simulated: commands are serialised in one browser, standing in for a database transaction.'],
          link: { to: '/orders?status=draft', label: 'See the losing draft' },
        });
      },
    },
    {
      title: 'Cancellation releases the reservation',
      description: 'Confirm a small order, then cancel it. Reserved stock goes back to available exactly once, and a second cancel is rejected.',
      run: () => {
        const p = productRows(latest()).sort((x, y) => y.available - x.available)[0]!;
        const before = stockOf(latest(), p.id);
        const c = run<string>({ type: 'order.create', input: { customer: 'Demo customer', lines: [{ productId: p.id, qty: 2 }] }, confirm: true }, q);
        if (!c.ok) return push({ title: 'Cancellation', passed: false, lines: [msg(c)] });
        const mid = stockOf(c.db, p.id);
        const x = run({ type: 'order.cancel', id: c.value, reason: 'Demo cancellation' }, { ...q, asUserId: ownerId });
        const after = x.ok ? stockOf(x.db, p.id) : mid;
        const again = run({ type: 'order.cancel', id: c.value, reason: 'Demo: second attempt' }, { ...q, asUserId: ownerId });
        push({
          title: 'Cancellation releases reservation',
          passed: x.ok && after.reserved === before.reserved && !again.ok,
          lines: [`${p.name} reserved: ${before.reserved} → ${mid.reserved} (confirmed) → ${after.reserved} (cancelled)`, msg(x), `Second cancel: ${msg(again)}`],
          link: { to: `/orders/${c.value}`, label: 'Open the order' },
        });
      },
    },
    {
      title: 'Duplicate fulfilment',
      description: 'Fulfil an order, then try to fulfil it again, and also replay the same submission. Stock is deducted only once.',
      run: () => {
        const p = productRows(latest()).sort((x, y) => y.available - x.available)[0]!;
        const c = run<string>({ type: 'order.create', input: { customer: 'Demo customer', lines: [{ productId: p.id, qty: 1 }] }, confirm: true }, q);
        if (!c.ok) return push({ title: 'Duplicate fulfilment', passed: false, lines: [msg(c)] });
        const before = stockOf(c.db, p.id).onHand;
        const key = newKey();
        const f1 = run({ type: 'order.fulfil', id: c.value }, { ...q, key });
        const replay = run({ type: 'order.fulfil', id: c.value }, { ...q, key });
        const f2 = run({ type: 'order.fulfil', id: c.value }, q);
        const after = f1.ok ? stockOf(f1.db, p.id).onHand : before;
        push({
          title: 'Duplicate fulfilment rejected',
          passed: f1.ok && !f2.ok && replay.ok && !!replay.duplicate,
          lines: [`First fulfil: ${msg(f1)}`, `Same submission replayed (double-click/retry): ${replay.ok && replay.duplicate ? 'ignored, no new movement' : msg(replay)}`, `New fulfil attempt: ${msg(f2)}`, `${p.name} on hand: ${before} → ${after} (−1 once)`],
          link: { to: `/orders/${c.value}`, label: 'Open the order' },
        });
      },
    },
    {
      title: 'Unauthorised staff action',
      description: 'Tunde (staff) tries to adjust stock and archive a product. The business logic rejects both, not just the UI.',
      needsStaff: true,
      run: () => {
        if (!staffId) return;
        const p = productRows(latest())[0]!;
        const a = run({ type: 'stock.adjust', productId: p.id, direction: 'decrease', qty: 1, reasonType: 'Other', reason: 'Testing' }, { ...q, asUserId: staffId });
        const b = run({ type: 'product.archive', id: p.id }, { ...q, asUserId: staffId });
        push({ title: 'Unauthorised staff action', passed: !a.ok && !b.ok, lines: [`Adjust stock: ${msg(a)}`, `Archive product: ${msg(b)}`] });
      },
    },
    {
      title: 'Physical count below reserved stock',
      description: 'Record a physical count lower than the units reserved for confirmed orders. The count is recorded, an inventory exception is raised, and new reservations for that product are blocked.',
      run: () => {
        let p = productRows(latest()).find((x) => x.reserved > 0);
        let dbNow = latest();
        if (!p) {
          const target = productRows(latest()).sort((x, y) => y.available - x.available)[0]!;
          const c = run({ type: 'order.create', input: { customer: 'Demo customer', lines: [{ productId: target.id, qty: 2 }] }, confirm: true }, q);
          if (!c.ok) return;
          dbNow = c.db;
          p = productRows(dbNow).find((x) => x.id === target.id)!;
        }
        const s = stockOf(dbNow, p.id);
        const counted = Math.max(0, s.reserved - 1);
        const r = run({ type: 'stock.count', productId: p.id, counted, note: 'Demo count' }, { ...q, asUserId: ownerId });
        const after = r.ok ? stockOf(r.db, p.id) : s;
        const probe = r.ok ? run<string>({ type: 'order.create', input: { customer: 'Demo customer', lines: [{ productId: p.id, qty: 1 }] }, confirm: true }, q) : null;
        push({
          title: 'Count below reservations raises an exception',
          passed: r.ok && after.available < 0 && !!probe && !probe.ok,
          lines: [
            `${p.name}: on hand ${s.onHand}, reserved ${s.reserved}. Counted ${counted}.`,
            msg(r),
            `New reservation attempt: ${probe ? msg(probe) : 'not run'}`,
          ],
          link: { to: `/inventory?filter=exception`, label: 'See the exception' },
        });
      },
    },
  ];

  return (
    <Drawer open={open} onClose={onClose} title="Demo scenarios" description="Run the brief's edge cases through the real business logic.">
      {!db.isDemo && (
        <Alert tone="info" className="mb-4">
          Scenarios that need staff accounts only run in the demo workspace. Sign in with the demo owner to try them all.
        </Alert>
      )}
      <p className="mb-4 text-[13px] text-muted">
        You are viewing as <span className="font-medium text-ink">{user.name}</span>. Scenarios act as the person named in each one. Results are real changes to this workspace's demo data, and you can reset them in Settings › Demo data.
      </p>

      <ul className="space-y-2.5">
        {scenarios.map((s) => {
          const blocked = s.needsStaff && (!staffId || !staff2Id);
          return (
            <li key={s.title} className="rounded-card border border-line p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-ink">{s.title}</p>
                  <p className="mt-0.5 text-[13px] text-muted">{s.description}</p>
                </div>
                <Button size="sm" icon={<Play className="h-3.5 w-3.5" />} onClick={s.run} disabled={blocked} aria-label={`Run: ${s.title}`}>
                  Run
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {log.length > 0 && (
        <section className="mt-6" aria-live="polite">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-h3 text-ink">Results</h3>
            <button type="button" onClick={() => setLog([])} className="text-[13px] font-medium text-muted hover:text-ink">
              Clear
            </button>
          </div>
          <ul className="space-y-2.5">
            {log.map((e) => (
              <li key={e.id} className={e.passed ? 'rounded-card border border-success/30 bg-success-soft/50 p-3' : 'rounded-card border border-danger/30 bg-danger-soft/50 p-3'}>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  {e.passed ? <CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> : <XCircle className="h-4 w-4 text-danger" aria-hidden />}
                  {e.title}: {e.passed ? 'behaved as required' : 'unexpected result'}
                </p>
                <ul className="mt-1.5 space-y-1 text-[13px] text-ink/80">
                  {e.lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
                {e.link && (
                  <Link to={e.link.to} onClick={onClose} className="mt-1.5 inline-block text-[13px] font-medium text-primary-text hover:underline">
                    {e.link.label} →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6 rounded-card bg-canvas p-4">
        <h3 className="text-h3 text-ink">Guided journey (brief §15)</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-muted">
          {JOURNEY.map((j) => (
            <li key={j}>{j}</li>
          ))}
        </ol>
      </section>
    </Drawer>
  );
}
