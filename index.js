/**
 * Host half of the token/cost meter.
 *
 * The readout itself lives in the browser half (`client.js`): it subscribes to
 * the `tokenUsage` / `contextPressure` projections the Host already publishes
 * for the Session and renders them in the `sidebar.footer.action` slot.
 *
 * This half owns the durable daily ledger, and it is the authority for "how
 * much did today cost". The figure is replayed from the Session logs under
 * `~/.dsh/sessions/*\/*\/session.v4.jsonl.zstd` through the same price table
 * the client uses (`recalc.mjs`), so a page reload, a second tab or a stale
 * bundle can no longer inflate it:
 *
 *   GET  /dsh-token-float-api/ledger  → { ok, days: { "YYYY-MM-DD": cost }, authoritative: true }
 *   POST /dsh-token-float-api/ledger  → accepted and ignored (older clients)
 *
 * A GET also kicks a refresh of the replay (at most every 30s), so the next
 * poll answers with the recomputed day. A Host that has not been restarted yet
 * answers 404 and the client falls back to its own arithmetic.
 *
 * @module dsh-token-float
 */

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isPeakMs } from './recalc.mjs'

/** URL prefix owned by this plugin; everything under it is the ledger RPC. */
const ROUTE_PREFIX = '/dsh-token-float-api'

/** Ledger file: one small JSON document, rewritten by the replay. */
const LEDGER_PATH = join(homedir(), '.dsh', 'dsh-token-float', 'ledger.json')

/** The replay that owns the file, next to this module. */
const RECALC_PATH = fileURLToPath(new URL('./recalc.mjs', import.meta.url))

/** Do not respawn the replay more often than this. */
const RECALC_GAP_MS = 30_000

let recalcAt = 0
let recalcBusy = false

function respond(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  })
  res.end(body)
}

async function readLedger() {
  try {
    const raw = await fs.readFile(LEDGER_PATH, 'utf8')
    const parsed = JSON.parse(raw)
    const days = parsed && typeof parsed === 'object' ? parsed.days : null
    if (!days || typeof days !== 'object') return { version: 1, days: {} }
    return { version: 1, days }
  } catch {
    // Missing or corrupt file: start clean rather than failing the route.
    return { version: 1, days: {} }
  }
}

/**
 * Ask the replay to refresh today (and yesterday) in the background. The
 * process is detached from the request: a GET never waits for a 2s replay of
 * every Session log.
 */
function kickRecalc() {
  if (recalcBusy || Date.now() - recalcAt < RECALC_GAP_MS) return
  recalcAt = Date.now()
  recalcBusy = true
  try {
    const child = spawn(process.execPath, [RECALC_PATH, '--days', '2', '--quiet'], { stdio: 'ignore' })
    const done = () => { recalcBusy = false }
    child.on('exit', done)
    child.on('error', done)
    child.unref()
  } catch {
    recalcBusy = false
  }
}

/**
 * Poor mode: run the model only in DeepSeek's off-peak window.
 *
 * The Host is the authority. While the switch is on and Beijing time is inside
 * a peak window (weekdays 09:00-12:00 / 14:00-18:00, holidays excluded, see
 * `isPeakMs` in recalc.mjs), every `agent/pre-step` is rejected and the user
 * messages that step claimed are parked in memory; a running driver is
 * cancelled at the turn boundary. At off-peak (or once the switch is turned
 * off) the parked messages are put back into the inbox and the driver is
 * woken, and a turn cancelled mid-work gets one continuation message.
 *
 * State lives in `~/.dsh/dsh-token-float/poor-mode.json`:
 *   GET  /dsh-token-float-api/poor-mode            → { ok, enabled, peak }
 *   POST /dsh-token-float-api/poor-mode { enabled } → persists the switch
 *
 * A send confirmed in the client's peak-hours dialog asks for a one-shot permit
 * first (`POST /dsh-token-float-api/poor-allow { sessionId }`). The permit lets
 * that Session through `agent/pre-step` and stops `poorEnforce` from cancelling
 * it; it is released when the turn ends.
 */
const POOR_PATH = join(homedir(), '.dsh', 'dsh-token-float', 'poor-mode.json')
const POOR_TICK_MS = 10_000
const POOR_CANCEL_REASON = '穷鬼模式：DeepSeek API 峰价时段，已自动暂停运行'
const POOR_CONTINUE_TEXT = '（穷鬼模式：现在已进入谷价时段，之前的工作在峰价时段被自动暂停。请从中断处继续刚才的工作，不要重复已完成的部分。）'
/** A confirmed peak send stays usable for this long and may queue this many times. */
const POOR_ALLOW_TTL_MS = 10 * 60_000
const POOR_ALLOW_MAX_CREDITS = 20

