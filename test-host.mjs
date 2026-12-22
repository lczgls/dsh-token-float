
import fs from "node:fs";
const SRC = fs.readFileSync(new URL("./client.js", import.meta.url), "utf8");

const PEAK = Date.parse("2026-11-10T10:00:00+08:00");   // Tuesday 10:00 Asia/Shanghai
const OFF  = Date.parse("2026-11-10T13:00:00+08:00");   // Tuesday 13:00 (lunch gap, off-peak)
let NOW = PEAK;
Date.now = () => NOW;

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
// Every GET fails by default: a Host without the ledger route.
const fetchState = { status: 404, body: {} };
const fetchStub = async () => ({
  ok: fetchState.status >= 200 && fetchState.status < 300,
  status: fetchState.status,
  json: async () => fetchState.body,
});
const documentStub = {
  getElementById: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
  head: { appendChild() {} },
};
const ReactStub = { createElement: () => ({}), useSyncExternalStore: () => ({}), useCallback: (f) => f, useEffect() {} };
const flush = () => new Promise((r) => setTimeout(r, 5));

function makeWorld(sharedStore, opts = {}) {
  const ls = sharedStore
    ? {
        getItem: (k) => (sharedStore.has(k) ? sharedStore.get(k) : null),
        setItem: (k, v) => sharedStore.set(k, String(v)),
        removeItem: (k) => sharedStore.delete(k),
      }
    : localStorage;
  if (opts.day !== undefined && !ls.getItem("dsh.token-float.day.v1")) {
    ls.setItem("dsh.token-float.day.v1", JSON.stringify(opts.day));
  }
  const windowStub = {
    __ModuleLoader__: { load: (m) => { mod = m; } },
    localStorage: ls,
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  let mod = null;
  new Function("window", "document", "fetch", "require", SRC)(windowStub, documentStub, fetchStub, (id) => ReactStub);
  if (!mod || mod.id !== "dsh-token-float") throw new Error("module not loaded");

  const world = { ls, sessionId: "s1", running: false, tokenUsage: undefined, timeline: undefined, selections: undefined, status: new Map(), meter: null, disposers: [] };
  const projection = (key) => {
    if (key === "tokenUsage" && world.tokenUsage) return { getSnapshot: () => world.tokenUsage, subscribe: () => () => {} };
    if (key === "contextTimeline" && world.timeline) return { getSnapshot: () => world.timeline, subscribe: () => () => {} };
    if (key === "modelSelection" && world.selections) return { getSnapshot: () => world.selections, subscribe: () => () => {} };
    return undefined;
  };
  const binding = { keyedHooks: { projection }, props: { get sessionId() { return world.sessionId; } } };
  const ctx = {
    effect(fn) { const d = fn(); if (typeof d === "function") world.disposers.push(d); },
    locale: { register: () => () => {}, subscribe: () => () => {}, getLocale: () => ({ active: "zh-CN" }) },
    slots: {
      inject: (_name, fn) => fn(),
      register: (config) => { if (config && typeof config.inject === "function") world.meter = config.inject().meter; return () => {}; },
    },
    uiSession: {
      current: { getSnapshot: () => binding, subscribe: () => () => {} },
      sessionStatus: { getSnapshot: () => world.status, subscribe: () => () => {} },
    },
    // Poor-mode wiring lives in root slots / conversation; not exercised here.
    inject: () => {},
    remote: { account: { getBalance: async () => ({ ok: false }) } },
  };
  const exportsObj = mod.factory((id) => ReactStub);
  exportsObj.apply(ctx);
  if (!world.meter) throw new Error("meter was not registered");
  return world;
}

const snap = (world) => { world.meter.refresh(); return world.meter.getSnapshot(); };
const brief = (s) => ({ total: s.total, cost: Number(s.cost.toFixed(4)), today: Number(s.today.toFixed(4)), model: s.model.name, running: s.running, lastTurn: s.lastTurn });
const results = {};

// A: no contextTimeline -> local session estimate only; "today" is not accrued in the page.
{
  NOW = PEAK;
  fetchState.status = 404; fetchState.body = {};
  const w = makeWorld(new Map());
  w.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.A_local_estimate = brief(snap(w));
  results.A_today_zero_without_host = w.meter.getSnapshot().today;
  w.disposers.forEach((d) => d());
}

// B: Host attribution wins, mixed peak/off, pro model (shared localStorage for D/E/F).
const shared = new Map();
let worldB;
{
  NOW = PEAK;
  const w = makeWorld(shared);
  worldB = w;
  w.tokenUsage = { uncachedInputTokens: 1e6, cacheReadTokens: 1e6, outputTokens: 1e6, cacheWriteTokens: 0 };
  w.timeline = { cost: { deepseek: { "deepseek-v4-pro": { peak: { uncached: 1e6 }, off: { cacheRead: 1e6, output: 1e6 } } } } };
  results.B_host_attribution = brief(snap(w));
}

// C: Host fold lags the live totals -> session readout falls back to live tokens.
{
  NOW = PEAK;
  const w = makeWorld(new Map());
  w.tokenUsage = { uncachedInputTokens: 1e6, cacheReadTokens: 1e6, outputTokens: 1e6, cacheWriteTokens: 0 };
  w.timeline = { cost: { deepseek: { "deepseek-flash": { peak: { uncached: 1e6 } } } } };
  results.C_host_lagging = brief(snap(w));
  w.disposers.forEach((d) => d());
}

// D: same Host figure at an off-peak wall clock must not re-price.
{
  NOW = OFF;
  results.D_same_figure_offpeak_clock = brief(snap(worldB));
}

// E: a Host delta while running settles lastTurn.
{
  NOW = OFF;
  worldB.running = true;
  worldB.status.set("s1", { running: true });
  snap(worldB);
  const extra = Math.round((1 / 13.5) * 1e6);
  worldB.timeline = { cost: { deepseek: { "deepseek-v4-pro": { peak: { uncached: 1e6 }, off: { cacheRead: 1e6, output: 1e6 + extra } } } } };
  worldB.tokenUsage = { uncachedInputTokens: 1e6, cacheReadTokens: 1e6, outputTokens: 1e6 + extra, cacheWriteTokens: 0 };
  results.E_running_delta = brief(snap(worldB));
  worldB.running = false;
  worldB.status.set("s1", { running: false });
  results.E_turn_settled = brief(snap(worldB));
}

// F: reload the page with the same storage -> same session figure, no double count.
{
  NOW = OFF;
  worldB.disposers.forEach((d) => d());
  const w2 = makeWorld(shared);
  w2.tokenUsage = { uncachedInputTokens: 1e6, cacheReadTokens: 1e6, outputTokens: 1e6 + Math.round((1 / 13.5) * 1e6), cacheWriteTokens: 0 };
  w2.timeline = worldB.timeline;
  results.F_reload = brief(snap(w2));
  results.storage_day = shared.get("dsh.token-float.day.v1") ? JSON.parse(shared.get("dsh.token-float.day.v1")) : null;
  w2.disposers.forEach((d) => d());
}

// G: two models in one session -> dominant name plus count; and an empty cost map.
{
  NOW = PEAK;
  const w = makeWorld(new Map());
  w.tokenUsage = { uncachedInputTokens: 1e6, cacheReadTokens: 0, outputTokens: 2e6, cacheWriteTokens: 0 };
  w.timeline = { cost: { deepseek: { "deepseek-flash": { peak: { uncached: 1e6 } }, "deepseek-v4-pro": { off: { output: 2e6 } } } } };
  results.G_two_models = brief(snap(w));
  w.timeline = { cost: {} };
  results.G_empty_cost_map = brief(snap(w));
  w.disposers.forEach((d) => d());
}

// H: token path across days keeps pricing only live growth.
{
  NOW = PEAK;
  const s = new Map();
  const w1 = makeWorld(s);
  w1.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.H_day1 = brief(snap(w1));
  w1.disposers.forEach((d) => d());

  NOW = Date.parse("2026-11-11T10:00:00+08:00");
  const w2 = makeWorld(s);
  w2.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.H_next_day_unchanged = brief(snap(w2));
  w2.tokenUsage = { uncachedInputTokens: 2e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.H_next_day_growth = brief(snap(w2));
  w2.disposers.forEach((d) => d());
}

// I: Host path across days.
{
  NOW = PEAK;
  const s = new Map();
  const w1 = makeWorld(s);
  w1.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  w1.timeline = { cost: { deepseek: { "deepseek-v4-pro": { peak: { uncached: 1e6 } } } } };
  results.I_day1 = brief(snap(w1));
  w1.disposers.forEach((d) => d());

  NOW = Date.parse("2026-11-11T10:00:00+08:00");
  const w2 = makeWorld(s);
  w2.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  w2.timeline = { cost: { deepseek: { "deepseek-v4-pro": { peak: { uncached: 1e6 } } } } };
  results.I_next_day_unchanged = brief(snap(w2));
  w2.tokenUsage = { uncachedInputTokens: 2e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  w2.timeline = { cost: { deepseek: { "deepseek-v4-pro": { peak: { uncached: 2e6 } } } } };
  results.I_next_day_growth = brief(snap(w2));
  w2.disposers.forEach((d) => d());
}

// J: a stale inflated local day figure is repaired by an authoritative Host pull.
{
  NOW = PEAK;
  fetchState.status = 200;
  fetchState.body = { ok: true, authoritative: true, days: { "2026-11-10": 7.5 } };
  const s = new Map();
  s.set("dsh.token-float.day.v1", JSON.stringify({ date: "2026-11-10", cost: 94, seeded: { s1: 94 } }));
  const w = makeWorld(s);
  await flush();
  results.J_stale_day_repaired = brief(snap(w));
  results.J_storage = JSON.parse(s.get("dsh.token-float.day.v1"));
  w.disposers.forEach((d) => d());
  fetchState.status = 404; fetchState.body = {};
}

// K: crossing between Host and token paths must not double-count.
{
  NOW = PEAK;
  const s = new Map();
  const w = makeWorld(s);
  w.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  w.timeline = { cost: { deepseek: { "deepseek-flash": { peak: { uncached: 1e6 } } } } };
  results.K_host = brief(snap(w));
  w.timeline = undefined;
  snap(w);
  w.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.K_local_growth = brief(snap(w));
  w.timeline = { cost: { deepseek: { "deepseek-flash": { peak: { uncached: 1e6, output: 1e6 } } } } };
  results.K_host_back = brief(snap(w));
  w.disposers.forEach((d) => d());
}

// L: an unpopulated first frame does not anchor the session as zero.
{
  NOW = PEAK;
  const w = makeWorld(new Map());
  w.tokenUsage = { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.L_empty_frame = brief(snap(w));
  w.tokenUsage = { uncachedInputTokens: 5e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.L_unseen_history = brief(snap(w));
  w.tokenUsage = { uncachedInputTokens: 6e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.L_unseen_growth = brief(snap(w));
  w.disposers.forEach((d) => d());
}

// M: "today" follows the Host ledger; local growth never touches it.
{
  NOW = PEAK;
  fetchState.status = 200;
  fetchState.body = { ok: true, authoritative: true, days: { "2026-11-10": 7.5 } };
  const s = new Map();
  const w = makeWorld(s);
  await flush();
  w.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.M_host_ledger = brief(snap(w));
  w.tokenUsage = { uncachedInputTokens: 2e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.M_local_growth_ignored = brief(snap(w));
  // Host never dropped: no local booking means today stays at the Host figure.
  results.M_today_after_growth = w.meter.getSnapshot().today;
  w.disposers.forEach((d) => d());
  // A lower Host figure wins as well (repairs a previously inflated page).
  fetchState.body = { ok: true, authoritative: true, days: { "2026-11-10": 3.2 } };
  const w2 = makeWorld(s);
  await flush();
  results.M_lower_host_value = brief(snap(w2));
  w2.disposers.forEach((d) => d());
  // Non-authoritative 200 payloads (older Host) are ignored.
  fetchState.body = { ok: true, days: { "2026-11-10": 1.0 } };
  const w3 = makeWorld(s);
  await flush();
  results.M_non_authoritative_ignored = brief(snap(w3));
  w3.disposers.forEach((d) => d());
  fetchState.status = 404; fetchState.body = {};
}

// N: when the Host is unreachable the last known Host figure is kept, never accrued locally.
{
  NOW = PEAK;
  fetchState.status = 500;
  fetchState.body = {};
  const s = new Map();
  s.set("dsh.token-float.day.v1", JSON.stringify({ date: "2026-11-10", cost: 2.18 }));
  const w = makeWorld(s);
  await flush();
  w.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results.N_host_down_keeps_last = brief(snap(w));
  w.disposers.forEach((d) => d());
  fetchState.status = 404; fetchState.body = {};
}

// O: a new Beijing day resets the cached figure until the Host reports the new day.
{
  NOW = PEAK;
  const s = new Map();
  s.set("dsh.token-float.day.v1", JSON.stringify({ date: "2026-11-09", cost: 50 }));
  const w = makeWorld(s);
  results.O_new_day_reset = brief(snap(w));
  w.disposers.forEach((d) => d());
}

// P: statutory holidays are off-peak for local pricing (official rule).
{
  NOW = Date.parse("2027-01-01T10:00:00+08:00"); // Friday, New Year's Day
  fetchState.status = 404; fetchState.body = {};
  const w = makeWorld(new Map());
  w.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const s = snap(w);
  results.P_holiday = { ...brief(s), peak: s.tier.peak };
  w.disposers.forEach((d) => d());
  NOW = Date.parse("2026-12-21T10:00:00+08:00"); // Monday, ordinary workday
  const w2 = makeWorld(new Map());
  w2.tokenUsage = { uncachedInputTokens: 1e6, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const s2 = snap(w2);
  results.P_workday_control = { ...brief(s2), peak: s2.tier.peak };
  w2.disposers.forEach((d) => d());
}

console.log(JSON.stringify(results, null, 2));
process.exit(0);
