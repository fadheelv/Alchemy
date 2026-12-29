/**
 * Stand-in for the Supabase client in the public demo build.
 *
 * vite.config.ts swaps it in for "@/integrations/supabase/client" when VITE_DEMO=1.
 * It covers the calls the pages make, including live updates, and keeps everything in
 * this browser tab (sessionStorage), so visitors can try every page without a database.
 */
import { dashboardStats, predict } from "./ai";
import { DEMO_EMAIL } from "./config";
import { createSeed, limitsFrom, type DemoState, type Row } from "./seed";

const STORAGE_KEY = "alchemy-demo";

/** The simulator adds rows every five seconds, so old ones make room for new ones. */
const MAX_ROWS: Record<string, number> = {
  sensor_data: 400,
  predictions: 500,
  dashboard_stats: 320,
  anomalies: 100,
  notifications: 100,
};
const SAVE_DELAY = 1500;

// ─── State ───────────────────────────────────────────────────────────────────

function load(): DemoState {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved) as DemoState;
  } catch {
    // Storage can be blocked or damaged; the demo then lives in memory.
  }
  return createSeed();
}

const state = load();
let saveTimer: number | undefined;

function saveNow() {
  window.clearTimeout(saveTimer);
  saveTimer = undefined;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Same as above: keep going in memory.
  }
}
/** One simulator step writes dozens of rows, so they are stored together. */
function save() {
  saveTimer ??= window.setTimeout(saveNow, SAVE_DELAY);
}
window.addEventListener("pagehide", saveNow);

/** Drops everything the visitor changed and returns to the sign in page. */
export function resetDemo() {
  window.removeEventListener("pagehide", saveNow);
  window.clearTimeout(saveTimer);
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was stored.
  }
  window.location.assign("/auth");
}

// ─── Live updates ────────────────────────────────────────────────────────────

type Payload = { eventType: "INSERT" | "UPDATE"; new: Row };
type Subscription = { event: string; table: string; filter?: string; callback: (p: Payload) => void };

class DemoChannel {
  subscriptions: Subscription[] = [];
  on(_type: string, options: Omit<Subscription, "callback">, callback: Subscription["callback"]) {
    this.subscriptions.push({ ...options, callback });
    return this;
  }
  subscribe() {
    channels.add(this);
    return this;
  }
}
const channels = new Set<DemoChannel>();

function publish(eventType: Payload["eventType"], table: string, row: Row) {
  const payload = { eventType, new: { ...row } };
  // Like the real service, listeners hear about a change after the write has finished.
  window.setTimeout(() => {
    for (const { subscriptions } of channels) {
      for (const s of subscriptions) {
        if (s.table !== table || (s.event !== "*" && s.event !== eventType)) continue;
        const [column, value] = s.filter?.split("=eq.") ?? [];
        if (column && String(row[column]) !== value) continue;
        s.callback(payload);
      }
    }
  });
}

// ─── Tables ──────────────────────────────────────────────────────────────────

/** Column values the database fills in by itself. */
function defaults(table: string, row: Row): Row {
  const now = new Date().toISOString();
  const base = { id: crypto.randomUUID() };
  switch (table) {
    case "machines":
      return {
        ...base,
        status: "healthy",
        health_score: 100,
        is_active: true,
        is_deleted: false,
        last_maintenance_at: null,
        created_at: now,
        updated_at: now,
      };
    case "sensor_data":
    case "dashboard_stats":
      return { ...base, recorded_at: now };
    case "predictions":
      return { ...base, predicted_at: now };
    case "anomalies":
      return { ...base, is_resolved: false, resolved_at: null, threshold_value: null, detected_at: now };
    case "notifications": {
      const anomaly = state.tables.anomalies.find((a) => a.id === row.anomaly_id);
      return { ...base, severity: anomaly?.severity ?? "info", is_read: false, created_at: now };
    }
    case "settings":
      return { ...base, updated_at: now };
    default:
      return { ...base, started_at: null, completed_at: null, created_at: now };
  }
}

/** The view that joins each machine with its newest prediction. */
function machineLatestStatus(): Row[] {
  const newest = new Map<string, Row>();
  for (const p of state.tables.predictions) newest.set(p.machine_id, p);
  return state.tables.machines.map((m) => {
    const health = newest.get(m.id)?.health_percentage ?? m.health_score;
    const status = !m.is_active
      ? "offline"
      : health >= 80
        ? "healthy"
        : health >= 50
          ? "warning"
          : "critical";
    return { ...m, health_percentage: health, status };
  });
}

type DemoError = { message: string; code?: string };
type Result = { data: unknown; error: DemoError | null; count: number | null };
type Action = { type: "select" } | { type: "insert"; rows: Row[] } | { type: "update"; values: Row };

/** "%pump%" against "Feed Pump 1" */
const contains = (value: unknown, pattern: string) =>
  String(value ?? "").toLowerCase().includes(pattern.replace(/^%|%$/g, "").toLowerCase());

class DemoQuery implements PromiseLike<Result> {
  private action: Action = { type: "select" };
  private filters: ((row: Row) => boolean)[] = [];
  private sort?: { column: string; ascending: boolean };
  private max?: number;
  private one = false;
  private head = false;

  constructor(private table: string) {}

