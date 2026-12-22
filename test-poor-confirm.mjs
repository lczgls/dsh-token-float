import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { EventEmitter } from "node:events";
import { pathToFileURL, fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(HERE, "client.js"), "utf8");
const PEAK = Date.parse("2026-11-10T10:00:00+08:00");
const OFF = Date.parse("2026-11-10T13:00:00+08:00");
const TTL = 10 * 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
async function t(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, error });
  }
}

const realDateNow = Date.now;
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
let NOW = PEAK;
Date.now = () => NOW;

// ------------------------------------------------------------------ Host
const POOR_PATH = path.join(os.homedir(), ".dsh", "dsh-token-float", "poor-mode.json");
const hadPoorFile = fs.existsSync(POOR_PATH);
const poorBackup = hadPoorFile ? fs.readFileSync(POOR_PATH) : null;
fs.mkdirSync(path.dirname(POOR_PATH), { recursive: true });
fs.writeFileSync(POOR_PATH, JSON.stringify({ enabled: true }) + "\n");

const listeners = new Map();
const cleanups = [];
const routes = [];
let tickers = [];
let agentList = [];
let NOW0 = PEAK;
let route0;
const agents = { list: () => agentList };
const webCtx = {
  effect(fn) {
    const d = fn();
    if (typeof d === "function") cleanups.push(d);
  },
  webServer: {
    register(config) {
      routes.push(config);
      return () => {};
    }
  },
  connection: {}
};
const ctx = {
  on(name, fn) {
    let arr = listeners.get(name);
    if (!arr) {
      arr = [];
      listeners.set(name, arr);
    }
    arr.push(fn);
    return () => {};
  },
  effect(fn) {
    const d = fn();
    if (typeof d === "function") cleanups.push(d);
  },
  inject(deps, cb) {
    if (Array.isArray(deps) && deps.includes("webServer")) cb(webCtx);
  },
  get(name) {
    return name === "agents" ? agents : undefined;
  }
};
globalThis.setInterval = (fn, ms) => {
  const handle = { fn, ms, unref() {} };
  tickers.push(handle);
  return handle;
};
globalThis.clearInterval = () => {};
const tick = () => {
  for (const handle of tickers) {
    try {
      handle.fn();
    } catch {}
  }
};
function makeAgent(id, status = "idle") {
  const calls = { cancel: [], followup: [], prepend: [] };
  const agent = {
    id,
    status,
    calls,
    inbox: {
      nextTurn: [],
      nextStep: [],
      prepend(kind, message) {
        calls.prepend.push({ kind, message });
        (kind === "next-turn" ? this.nextTurn : this.nextStep).push(message);
      },
      remove() {
        return false;
      }
    },
    followup(message) {
      calls.followup.push(message);
    },
    cancel(cause, opts) {
      calls.cancel.push({ cause, opts });
    }
  };
  return agent;
}
async function emit(name, ...args) {
  const arr = listeners.get(name) || [];
  let nextCalled = 0;
  const next = () => {
    nextCalled += 1;
    return "NEXT";
  };
  const returned = [];
  for (const fn of arr) returned.push(await fn(...args, next));
  return { returned, nextCalled };
}
async function callRoute(method, suffix, body) {
  const config = routes[0];
  assert.ok(config && typeof config.handler === "function", "route was registered");
  const req = new EventEmitter();
  req.method = method;
  req.url = "/dsh-token-float-api/" + suffix;
  const res = {
    status: 0,
    headers: null,
    body: "",
    headersSent: false,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
      this.headersSent = true;
    },
    end(text) {
      this.body = String(text);
    },
    destroy() {}
  };
  const pending = config.handler(req, res);
  process.nextTick(() => {
    if (body !== undefined) req.emit("data", Buffer.from(typeof body === "string" ? body : JSON.stringify(body)));
    req.emit("end");
  });
  await pending;
  let parsed = null;
  if (res.body) {
    try {
      parsed = JSON.parse(res.body);
    } catch {}
  }
  return { status: res.status, body: parsed };
}

const hostMod = await import(pathToFileURL(path.join(HERE, "index.js")).href + "?t=" + realDateNow());
hostMod.apply(ctx);
await sleep(80);

await t("host: initial peak rejects user message", async () => {
  assert.equal(tickers.length, 1, "one enforce ticker");
  const a1 = makeAgent("s1");
  agentList = [a1];
  const r = await emit("agent/pre-step", { agent: a1, messages: [{ id: "m1" }] });
  assert.equal(r.nextCalled, 0);
  assert.deepEqual(r.returned[0], { kind: "reject" });
});

