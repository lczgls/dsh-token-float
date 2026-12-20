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
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

/** The Loader row the client-module scan needs; the ledger route hangs off it. */
export function apply(ctx) {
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