const poor = {
  enabled: false,
  ctx: null,
  disposed: false,
  parked: new Map(),
  continueIds: new Set(),
  allow: new Map(),
  timer: null
}

function poorWarn(text) {
  try {
    console.warn('[dsh-token-float] poor-mode: ' + text)
  } catch {}
}

function poorAgents() {
  try {
    return poor.ctx ? poor.ctx.get('agents') : undefined
  } catch {
    return undefined
  }
}

function poorUserMessage(text) {
  return { id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } }
}

async function readPoorConfig() {
  try {
    const parsed = JSON.parse(await fs.readFile(POOR_PATH, 'utf8'))
    return parsed !== null && typeof parsed === 'object' && parsed.enabled === true
  } catch {
    return false
  }
}

async function writePoorConfig(enabled) {
  await fs.mkdir(dirname(POOR_PATH), { recursive: true })
  await fs.writeFile(POOR_PATH, JSON.stringify({ enabled: enabled === true, updatedAt: Date.now() }, null, 2) + '\n', 'utf8')
}

/** One-shot permits for sends the user explicitly confirmed at peak hours. */
function poorTouchAllow(id) {
  const entry = poor.allow.get(id)
  if (!entry) return undefined
  const now = Date.now()
  if (!Number.isFinite(entry.expiresAt) || entry.expiresAt <= now) {
    poor.allow.delete(id)
    return undefined
  }
  entry.expiresAt = now + POOR_ALLOW_TTL_MS
  return entry
}

function poorGrantAllow(id) {
  const now = Date.now()
  const entry = poorTouchAllow(id) || { credits: 0, inTurn: false, expiresAt: now + POOR_ALLOW_TTL_MS }
  entry.credits = Math.min(POOR_ALLOW_MAX_CREDITS, entry.credits + 1)
  entry.expiresAt = now + POOR_ALLOW_TTL_MS
  poor.allow.set(id, entry)
  return entry
}

function poorConsumeAllow(id, hasMessages) {
  const entry = poorTouchAllow(id)
  if (!entry) return false
  if (!entry.inTurn) {
    if (entry.credits <= 0) return false
    entry.inTurn = true
  }
  if (hasMessages && entry.credits > 0) entry.credits -= 1
  return true
}

function poorReleaseAllow(id) {
  const entry = poor.allow.get(id)
  if (!entry) return
  entry.inTurn = false
  if (entry.credits <= 0) poor.allow.delete(id)
}

function readJsonBody(req, limit = 4096) {
  return new Promise((resolve) => {
    let size = 0
    let done = false
    const chunks = []
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        try { req.destroy() } catch {}
        finish(null)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        finish(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'))
      } catch {
        finish(null)
      }
    })
    req.on('error', () => finish(null))
  })
}

function poorInboxHas(agent, id) {
  try {
    const inbox = agent.inbox
    if (!inbox) return false
    const lists = [inbox.nextTurn || [], inbox.nextStep || []]
    return lists.some((list) => list.some((message) => message && message.id === id))
  } catch {
    return false
  }
}

function poorInboxHasAny(agent) {
  try {
    const inbox = agent.inbox
    if (!inbox) return false
    return (inbox.nextTurn && inbox.nextTurn.length > 0) || (inbox.nextStep && inbox.nextStep.length > 0)
  } catch {
    return false
  }
}

function poorPark(agentId, messages) {
  for (const message of messages || []) {
    if (!message || !message.id) continue
    let map = poor.parked.get(agentId)
    if (!map) {
      map = new Map()
      poor.parked.set(agentId, map)
    }
    map.set(message.id, message)
  }
}

function poorRestoreParked(agent) {
  const map = poor.parked.get(agent.id)
  if (!map) return 0
  poor.parked.delete(agent.id)
  let restored = 0
  for (const message of [...map.values()].reverse()) {
    try {
      if (poorInboxHas(agent, message.id)) continue
      agent.inbox.prepend('next-turn', message)
      restored += 1
    } catch (error) {
      poorWarn('restore failed: ' + String(error))
    }
  }
  return restored
}

function poorWakeHead(agent) {
  try {
    const inbox = agent.inbox
    if (!inbox) return
    const first = (inbox.nextTurn && inbox.nextTurn[0]) || (inbox.nextStep && inbox.nextStep[0])
    if (!first) return
    if (inbox.remove(first.id)) agent.followup(first)
  } catch (error) {
    poorWarn('wake failed: ' + String(error))
  }
}