await t("host: poor-allow route validation", async () => {
  assert.equal((await callRoute("GET", "poor-allow")).status, 405);
  assert.equal((await callRoute("POST", "poor-allow", {})).status, 400);
  assert.equal((await callRoute("POST", "poor-allow", { sessionId: "   " })).status, 400);
  const ok = await callRoute("POST", "poor-allow", { sessionId: " s1 " });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ok, true);
  assert.equal(ok.body.allowed, true);
  assert.equal(ok.body.sessionId, "s1");
  assert.equal(ok.body.enabled, true);
  assert.equal(ok.body.peak, true);
  assert.equal(ok.body.expiresAt, NOW + TTL);
});

await t("host: allowed pre-step passes and enforce does not cancel", async () => {
  const a1 = agentList[0];
  const r = await emit("agent/pre-step", { agent: a1, messages: [{ id: "m2" }] });
  assert.equal(r.nextCalled, 1);
  assert.equal(r.returned[0], "NEXT");
  a1.status = "running";
  tick();
  assert.equal(a1.calls.cancel.length, 0, "enforce skipped allowed running session");
});

await t("host: turn/end releases permit; next enforce cancels", async () => {
  const a1 = agentList[0];
  emit("session/event", { id: "s1" }, { type: "turn/end" });
  tick();
  assert.equal(a1.calls.cancel.length, 1, "cancelled after release");
  assert.equal(a1.calls.cancel[0].cause.kind, "hook");
  assert.match(a1.calls.cancel[0].cause.reason, /穷鬼模式/);
  assert.equal(a1.calls.cancel[0].opts.keepInbox, true);
  a1.status = "idle";
  const r = await emit("agent/pre-step", { agent: a1, messages: [{ id: "m3" }] });
  assert.equal(r.nextCalled, 0);
  assert.deepEqual(r.returned[0], { kind: "reject" });
});

await t("host: two grants allow two turns then reject", async () => {
  const a2 = makeAgent("s2");
  agentList = [a2];
  assert.equal((await callRoute("POST", "poor-allow", { sessionId: "s2" })).status, 200);
  assert.equal((await callRoute("POST", "poor-allow", { sessionId: "s2" })).status, 200);
  let r = await emit("agent/pre-step", { agent: a2, messages: [{ id: "m4" }] });
  assert.equal(r.nextCalled, 1, "first grant");
  emit("session/event", { id: "s2" }, { type: "turn/end" });
  r = await emit("agent/pre-step", { agent: a2, messages: [{ id: "m5" }] });
  assert.equal(r.nextCalled, 1, "second grant survives first turn end");
  emit("session/event", { id: "s2" }, { type: "turn/end" });
  r = await emit("agent/pre-step", { agent: a2, messages: [{ id: "m6" }] });
  assert.equal(r.nextCalled, 0, "both credits spent");
  assert.deepEqual(r.returned[0], { kind: "reject" });
  a2.status = "idle";
});

await t("host: off-peak tick clears permits", async () => {
  const a3 = makeAgent("s3");
  agentList = [a3];
  assert.equal((await callRoute("POST", "poor-allow", { sessionId: "s3" })).status, 200);
  NOW = OFF;
  tick();
  NOW = PEAK;
  const r = await emit("agent/pre-step", { agent: a3, messages: [{ id: "m7" }] });
  assert.equal(r.nextCalled, 0);
  assert.deepEqual(r.returned[0], { kind: "reject" });
});

