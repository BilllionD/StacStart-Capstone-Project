/**
 * App state: demo accounts, workspaces (one DB per business) and the session.
 * Persisted to localStorage. This is a frontend demo — passwords are only lightly hashed
 * and nothing leaves the browser. Do not reuse this for real authentication.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { execute, type Command } from '@/domain/engine';
import { buildDemoDb, DEMO_OWNER_ID, DEMO_STAFF2_ID, DEMO_STAFF_ID, emptyDb } from '@/domain/seed';
import type { DB, Result, User } from '@/domain/types';

const STORAGE_KEY = 'prime-inventory:v1';
const DEMO_WS = 'demo';
export const DEMO_PASSWORD = 'demo1234';

interface Account {
  contact: string; // normalised
  passwordHash: string;
  wsId: string;
  userId: string;
}

interface Session {
  wsId: string;
  userId: string;
}

interface Persisted {
  accounts: Account[];
  workspaces: Record<string, DB>;
  session: Session | null;
}

/** Demo-only hash. Not secure. */
function demoHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return 'd' + (h >>> 0).toString(36);
}

export function normaliseContact(c: string): string {
  const t = c.trim().toLowerCase();
  if (t.includes('@')) return t;
  const digits = t.replace(/[^\d+]/g, '');
  return digits.startsWith('+234') ? '0' + digits.slice(4) : digits.startsWith('234') ? '0' + digits.slice(3) : digits;
}

function freshState(): Persisted {
  const demo = buildDemoDb();
  return {
    accounts: [
      { contact: 'owner@prime.demo', passwordHash: demoHash(DEMO_PASSWORD), wsId: DEMO_WS, userId: DEMO_OWNER_ID },
      { contact: 'staff@prime.demo', passwordHash: demoHash(DEMO_PASSWORD), wsId: DEMO_WS, userId: DEMO_STAFF_ID },
      { contact: normaliseContact('0812 000 0001'), passwordHash: demoHash(DEMO_PASSWORD), wsId: DEMO_WS, userId: DEMO_STAFF2_ID },
    ],
    workspaces: { [DEMO_WS]: demo },
    session: null,
  };
}

/**
 * Schema 1 → 2: adds the audit log, the business time zone and each order line's displayed list price.
 * Existing data is kept; nothing historical is rewritten.
 */
function migrate(db: DB | (Omit<DB, 'schema'> & { schema: 1 })): DB {
  if (db.schema === 2) return db;
  return {
    ...db,
    schema: 2,
    business: { timeZone: 'Africa/Lagos', ...db.business },
    audit: [],
    orders: db.orders.map((o) => ({ ...o, lines: o.lines.map((l) => ({ ...l, listPrice: l.listPrice ?? l.unitPrice })) })),
  };
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Persisted;
      const schema = (parsed.workspaces?.[DEMO_WS] as { schema?: number } | undefined)?.schema;
      if (schema === 1 || schema === 2) {
        const workspaces: Record<string, DB> = {};
        for (const [id, db] of Object.entries(parsed.workspaces)) workspaces[id] = migrate(db as never);
        return { ...parsed, workspaces };
      }
    }
  } catch {
    /* storage unavailable or corrupt — fall back to fresh demo */
  }
  return freshState();
}

export type ToastKind = 'success' | 'error' | 'info' | 'warning';
export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
  details?: string[];
}

interface AuthResult {
  ok: boolean;
  error?: string;
  field?: string;
}

interface StoreValue {
  db: DB | null;
  user: User | null;
  wsId: string | null;
  storageOk: boolean;
  /** Run a command through the engine. `inlineErrors` skips the error toast when the form shows the error itself. */
  run: <T = unknown>(cmd: Command, opts?: { key?: string; asUserId?: string; silent?: boolean; inlineErrors?: boolean }) => Result<T>;
  login: (contact: string, password: string) => AuthResult;
  register: (input: { name: string; contact: string; password: string; businessName: string; category: string }) => AuthResult;
  contactExists: (contact: string) => boolean;
  resetPassword: (contact: string, password: string) => AuthResult;
  findInvite: (contact: string) => { user: User; business: string } | null;
  acceptInvite: (contact: string, password: string) => AuthResult;
  changePassword: (current: string, next: string) => AuthResult;
  logout: () => void;
  switchUser: (userId: string) => void;
  completeOnboarding: (patch?: Partial<DB['business']>) => void;
  resetDemo: () => void;
  toasts: Toast[];
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;
}