function poorResume() {
  const agents = poorAgents()
  if (!agents || typeof agents.list !== 'function') return
  let list
  try {
    list = agents.list()
  } catch {
    return
  }
  for (const agent of list) {
    if (!agent || !agent.id) continue
    const paused = poor.continueIds.has(agent.id)
    const hadParked = poor.parked.has(agent.id)
    if (agent.status === 'running') {
      // Already working again: drop a stale pause flag and hand back any input.
      poor.continueIds.delete(agent.id)
      poorRestoreParked(agent)
      continue
    }
    const restored = poorRestoreParked(agent)
    if (paused) {
      poor.continueIds.delete(agent.id)
      if (restored > 0 || poorInboxHasAny(agent)) {
        poorWakeHead(agent)
        continue
      }
      try {
        agent.followup(poorUserMessage(POOR_CONTINUE_TEXT))
      } catch (error) {
        poorWarn('continue failed: ' + String(error))
      }
      continue
    }
    // A message we parked may have been returned to the inbox by an aborted
    // turn instead of by poorRestoreParked; wake the head of the queue so it
    // is not left sitting there with no driver running.
    if (restored > 0 || (hadParked && poorInboxHasAny(agent))) poorWakeHead(agent)
  }
}

function poorEnforce() {
  if (poor.disposed) return
  const peak = isPeakMs(Date.now())
  if (!poor.enabled || !peak) {
    poor.allow.clear()
    poorResume()
    return
  }
  const agents = poorAgents()
  if (!agents || typeof agents.list !== 'function') return
  let list
  try {
    list = agents.list()
  } catch {
    return
  }
  for (const agent of list) {
    if (!agent || agent.status !== 'running') continue
    // A send the user confirmed at peak keeps its Session running until the
    // turn ends; Enforce must not cancel it out from under the model.
    if (poorTouchAllow(agent.id)) continue
    try {
      agent.cancel({ kind: 'hook', reason: POOR_CANCEL_REASON }, { keepInbox: true })
      poor.continueIds.add(agent.id)
    } catch (error) {
      poorWarn('cancel failed: ' + String(error))
    }
  }
}

async function poorPreStep(payload, next) {
  if (poor.disposed || !poor.enabled || !isPeakMs(Date.now())) return next()
  const agent = payload && payload.agent
  const messages = payload && Array.isArray(payload.messages) ? payload.messages : []
  // Confirmed at peak in the composer dialog: let this run through.
  if (agent && agent.id && poorConsumeAllow(agent.id, messages.length > 0)) return next()
  if (agent && agent.id) {
    poorPark(agent.id, messages)
    // A turn rejected on its own first step has the user's message parked;
    // a step rejected mid-work has no claimed input and needs a continuation.
    if (messages.length === 0) poor.continueIds.add(agent.id)
  }
  // Rejecting ends the turn as "blocked" (turn() returns false, the driver
  // stops) before any model request is made; no cancel is needed here.
  return { kind: 'reject' }
}

function poorOnStatus(payload) {
  if (poor.disposed) return
  const agent = payload && payload.agent
  if (!agent || !agent.id || payload.status !== 'idle') return
  // While peak is in force the turn stays parked; the next off-peak tick resumes it.
  if (poor.enabled && isPeakMs(Date.now())) return
  const hadParked = poor.parked.has(agent.id)
  const restored = poorRestoreParked(agent)
  const paused = poor.continueIds.has(agent.id)
  if (paused) {
    poor.continueIds.delete(agent.id)
    if (restored > 0 || poorInboxHasAny(agent)) {
      poorWakeHead(agent)
      return
    }
    try {
      agent.followup(poorUserMessage(POOR_CONTINUE_TEXT))
    } catch (error) {
      poorWarn('continue failed: ' + String(error))
    }
    return
  }
  if (restored > 0 || (hadParked && poorInboxHasAny(agent))) poorWakeHead(agent)
}

function poorOnSessionEvent(session, event) {
  if (poor.disposed || !event || event.type !== 'turn/end') return
  const id = session && session.id
  if (id) poorReleaseAllow(id)
}

function setPoorEnabled(enabled) {
  poor.enabled = enabled === true
  if (!poor.enabled) poor.allow.clear()
  try {
    poorEnforce()
  } catch (error) {
    poorWarn('enforce failed: ' + String(error))
  }
}