  select(_columns = "*", options?: { head?: boolean; count?: string }) {
    this.head = options?.head ?? false;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.action = { type: "insert", rows: Array.isArray(rows) ? rows : [rows] };
    return this;
  }
  update(values: Row) {
    this.action = { type: "update", values };
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((r) => r[column] === value);
    return this;
  }
  is(column: string, value: null) {
    this.filters.push((r) => (r[column] ?? null) === value);
    return this;
  }
  in(column: string, values: readonly unknown[]) {
    this.filters.push((r) => values.includes(r[column]));
    return this;
  }
  ilike(column: string, pattern: string) {
    this.filters.push((r) => contains(r[column], pattern));
    return this;
  }
  /** Handles the "a.ilike.%x%,b.ilike.%x%" form that the search box uses. */
  or(expression: string) {
    const tests = expression.split(/,(?=\w+\.ilike\.)/).map((part) => part.split(".ilike."));
    this.filters.push((r) => tests.some(([column, pattern]) => contains(r[column], pattern)));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.sort = { column, ascending: options?.ascending ?? true };
    return this;
  }
  limit(count: number) {
    this.max = count;
    return this;
  }
  single() {
    this.one = true;
    return this;
  }
  maybeSingle() {
    return this.single();
  }

  private result(rows: Row[], count: number | null = null): Result {
    const copies = rows.map((r) => ({ ...r }));
    return { data: this.one ? (copies[0] ?? null) : copies, error: null, count };
  }

  private insertRows(added: Row[]): Result {
    const rows = (state.tables[this.table] ??= []);
    if (
      this.table === "machines" &&
      added.some((a) => rows.some((r) => r.machine_code === a.machine_code))
    ) {
      return { data: null, error: { message: "duplicate key", code: "23505" }, count: null };
    }
    const complete = added.map((row) => ({ ...defaults(this.table, row), ...row }));
    rows.push(...complete);
    const max = MAX_ROWS[this.table];
    if (max && rows.length > max) rows.splice(0, rows.length - max);
    save();
    complete.forEach((row) => publish("INSERT", this.table, row));
    return this.result(complete);
  }

  private run(): Result {
    if (this.action.type === "insert") return this.insertRows(this.action.rows);

    const rows =
      this.table === "machine_latest_status"
        ? machineLatestStatus()
        : (state.tables[this.table] ?? []);
    let found = rows.filter((r) => this.filters.every((test) => test(r)));

    if (this.action.type === "update") {
      for (const row of found) {
        Object.assign(row, this.action.values);
        publish("UPDATE", this.table, row);
      }
      save();
      return this.result(found);
    }

    const count = found.length;
    if (this.head) return { data: null, error: null, count };
    if (this.sort) {
      const { column, ascending } = this.sort;
      const direction = ascending ? 1 : -1;
      // Rows are stored oldest first; reversing before a descending sort keeps the
      // newest of two rows with the same time in front.
      found = ascending ? [...found] : [...found].reverse();
      found.sort((a, b) => {
        const x = a[column] ?? "";
        const y = b[column] ?? "";
        return (x < y ? -1 : x > y ? 1 : 0) * direction;
      });
    }
    if (this.max !== undefined) found = found.slice(0, this.max);
    return this.result(found, count);
  }

  then<A = Result, B = never>(
    onDone?: ((value: Result) => A | PromiseLike<A>) | null,
    onError?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onDone, onError);
  }
}

// ─── Account ─────────────────────────────────────────────────────────────────

type Listener = (event: string, session: unknown) => void;
const listeners = new Set<Listener>();

const currentSession = () =>
  state.signedIn
    ? {
        access_token: "",
        user: { id: "demo", email: DEMO_EMAIL, user_metadata: { display_name: state.displayName } },
      }
    : null;

function announce(event: string) {
  saveNow();
  listeners.forEach((listener) => listener(event, currentSession()));
}

/** One shared operator account. The demo never asks for, checks or stores a password. */
const auth = {
  async getSession() {
    return { data: { session: currentSession() }, error: null };
  },
  onAuthStateChange(listener: Listener) {
    listeners.add(listener);
    return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
  },
  async signInWithPassword(_credentials: { email: string; password: string }) {
    state.signedIn = true;
    announce("SIGNED_IN");
    return { data: {}, error: null };
  },
  async signUp(credentials: { email: string; password: string }) {
    return auth.signInWithPassword(credentials);
  },
  async updateUser({ data }: { data?: { display_name?: string } }) {
    state.displayName = data?.display_name ?? state.displayName;
    announce("USER_UPDATED");
    return { data: {}, error: null };
  },
  async signOut() {
    state.signedIn = false;
    announce("SIGNED_OUT");
    return { error: null };
  },
};

export const supabase = {
  auth,
  from: (table: string) => new DemoQuery(table),
  channel: (_name: string) => new DemoChannel(),
  removeChannel: (channel: DemoChannel) => channels.delete(channel),
};

// ─── AI server ───────────────────────────────────────────────────────────────

/** Answers the two calls that lib/ai-engine.ts makes to the FastAPI server. */
export async function demoAiFetch(url: string, init: { body: string }): Promise<Response> {
  const body = JSON.parse(init.body);
  if (url.endsWith("/dashboard-stats")) return Response.json(dashboardStats(body));

  const ai = predict(body, limitsFrom(state.tables.settings));
  return Response.json({
    machine_health: { health_percentage: ai.health, rul_estimate: ai.rul, risk_level: ai.risk },
    analysis: {
      decision: ai.decision,
      rule_alerts: ai.alerts,
      top_contributing_sensors: ai.sensors,
    },
  });
}