await t("host: poor-mode toggle routes and clearing", async () => {
  const a4 = makeAgent("s4");
  agentList = [a4];
  assert.equal((await callRoute("POST", "poor-allow", { sessionId: "s4" })).status, 200);
  assert.equal((await callRoute("POST", "poor-mode", { enabled: "yes" })).status, 400);
  const off = await callRoute("POST", "poor-mode", { enabled: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.enabled, false);
  let r = await emit("agent/pre-step", { agent: a4, messages: [{ id: "m8" }] });
  assert.equal(r.nextCalled, 1, "disabled mode passes through");
  const get = await callRoute("GET", "poor-mode");
  assert.equal(get.status, 200);
  assert.equal(get.body.enabled, false);
  assert.equal(get.body.peak, true);
  const on = await callRoute("POST", "poor-mode", { enabled: true });
  assert.equal(on.status, 200);
  assert.equal(on.body.enabled, true);
  r = await emit("agent/pre-step", { agent: a4, messages: [{ id: "m9" }] });
  assert.equal(r.nextCalled, 0, "re-enabled clear permit and rejects");
});

await t("host: allow TTL expires", async () => {
  const a5 = makeAgent("s5");
  agentList = [a5];
  NOW0 = NOW;
  assert.equal((await callRoute("POST", "poor-allow", { sessionId: "s5" })).status, 200);
  NOW = NOW0 + TTL + 1;
  const r = await emit("agent/pre-step", { agent: a5, messages: [{ id: "m10" }] });
  assert.equal(r.nextCalled, 0, "expired permit rejected");
  assert.deepEqual(r.returned[0], { kind: "reject" });
  NOW = NOW0;
});

await t("host: unknown route 404", async () => {
  assert.equal((await callRoute("GET", "nope")).status, 404);
});

for (const fn of cleanups.splice(0)) {
  try {
    fn();
  } catch {}
}
Date.now = realDateNow;
globalThis.setInterval = realSetInterval;
globalThis.clearInterval = realClearInterval;
if (hadPoorFile) fs.writeFileSync(POOR_PATH, poorBackup);
else fs.rmSync(POOR_PATH, { force: true });

// ---------------------------------------------------------------- Client
NOW = PEAK;
Date.now = () => NOW;
let fetchRoutes = new Map();
const fetchLog = [];
async function fetchStub(url, init = {}) {
  const method = String(init.method || "GET").toUpperCase();
  const key = method + " " + url;
  let body;
  try {
    body = init.body ? JSON.parse(init.body) : undefined;
  } catch {}
  fetchLog.push({ key, body });
  const handler = fetchRoutes.get(key);
  if (!handler) return { ok: false, status: 404, json: async () => ({ error: "not found" }) };
  const r = await handler(init);
  if (r && r.throw) throw r.throw;
  return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
}
fetchRoutes.set("GET /dsh-token-float-api/poor-mode", async () => ({ status: 200, body: { ok: true, enabled: true, peak: true } }));
fetchRoutes.set("GET /dsh-token-float-api/ledger", async () => ({ status: 404, body: {} }));
fetchRoutes.set("POST /dsh-token-float-api/poor-mode", async (init) => {
  const b = JSON.parse(init.body);
  return { status: 200, body: { ok: true, enabled: b.enabled, peak: true } };
});

const lsStore = new Map();
const ls = {
  getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
  setItem: (k, v) => lsStore.set(k, String(v)),
  removeItem: (k) => lsStore.delete(k)
};
function makeClientWorld() {
  const world = {
    disposers: [],
    reactCleanups: [],
    regs: new Map(),
    status: new Map(),
    sessionId: "s1",
    meter: null,
    originalCalls: []
  };
  const original = function (...args) {
    world.originalCalls.push({ self: this, args });
  };
  world.original = original;
  world.shell = { submit: original };
  const sessionCtx = { id: "s1" };
  const conversation = {
    input: {
      for() {
        return world.shell;
      }
    }
  };
  const sessions = {
    binding(id) {
      return id === "s1" ? { ctx: sessionCtx } : undefined;
    }
  };
  const binding = { props: { get sessionId() { return world.sessionId; } }, keyedHooks: { projection: () => undefined } };
  const slots = {
    inject(_name, fn) {
      return fn();
    },
    register(config, Component) {
      const key = config.name + ":" + (config.key ?? config.id ?? "");
      world.regs.set(key, { config, Component });
      if (config.name === "sidebar.footer.action" && typeof config.inject === "function") {
        world.meter = config.inject().meter;
      }
      return () => {};
    }
  };
  const documentStub = {
    documentElement: { lang: "zh-CN" },
    activeElement: null,
    getElementById: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, remove() {} }),
    head: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {}
  };
  const windowStub = {
    __ModuleLoader__: {
      load(m) {
        world.mod = m;
      }
    },
    localStorage: ls,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (id) => clearInterval(id)
  };
  const ReactStub = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useSyncExternalStore: (_subscribe, get) => get(),
    useCallback: (f) => f,
    useEffect: (fn) => {
      const d = fn();
      if (typeof d === "function") world.reactCleanups.push(d);
    },
    useRef: (v) => ({ current: v }),
    useState: (v) => [typeof v === "function" ? v() : v, () => {}],
    useMemo: (fn) => fn()
  };
  new Function("window", "document", "fetch", "require", SRC)(windowStub, documentStub, fetchStub, () => ReactStub);
  assert.ok(world.mod && world.mod.id === "dsh-token-float", "client module loaded");
  const scope = {
    get(name) {
      if (name === "conversation") return conversation;
      if (name === "sessions") return sessions;
      if (name === "slots") return slots;
      return undefined;
    },
    slots,
    effect: (fn) => {
      const d = fn();
      if (typeof d === "function") world.disposers.push(d);
    }
  };
  const ctx = {
    effect(fn) {
      const d = fn();
      if (typeof d === "function") world.disposers.push(d);
    },
    locale: { register: () => () => {}, subscribe: () => () => {}, getLocale: () => ({ active: "zh-CN" }) },
    slots,
    uiSession: {
      current: { getSnapshot: () => binding, subscribe: () => () => {} },
      sessionStatus: { getSnapshot: () => world.status, subscribe: () => () => {} }
    },
    remote: { account: { getBalance: async () => ({ ok: false }) } },
    inject(deps, cb) {
      if (Array.isArray(deps) && deps.includes("conversation")) cb(scope);
    }
  };
  const exportsObj = world.mod.factory(() => ReactStub);
  world.exportsObj = exportsObj;
  world.ctx = ctx;
  exportsObj.apply(ctx);
  assert.ok(world.meter, "sidebar meter registered");
  return world;
}
const world = makeClientWorld();
await sleep(30);