function installPoorMode(ctx) {
  poor.ctx = ctx
  poor.disposed = false
  ctx.on('agent/pre-step', poorPreStep, { prepend: true })
  ctx.on('agent/status', poorOnStatus)
  ctx.on('session/event', poorOnSessionEvent)
  poor.timer = setInterval(() => {
    try {
      poorEnforce()
    } catch (error) {
      poorWarn('tick failed: ' + String(error))
    }
  }, POOR_TICK_MS)
  if (poor.timer && typeof poor.timer.unref === 'function') poor.timer.unref()
  ctx.effect(() => () => {
    poor.disposed = true
    if (poor.timer) clearInterval(poor.timer)
    poor.timer = null
    poor.parked.clear()
    poor.continueIds.clear()
    poor.allow.clear()
  }, 'dsh-token-float: poor mode lifetime')
  readPoorConfig()
    .then((enabled) => {
      if (poor.disposed) return
      poor.enabled = enabled
      poorEnforce()
    })
    .catch(() => {})
}

/** The Loader row the client-module scan needs; the ledger route hangs off it. */
export function apply(ctx) {
  installPoorMode(ctx)
  ctx.inject(['connection', 'webServer'], (webCtx) => {
    webCtx.effect(() => {
      const dispose = webCtx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: async (req, res) => {
          let method = ''
          try {
            // DSH 0.2.x exposed an explicit hop check; 0.3+ moved admission into
            // webServer.register (default policy is `required`), so the guard is
            // only called when the service still provides it.
            const rejection = typeof webCtx.connection?.requestRejection === 'function'
              ? webCtx.connection.requestRejection(req)
              : undefined
            if (rejection !== undefined) {
              respond(res, rejection, { error: rejection === 401 ? 'authentication required' : 'request rejected' })
              return
            }
            const url = new URL(req.url || '/', 'http://localhost')
            method = url.pathname.slice(ROUTE_PREFIX.length).replace(/^\/+/, '')
            if (method === 'poor-mode') {
              if (req.method === 'GET') {
                respond(res, 200, { ok: true, enabled: poor.enabled, peak: isPeakMs(Date.now()) })
                return
              }
              if (req.method !== 'POST') {
                respond(res, 405, { error: 'poor-mode accepts GET or POST' })
                return
              }
              const enabled = await readJsonBody(req)
              if (!enabled || typeof enabled !== 'object' || typeof enabled.enabled !== 'boolean') {
                respond(res, 400, { error: 'expected { "enabled": boolean }' })
                return
              }
              await writePoorConfig(enabled.enabled)
              setPoorEnabled(enabled.enabled)
              respond(res, 200, { ok: true, enabled: poor.enabled, peak: isPeakMs(Date.now()) })
              return
            }
            if (method === 'poor-allow') {
              if (req.method !== 'POST') {
                respond(res, 405, { error: 'poor-allow accepts POST' })
                return
              }
              const body = await readJsonBody(req)
              const sessionId = body && typeof body === 'object' && typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
              if (!sessionId) {
                respond(res, 400, { error: 'expected { "sessionId": string }' })
                return
              }
              const entry = poorGrantAllow(sessionId)
              respond(res, 200, {
                ok: true,
                sessionId,
                allowed: true,
                expiresAt: entry.expiresAt,
                enabled: poor.enabled,
                peak: isPeakMs(Date.now())
              })
              return
            }
            if (method !== 'ledger') {
              respond(res, 404, { error: 'not found' })
              return
            }
            if (req.method === 'GET') {
              kickRecalc()
              const ledger = await readLedger()
              respond(res, 200, { ok: true, days: ledger.days, authoritative: true })
              return
            }
            if (req.method !== 'POST') {
              respond(res, 405, { error: 'ledger accepts GET or POST' })
              return
            }
            // Older clients still post their own arithmetic. Accept the flush so
            // they stay quiet, but never let it define the figure: the replay owns
            // the file. Drain the body so the connection can be reused.
            req.resume()
            const ledger = await readLedger()
            respond(res, 200, { ok: true, days: ledger.days, authoritative: true })
          } catch (error) {
            const status = (error && error.status) || 500
            if (status === 500) console.warn('[dsh-token-float] ledger ' + (method || 'unknown') + ' failed: ' + String((error && error.stack) || error))
            if (res.headersSent) {
              res.destroy(error)
              return
            }
            respond(res, status, { error: status === 500 ? 'internal error' : String((error && error.message) || error) })
          }
        }
      })
      return () => dispose()
    }, 'dsh-token-float: ledger route')
  })
}

export const name = 'token-float'