const Ctx = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted>(load);
  // A ref holds the latest state so back-to-back commands in the same tick are serialised
  // against each other (this is how the "last unit" race is resolved in the demo).
  const ref = useRef(state);
  const [storageOk, setStorageOk] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);

  const commit = useCallback((next: Persisted) => {
    ref.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setStorageOk(true);
    } catch {
      setStorageOk(false);
    }
  }, [state]);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++toastSeq.current;
    setToasts((ts) => [...ts.slice(-3), { ...t, id }]);
    window.setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), t.kind === 'error' ? 7000 : 4500);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((x) => x.id !== id)), []);

  const run = useCallback<StoreValue['run']>(
    (cmd, opts) => {
      const cur = ref.current;
      const s = cur.session;
      if (!s) return { ok: false, error: { code: 'FORBIDDEN', message: 'You are signed out.' } };
      const db = cur.workspaces[s.wsId]!;
      const r = execute(db, cmd, { userId: opts?.asUserId ?? s.userId, key: opts?.key });
      if (r.ok) {
        if (r.db !== db) commit({ ...cur, workspaces: { ...cur.workspaces, [s.wsId]: r.db } });
        if (!opts?.silent) toast({ kind: r.duplicate ? 'info' : 'success', title: r.duplicate ? 'Duplicate submission ignored' : r.message, description: r.duplicate ? r.message : undefined });
      } else {
        // A failure can still be recorded (denied actions go to the audit log) without changing business data.
        if (r.db && r.db !== db) commit({ ...cur, workspaces: { ...cur.workspaces, [s.wsId]: r.db } });
        if (!opts?.silent && !opts?.inlineErrors) toast({ kind: 'error', title: r.error.message, details: r.error.details });
      }
      return r as never;
    },
    [commit, toast],
  );

  const login = useCallback<StoreValue['login']>((contact, password) => {
    const cur = ref.current;
    const c = normaliseContact(contact);
    const acc = cur.accounts.find((a) => a.contact === c);
    if (!acc || acc.passwordHash !== demoHash(password)) return { ok: false, error: 'That email/phone and password combination is incorrect.' };
    const user = cur.workspaces[acc.wsId]?.users.find((u) => u.id === acc.userId);
    if (!user || user.status !== 'active') return { ok: false, error: 'Your access to this business has been deactivated. Contact the business owner.' };
    commit({ ...cur, session: { wsId: acc.wsId, userId: acc.userId } });
    return { ok: true };
  }, [commit]);

  const contactExists = useCallback((contact: string) => ref.current.accounts.some((a) => a.contact === normaliseContact(contact)), []);

  const register = useCallback<StoreValue['register']>((input) => {
    const cur = ref.current;
    const c = normaliseContact(input.contact);
    if (cur.accounts.some((a) => a.contact === c)) return { ok: false, field: 'contact', error: 'An account with this email or phone already exists. Sign in instead.' };
    const wsId = 'ws' + Date.now().toString(36);
    const ownerId = 'u-' + Date.now().toString(36);
    const db = emptyDb(
      { name: input.businessName.trim(), category: input.category, location: '', currency: 'NGN' },
      { id: ownerId, name: input.name.trim(), contact: input.contact.trim(), role: 'owner', status: 'active', addedAt: new Date().toISOString() },
    );
    commit({
      accounts: [...cur.accounts, { contact: c, passwordHash: demoHash(input.password), wsId, userId: ownerId }],
      workspaces: { ...cur.workspaces, [wsId]: db },
      session: { wsId, userId: ownerId },
    });
    return { ok: true };
  }, [commit]);

  const resetPassword = useCallback<StoreValue['resetPassword']>((contact, password) => {
    const cur = ref.current;
    const c = normaliseContact(contact);
    if (!cur.accounts.some((a) => a.contact === c)) return { ok: false, error: 'This reset link is no longer valid. Request a new one.' };
    commit({ ...cur, accounts: cur.accounts.map((a) => (a.contact === c ? { ...a, passwordHash: demoHash(password) } : a)) });
    return { ok: true };
  }, [commit]);

  const findInvite = useCallback<StoreValue['findInvite']>((contact) => {
    const c = normaliseContact(contact);
    for (const db of Object.values(ref.current.workspaces)) {
      const user = db.users.find((u) => u.status === 'invited' && normaliseContact(u.contact) === c);
      if (user) return { user, business: db.business.name };
    }
    return null;
  }, []);

  const acceptInvite = useCallback<StoreValue['acceptInvite']>((contact, password) => {
    const cur = ref.current;
    const c = normaliseContact(contact);
    for (const [wsId, db] of Object.entries(cur.workspaces)) {
      const user = db.users.find((u) => u.status === 'invited' && normaliseContact(u.contact) === c);
      if (!user) continue;
      const nextDb: DB = { ...db, users: db.users.map((u) => (u.id === user.id ? { ...u, status: 'active' } : u)) };
      commit({
        accounts: [...cur.accounts.filter((a) => a.contact !== c), { contact: c, passwordHash: demoHash(password), wsId, userId: user.id }],
        workspaces: { ...cur.workspaces, [wsId]: nextDb },
        session: { wsId, userId: user.id },
      });
      return { ok: true };
    }
    return { ok: false, error: 'No pending invitation for this email or phone.' };
  }, [commit]);

  const changePassword = useCallback<StoreValue['changePassword']>((current, next) => {
    const cur = ref.current;
    const s = cur.session;
    const acc = s && cur.accounts.find((a) => a.wsId === s.wsId && a.userId === s.userId);
    if (!acc) return { ok: false, error: 'This profile has no sign-in of its own (demo view-as). Sign in as this person to change their password.' };
    if (acc.passwordHash !== demoHash(current)) return { ok: false, field: 'current', error: 'Your current password is incorrect.' };
    commit({ ...cur, accounts: cur.accounts.map((a) => (a === acc ? { ...a, passwordHash: demoHash(next) } : a)) });
    return { ok: true };
  }, [commit]);

  const logout = useCallback(() => commit({ ...ref.current, session: null }), [commit]);

  const switchUser = useCallback((userId: string) => {
    const cur = ref.current;
    if (!cur.session) return;
    commit({ ...cur, session: { ...cur.session, userId } });
  }, [commit]);

  const completeOnboarding = useCallback<StoreValue['completeOnboarding']>((patch) => {
    const cur = ref.current;
    if (!cur.session) return;
    const db = cur.workspaces[cur.session.wsId]!;
    commit({ ...cur, workspaces: { ...cur.workspaces, [cur.session.wsId]: { ...db, onboarded: true, business: { ...db.business, ...patch } } } });
  }, [commit]);

  const resetDemo = useCallback(() => {
    const cur = ref.current;
    const fresh = buildDemoDb();
    commit({ ...cur, workspaces: { ...cur.workspaces, [DEMO_WS]: fresh } });
    toast({ kind: 'info', title: 'Demo data reset', description: 'The demo workspace is back to its starting state.' });
  }, [commit, toast]);

  const value = useMemo<StoreValue>(() => {
    const s = state.session;
    const db = s ? state.workspaces[s.wsId] ?? null : null;
    const user = db && s ? db.users.find((u) => u.id === s.userId) ?? null : null;
    return {
      db,
      user,
      wsId: s?.wsId ?? null,
      storageOk,
      run,
      login,
      register,
      contactExists,
      resetPassword,
      findInvite,
      acceptInvite,
      changePassword,
      logout,
      switchUser,
      completeOnboarding,
      resetDemo,
      toasts,
      toast,
      dismissToast,
    };
  }, [state, storageOk, run, login, register, contactExists, resetPassword, findInvite, acceptInvite, changePassword, logout, switchUser, completeOnboarding, resetDemo, toasts, toast, dismissToast]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore must be used inside StoreProvider');
  return v;
}

/** For screens inside the authenticated shell, where db and user always exist. */
export function useApp() {
  const s = useStore();
  if (!s.db || !s.user) throw new Error('useApp used outside an authenticated session');
  return { ...s, db: s.db, user: s.user };
}