const reg = (key) => world.regs.get(key);
const overlayComp = () => reg("shell.overlay:token-float-poor-confirm").Component;
const gateComp = () => reg("conversation.input.left:token-float-poor-gate").Component;
const sidebarComp = () => reg("sidebar.footer.action:token-float").Component;
function walk(node, out = []) {
  if (node === null || node === undefined || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, out);
    return out;
  }
  out.push(node);
  if (node.children) for (const child of node.children) walk(child, out);
  return out;
}
function textOf(node) {
  if (node === null || node === undefined) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object") return (node.children || []).map(textOf).join("");
  return "";
}
const buttonsOf = (tree) => walk(tree).filter((n) => n && n.type === "button");
const alertOf = (tree) => walk(tree).find((n) => n && n.props && n.props.role === "alert");
const switchOf = (tree) => walk(tree).find((n) => n && n.props && n.props.role === "switch");
const postLog = (key) => fetchLog.filter((entry) => entry.key === key);

await t("client: slots registered", async () => {
  assert.ok(reg("sidebar.footer.action:token-float"));
  assert.ok(reg("plugins.bundle.config:dsh-token-float"));
  assert.ok(reg("conversation.input.left:token-float-poor-gate"));
  assert.ok(reg("shell.overlay:token-float-poor-confirm"));
  assert.deepEqual(world.exportsObj.inject, ["slots", "locale", "uiSession", "uiSession.sessionStatus", "remote", "remote.account"]);
});

await t("client: gate effect wraps shell.submit; off-peak passes through", async () => {
  const attach = reg("conversation.input.left:token-float-poor-gate").config.inject().attach;
  await gateComp()({ sessionId: "s1", attach });
  assert.notEqual(world.shell.submit, world.original, "submit wrapped");
  NOW = OFF;
  world.shell.submit("queue", "click", false);
  await sleep(5);
  assert.equal(world.originalCalls.length, 1);
  assert.equal(world.originalCalls[0].self, world.shell);
  assert.deepEqual(world.originalCalls[0].args, ["queue", "click", false]);
  assert.equal(overlayComp()(), null, "no dialog off-peak");
});

await t("client: peak + enabled opens dialog instead of submitting", async () => {
  NOW = PEAK;
  const before = world.originalCalls.length;
  world.shell.submit("queue", "click", false);
  await sleep(20);
  assert.equal(world.originalCalls.length, before, "not submitted yet");
  const tree = overlayComp()();
  assert.ok(tree, "dialog rendered");
  const title = walk(tree).find((n) => n.props && n.props.id === "dsh-tf-peak-title");
  assert.ok(title, "title present");
  assert.match(textOf(title), /当前为峰价时段/);
  const buttons = buttonsOf(tree);
  assert.equal(buttons.length, 2);
  assert.equal(textOf(buttons[0]), "取消");
  assert.equal(textOf(buttons[1]), "确定发送");
});

