import { useMemo, useState, type FormEvent } from 'react';
import { Lock, UserPlus } from 'lucide-react';
import { PERMISSIONS } from '@/domain/permissions';
import { activityFeed, userName } from '@/domain/selectors';
import { dateOnly, relative } from '@/domain/format';
import type { Role, User } from '@/domain/types';
import { useApp } from '@/state/store';
import { useSubmit } from '@/state/useSubmit';
import { useActions } from '@/features/actions/ActionsProvider';
import { ActivityIcon } from '@/features/dashboard/DashboardPage';
import { ConfirmDialog, Drawer, Modal } from '@/ui/overlays';
import { Alert, Avatar, Badge, Button, Card, CardHeader, EmptyState, Field, Input, Select, Tabs } from '@/ui/primitives';
import { Page, PageHeader } from '@/ui/page';
import { cx } from '@/ui/cx';

export function TeamPage() {
  const { db, user, run } = useApp();
  const actions = useActions();
  const canManage = actions.allowed('team.manage');
  const [tab, setTab] = useState<'members' | 'permissions'>('members');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [activityFor, setActivityFor] = useState<User | null>(null);
  const [statusFor, setStatusFor] = useState<User | null>(null);
  const { pending, submit } = useSubmit();

  const toggleStatus = () =>
    submit((key) => {
      if (!statusFor) return;
      run({ type: 'team.setStatus', userId: statusFor.id, status: statusFor.status === 'active' ? 'inactive' : 'active' }, { key });
      setStatusFor(null);
    });

  return (
    <Page>
      <PageHeader
        title="Team"
        description={canManage ? 'Invite staff, set their role and control what they can do.' : 'People who work in this business.'}
        actions={
          <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => actions.guard('team.manage', () => setInviteOpen(true))} locked={!canManage}>
            Invite member
          </Button>
        }
      />

      {!canManage && (
        <Alert tone="info" className="mb-5" title="View only">
          Only owners can invite people, change roles or permissions.
        </Alert>
      )}

      <Tabs
        label="Team sections"
        value={tab}
        onChange={setTab}
        className="mb-4"
        items={[
          { value: 'members', label: 'Members', count: db.users.length },
          { value: 'permissions', label: 'Roles & permissions' },
        ]}
      />

      {tab === 'members' ? (
        <Card>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Name</th>
                  <th className="px-3 font-medium">Email or phone</th>
                  <th className="px-3 font-medium">Role</th>
                  <th className="px-3 font-medium">Status</th>
                  <th className="px-3 font-medium">Added</th>
                  <th className="px-3 pr-5 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {db.users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={u.name} size="sm" tone={u.status === 'active' ? 'dark' : 'soft'} />
                        <span className="font-medium text-ink">
                          {u.name}
                          {u.id === user.id && <span className="ml-1.5 text-xs font-normal text-muted">(you)</span>}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 text-muted">{u.contact}</td>
                    <td className="px-3">
                      {canManage && u.id !== user.id ? (
                        <Select aria-label={`Role for ${u.name}`} value={u.role} onChange={(e) => run({ type: 'team.setRole', userId: u.id, role: e.target.value as Role })} className="w-28">
                          <option value="owner">Owner</option>
                          <option value="staff">Staff</option>
                        </Select>
                      ) : (
                        <span className="text-ink">{u.role === 'owner' ? 'Owner' : 'Staff'}</span>
                      )}
                    </td>
                    <td className="px-3">
                      <StatusBadge u={u} />
                    </td>
                    <td className="px-3 text-muted">{dateOnly(u.addedAt)}</td>
                    <td className="px-3 pr-5">
                      <div className="flex justify-end gap-1">
                        {actions.allowed('activity.viewAll') && (
                          <Button size="sm" variant="ghost" onClick={() => setActivityFor(u)}>
                            Activity
                          </Button>
                        )}
                        {canManage && u.id !== user.id && u.status !== 'invited' && (
                          <Button size="sm" variant={u.status === 'active' ? 'danger-ghost' : 'ghost'} onClick={() => setStatusFor(u)}>
                            {u.status === 'active' ? 'Deactivate' : 'Reactivate'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-line md:hidden">
            {db.users.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={u.name} size="sm" tone={u.status === 'active' ? 'dark' : 'soft'} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{u.name}</p>
                  <p className="truncate text-xs text-muted">
                    {u.role === 'owner' ? 'Owner' : 'Staff'} · {u.contact}
                  </p>
                </div>
                <StatusBadge u={u} />
                {canManage && u.id !== user.id && u.status !== 'invited' && (
                  <Button size="sm" variant="ghost" onClick={() => setStatusFor(u)}>
                    {u.status === 'active' ? 'Deactivate' : 'Reactivate'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <PermissionsMatrix canManage={canManage} />
      )}

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} />
      <ActivityDrawer member={activityFor} onClose={() => setActivityFor(null)} />
      <ConfirmDialog
        open={!!statusFor}
        onClose={() => setStatusFor(null)}
        onConfirm={() => void toggleStatus()}
        loading={pending}
        tone={statusFor?.status === 'active' ? 'danger' : 'primary'}
        title={statusFor?.status === 'active' ? `Deactivate ${statusFor?.name}?` : `Reactivate ${statusFor?.name}?`}
        confirmLabel={statusFor?.status === 'active' ? 'Deactivate access' : 'Reactivate access'}
      >
        {statusFor?.status === 'active' ? 'They will be signed out and unable to sign in. Their past orders and stock records stay unchanged.' : 'They will be able to sign in again with their existing role.'}
      </ConfirmDialog>
    </Page>
  );
}

function StatusBadge({ u }: { u: User }) {
  return u.status === 'active' ? <Badge tone="success">Active</Badge> : u.status === 'invited' ? <Badge tone="info">Invited</Badge> : <Badge>Inactive</Badge>;
}

function PermissionsMatrix({ canManage }: { canManage: boolean }) {
  const { db, run } = useApp();
  const groups = Array.from(new Set(PERMISSIONS.map((p) => p.group)));
  return (
    <Card>
      <CardHeader title="What each role can do" description="Owners can do everything. You choose what staff can do. Changes apply immediately." />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-2.5 pl-5 pr-3 font-medium">Permission</th>
              <th className="w-24 px-3 text-center font-medium">Owner</th>
              <th className="w-24 px-3 pr-5 text-center font-medium">Staff</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g} className="divide-y divide-line border-b border-line last:border-0">
              <tr className="bg-canvas/70">
                <th colSpan={3} className="py-2 pl-5 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                  {g}
                </th>
              </tr>
              {PERMISSIONS.filter((p) => p.group === g).map((p) => {
                const granted = db.staffPermissions.includes(p.key);
                return (
                  <tr key={p.key}>
                    <td className="py-2.5 pl-5 pr-3 text-ink">{p.label}</td>
                    <td className="px-3 text-center">
                      <span className="text-success-text" aria-label="Allowed">✓</span>
                    </td>
                    <td className="px-3 pr-5 text-center">
                      {p.ownerOnly ? (
                        <span className="inline-flex items-center gap-1 text-xs text-muted" title="Owner only">
                          <Lock className="h-3.5 w-3.5" aria-hidden /> Owner only
                        </span>
                      ) : (
                        <input
                          type="checkbox"
                          aria-label={`Allow staff to ${p.label.toLowerCase()}`}
                          checked={granted}
                          disabled={!canManage}
                          onChange={(e) => run({ type: 'team.setStaffPermission', permission: p.key, granted: e.target.checked })}
                          className={cx('h-5 w-5 rounded accent-primary', canManage ? 'cursor-pointer' : 'cursor-not-allowed')}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}

function InviteModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { run } = useApp();
  const [f, setF] = useState({ name: '', contact: '', role: 'staff' as Role });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const { pending, submit, resetKey } = useSubmit();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit((key) => {
      const r = run({ type: 'team.invite', ...f }, { key, inlineErrors: true });
      if (r.ok) {
        setF({ name: '', contact: '', role: 'staff' });
        setErrors({});
        resetKey();
        onClose();
      } else setErrors({ [r.error.field ?? 'form']: r.error.message });
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite a team member"
      description="They'll get a link to set a password and join your business."
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="invite-form" loading={pending}>
            Send invitation
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Field label="Full name" error={errors.name}>
          {(id, d) => <Input id={id} aria-describedby={d} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} invalid={!!errors.name} data-autofocus />}
        </Field>
        <Field label="Email or phone number" error={errors.contact}>
          {(id, d) => <Input id={id} aria-describedby={d} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} invalid={!!errors.contact} />}
        </Field>
        <Field label="Role" hint={f.role === 'owner' ? 'Owners have full access, including team and settings.' : 'Staff get the permissions set in Roles & permissions.'}>
          {(id, d) => (
            <Select id={id} aria-describedby={d} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
              <option value="staff">Staff</option>
              <option value="owner">Owner</option>
            </Select>
          )}
        </Field>
      </form>
    </Modal>
  );
}

function ActivityDrawer({ member, onClose }: { member: User | null; onClose: () => void }) {
  const { db } = useApp();
  const items = useMemo(() => (member ? activityFeed(db).filter((a) => a.userId === member.id).slice(0, 40) : []), [db, member]);
  return (
    <Drawer open={!!member} onClose={onClose} title={member ? `${member.name}'s activity` : ''} description="Most recent stock and order actions">
      {items.length === 0 ? (
        <EmptyState title="No activity yet" />
      ) : (
        <ul className="space-y-3">
          {items.map((a) => (
            <li key={a.id} className="flex items-start gap-3">
              <ActivityIcon kind={a.kind} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{a.title}</p>
                <p className="text-xs text-muted">{a.subtitle}</p>
                <p className="text-xs text-subtle">{relative(a.at)} · {userName(db, a.userId)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}