await t("client: cancel closes dialog, keeps draft, no POST or submit", async () => {
  const before = world.originalCalls.length;
  const allowsBefore = postLog("POST /dsh-token-float-api/poor-allow").length;
  const tree = overlayComp()();
  const cancel = buttonsOf(tree).find((b) => textOf(b) === "取消");
  cancel.props.onClick();
  await sleep(20);
  assert.equal(overlayComp()(), null, "closed");
  assert.equal(world.originalCalls.length, before, "still not submitted");
  assert.equal(postLog("POST /dsh-token-float-api/poor-allow").length, allowsBefore, "no allow request");
});

let allowMode = "ok";
fetchRoutes.set("POST /dsh-token-float-api/poor-allow", async (init) => {
  const b = JSON.parse(init.body);
  if (allowMode === "ok") return { status: 200, body: { ok: true, sessionId: b.sessionId, allowed: true, enabled: true, peak: true } };
  if (allowMode === "500") return { status: 500, body: { error: "boom" } };
  if (allowMode === "404") return { status: 404, body: {} };
  if (allowMode === "throw") return { throw: new Error("offline") };
  if (allowMode === "deny") return { status: 200, body: { ok: true, allowed: false } };
  return { status: 500, body: {} };
});

await t("client: confirm posts poor-allow then replays submit with same args/this", async () => {
  allowMode = "ok";
  const before = world.originalCalls.length;
  const allowsBefore = postLog("POST /dsh-token-float-api/poor-allow").length;
  world.shell.submit("queue", "click", false);
  await sleep(20);
  assert.ok(overlayComp()(), "dialog open");
  const send = buttonsOf(overlayComp()()).find((b) => textOf(b) === "确定发送");
  send.props.onClick();
  const sendingTree = overlayComp()();
  assert.ok(sendingTree, "still open while sending");
  const sendingButtons = buttonsOf(sendingTree);
  assert.ok(sendingButtons.every((b) => b.props.disabled === true), "buttons disabled while sending");
  assert.ok(sendingButtons.some((b) => textOf(b) === "正在确认…"));
  await sleep(30);
  assert.equal(overlayComp()(), null, "closed after success");
  assert.equal(world.originalCalls.length, before + 1, "submitted once");
  const last = world.originalCalls[world.originalCalls.length - 1];
  assert.equal(last.self, world.shell, "this === shell");
  assert.deepEqual(last.args, ["queue", "click", false]);
  const log = postLog("POST /dsh-token-float-api/poor-allow");
  assert.equal(log.length, allowsBefore + 1);
  assert.deepEqual(log[log.length - 1].body, { sessionId: "s1" });
});

await t("client: 500 keeps dialog open with error and does not submit", async () => {
  allowMode = "500";
  const before = world.originalCalls.length;
  world.shell.submit("queue", "enter", true);
  await sleep(20);
  const send = buttonsOf(overlayComp()()).find((b) => textOf(b) === "确定发送");
  send.props.onClick();
  await sleep(30);
  const tree = overlayComp()();
  assert.ok(tree, "dialog remains open");
  const alert = alertOf(tree);
  assert.ok(alert, "alert shown");
  assert.match(textOf(alert), /无法确认本次发送：boom/);
  assert.equal(world.originalCalls.length, before, "not submitted");
  const cancel = buttonsOf(tree).find((b) => textOf(b) === "取消");
  cancel.props.onClick();
  await sleep(10);
  assert.equal(overlayComp()(), null);
});

await t("client: 404 uses restart hint", async () => {
  allowMode = "404";
  const before = world.originalCalls.length;
  world.shell.submit("queue", "click", false);
  await sleep(20);
  buttonsOf(overlayComp()()).find((b) => textOf(b) === "确定发送").props.onClick();
  await sleep(30);
  const alert = alertOf(overlayComp()());
  assert.ok(alert);
  assert.match(textOf(alert), /Host 尚未加载新的放行接口/);
  assert.equal(world.originalCalls.length, before);
  buttonsOf(overlayComp()()).find((b) => textOf(b) === "取消").props.onClick();
  await sleep(10);
});

await t("client: network failure shows error and keeps dialog", async () => {
  allowMode = "throw";
  const before = world.originalCalls.length;
  world.shell.submit("queue", "click", false);
  await sleep(20);
  buttonsOf(overlayComp()()).find((b) => textOf(b) === "确定发送").props.onClick();
  await sleep(30);
  const tree = overlayComp()();
  assert.ok(tree);
  assert.match(textOf(alertOf(tree)), /offline/);
  assert.equal(world.originalCalls.length, before);
  buttonsOf(tree).find((b) => textOf(b) === "取消").props.onClick();
  await sleep(10);
});

await t("client: allowed:false is rejected", async () => {
  allowMode = "deny";
  const before = world.originalCalls.length;
  world.shell.submit("queue", "click", false);
  await sleep(20);
  buttonsOf(overlayComp()()).find((b) => textOf(b) === "确定发送").props.onClick();
  await sleep(30);
  const tree = overlayComp()();
  assert.ok(tree, "still open");
  assert.match(textOf(alertOf(tree)), /无法确认本次发送/);
  assert.equal(world.originalCalls.length, before);
  buttonsOf(tree).find((b) => textOf(b) === "取消").props.onClick();
  await sleep(10);
});

await t("client: submit while dialog open is ignored; confirm sends the first args", async () => {
  allowMode = "ok";
  const before = world.originalCalls.length;
  world.shell.submit("queue", "first", false);
  await sleep(20);
  world.shell.submit("queue", "second", false);
  await sleep(10);
  assert.equal(world.originalCalls.length, before, "neither sent");
  buttonsOf(overlayComp()()).find((b) => textOf(b) === "确定发送").props.onClick();
  await sleep(30);
  assert.equal(world.originalCalls.length, before + 1);
  assert.deepEqual(world.originalCalls[world.originalCalls.length - 1].args, ["queue", "first", false]);
  assert.equal(overlayComp()(), null);
});

await t("client: peak + disabled poor mode passes through", async () => {
  await world.exportsObj.apply ? null : null;
  // Turn poor mode off through the sidebar switch, then submit at peak.
  const tree0 = sidebarComp()({ meter: world.meter, wide: true });
  const sw0 = switchOf(tree0);
  assert.ok(sw0, "switch present");
  assert.equal(sw0.props["aria-checked"], true, "starts enabled");
  const stopCalls = [];
  sw0.props.onClick({ stopPropagation: () => stopCalls.push(1) });
  await sleep(30);
  assert.equal(stopCalls.length, 1, "stopPropagation called");
  const posts = postLog("POST /dsh-token-float-api/poor-mode");
  assert.deepEqual(posts[posts.length - 1].body, { enabled: false });
  const tree1 = sidebarComp()({ meter: world.meter, wide: true });
  const sw1 = switchOf(tree1);
  assert.equal(sw1.props["aria-checked"], false, "now disabled");
  assert.match(textOf(tree1), /已关闭/);
  const before = world.originalCalls.length;
  world.shell.submit("queue", "click", false);
  await sleep(20);
  assert.equal(world.originalCalls.length, before + 1, "disabled mode submits directly");
  assert.equal(overlayComp()(), null);
});

await t("client: sidebar switch turns poor mode back on", async () => {
  const tree0 = sidebarComp()({ meter: world.meter, wide: true });
  const sw0 = switchOf(tree0);
  assert.equal(sw0.props["aria-checked"], false);
  sw0.props.onClick({ stopPropagation: () => {} });
  await sleep(30);
  const posts = postLog("POST /dsh-token-float-api/poor-mode");
  assert.deepEqual(posts[posts.length - 1].body, { enabled: true });
  const tree1 = sidebarComp()({ meter: world.meter, wide: true });
  const sw1 = switchOf(tree1);
  assert.equal(sw1.props["aria-checked"], true);
  assert.match(textOf(tree1), /峰价时段 · 已暂停/);
  // And peak submit opens the dialog again.
  const before = world.originalCalls.length;
  world.shell.submit("queue", "click", false);
  await sleep(20);
  assert.equal(world.originalCalls.length, before);
  assert.ok(overlayComp()(), "dialog open again");
  buttonsOf(overlayComp()()).find((b) => textOf(b) === "取消").props.onClick();
  await sleep(10);
});

await t("client: attaching gate restores original submit on cleanup", async () => {
  const reactCleanups = world.reactCleanups.splice(0);
  for (const fn of reactCleanups) {
    try {
      fn();
    } catch {}
  }
  assert.equal(world.shell.submit, world.original, "submit restored");
});

for (const fn of world.reactCleanups.splice(0)) {
  try {
    fn();
  } catch {}
}
for (const fn of world.disposers.splice(0)) {
  try {
    fn();
  } catch {}
}
Date.now = realDateNow;

let failed = 0;
for (const r of results) {
  if (r.ok) console.log("PASS " + r.name);
  else {
    failed += 1;
    console.log("FAIL " + r.name + ": " + String((r.error && r.error.stack) || r.error));
  }
}
console.log(results.length + " tests, " + failed + " failed");
if (failed > 0) process.exitCode = 1;