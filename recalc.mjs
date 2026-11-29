#!/usr/bin/env node
/**
 * Daily spend recomputed from the Session logs.
 *
 * The browser cannot be trusted with the durable ledger: several tabs (and
 * several page loads) each see the same Session from a different starting
 * point, so every one of them books "growth since I mounted" and the Host used
 * to keep the largest of those figures. That is how "today" drifted to 12 when
 * the real spend was 1.6.
 *
 * The Session logs are the ground truth: every `assistant/message` record
 * carries the usage it was billed for. Summing those at the official
 * peak/off-peak table gives the day's real cost, independent of tabs, reloads
 * and page lifetimes. This module is used by the Host route (on demand) and by
 * the CLI (cron fallback):
 *
 *   node recalc.mjs --days 2            # rewrite the last two days
 *   node recalc.mjs --days 30 --dry     # look, do not write
 *   node recalc.mjs --loop --interval 60
 *
 * Only days with at least one logged request are written, except today, which
 * is always written (a quiet day really is zero).
 */

import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'

const SESSIONS_ROOT = join(homedir(), '.dsh', 'sessions')
export const LEDGER_PATH = join(homedir(), '.dsh', 'dsh-token-float', 'ledger.json')

const BEIJING_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** Same CNY table the sidebar uses: 元 per million tokens, per tier. */
export const PRICES = {
  flash: { peak: { hit: 0.04, miss: 2, out: 8 }, off: { hit: 0.02, miss: 1, out: 4 } },
  pro: { peak: { hit: 0.3, miss: 9, out: 27 }, off: { hit: 0.15, miss: 4.5, out: 13.5 } }
}

const pad2 = (value) => (value < 10 ? '0' : '') + value

/** Beijing calendar day, `YYYY-MM-DD`. The ledger is keyed by this. */
export function beijingDay(ms) {
  const date = new Date(ms + BEIJING_MS)
  return date.getUTCFullYear() + '-' + pad2(date.getUTCMonth() + 1) + '-' + pad2(date.getUTCDate())
}

export function dayStartMs(day) {
  return Date.parse(day + 'T00:00:00+08:00')
}

/** Peak window: Beijing weekdays 09:00-12:00 and 14:00-18:00. */
export function isPeakMs(ms) {
  const date = new Date(ms + BEIJING_MS)
  const weekday = date.getUTCDay()
  if (weekday === 0 || weekday === 6) return false
  const minute = date.getUTCHours() * 60 + date.getUTCMinutes()
  return (minute >= 540 && minute < 720) || (minute >= 840 && minute < 1080)
}

export function modelKind(model) {
  return String(model ?? '').toLowerCase().includes('pro') ? 'pro' : 'flash'
}

/**
 * `inputTokens` counts every prompt token; `cacheReadTokens` is the part that
 * hit the cache. The remainder is billed at the miss price, and cache writes
 * are billed like misses (same as the sidebar's `priceAt`).
 */
export function usageOf(record) {
  const usage = record && record.data && record.data.usage
  if (!usage) return null
  const input = Number(usage.inputTokens) || 0
  const cacheRead = Number(usage.cacheReadTokens) || 0
  return {
    miss: Math.max(0, input - cacheRead),
    hit: cacheRead,
    write: Number(usage.cacheWriteTokens) || 0,
    out: Number(usage.outputTokens) || 0
  }
}

export function costOfUsage(usage, peak, kind) {
  const price = (PRICES[kind] ?? PRICES.flash)[peak ? 'peak' : 'off']
  const amount =
    usage.miss * price.miss + usage.write * price.miss + usage.hit * price.hit + usage.out * price.out
  return amount / 1e6
}

/** Session log files touched since `sinceMs`; untouched ones cannot hold new usage. */
async function* sessionLogs(sinceMs) {
  let workspaces
  try {
    workspaces = await fs.readdir(SESSIONS_ROOT)
  } catch {
    return
  }
  for (const workspace of workspaces) {
    let sessions
    try {
      sessions = await fs.readdir(join(SESSIONS_ROOT, workspace))
    } catch {
      continue
    }
    for (const session of sessions) {
      const file = join(SESSIONS_ROOT, workspace, session, 'session.v4.jsonl.zstd')
      try {
        const stat = await fs.stat(file)
        if (stat.mtimeMs >= sinceMs) yield file
      } catch {
        // Not a session directory (or already removed): skip it.
      }
    }
  }
}

/** zstd frame magic; dsh appends a whole frame per write. */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

/**
 * A dsh session log is a concatenation of independent zstd frames (one per
 * append). Node's zstd stream decodes only the first frame and then fails on
 * the next one ("Unknown frame descriptor"), so frames are located by magic and
 * decoded one at a time.
 */
function decodeFrames(buffer) {
  const offsets = []
  let cursor = 0
  for (;;) {
    const at = buffer.indexOf(ZSTD_MAGIC, cursor)
    if (at < 0) break
    offsets.push(at)
    cursor = at + ZSTD_MAGIC.length
  }
  const parts = []
  let failed = 0
  for (let index = 0; index < offsets.length; index += 1) {
    const end = index + 1 < offsets.length ? offsets[index + 1] : buffer.length
    try {
      parts.push(zstdDecompressSync(buffer.subarray(offsets[index], end)))
    } catch {
      // A magic byte sequence inside a frame body (或半帧): skip this fragment.
      failed += 1
    }
  }
  return { parts, failed }
}

async function scanFile(file, totals, sinceMs) {
  const buffer = await fs.readFile(file)
  const { parts, failed } = decodeFrames(buffer)
  for (const part of parts) {
    for (const line of part.toString('utf8').split('\n')) {
      // Cheap pre-filter: JSON.parse on every tool frame costs far more than this.
      if (!line.includes('"assistant/message"')) continue
      let record
      try {
        record = JSON.parse(line)
      } catch {
        continue
      }
      if (!record || record.type !== 'assistant/message') continue
      const time = Number(record.time)
      if (!Number.isFinite(time) || time < sinceMs) continue
      const cell = totals.get(beijingDay(time))
      if (!cell) continue
      const usage = usageOf(record)
      if (!usage) continue
      const source = record.data && record.data.message && record.data.message.source
      cell.cost += costOfUsage(usage, isPeakMs(time), modelKind(source && source.model))
      cell.records += 1
    }
  }
  return failed
}

/**
 * Recompute the last `days` Beijing days. Returns only days that have a
 * logged request, plus today unconditionally (an empty today is a real zero).
 */
export async function computeDays({ days = 2, sinceMs } = {}) {
  const now = Date.now()
  const wanted = []
  for (let index = 0; index < Math.max(1, days); index += 1) wanted.push(beijingDay(now - index * DAY_MS))
  const totals = new Map(wanted.map((day) => [day, { cost: 0, records: 0 }]))
  const from = sinceMs ?? dayStartMs(wanted[wanted.length - 1])
  let scanned = 0
  for await (const file of sessionLogs(from)) {
    try {
      await scanFile(file, totals, from)
      scanned += 1
    } catch {
      // A half-written or corrupt log must not blank the ledger.
    }
  }
  const today = beijingDay(now)
  const result = {}
  let records = 0
  for (const [day, cell] of totals) {
    records += cell.records
    if (cell.records > 0 || day === today) result[day] = Math.round(cell.cost * 1e6) / 1e6
  }
  return { days: result, scanned, records }
}

/**
 * Overwrite the given days in the ledger (never a max), keeping the rest and a
 * sorted key order. Atomic: a reader never sees a half-written file.
 */
export async function mergeInto(file, days) {
  let ledger = { version: 1, days: {} }
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'))
    if (parsed && typeof parsed === 'object' && parsed.days && typeof parsed.days === 'object') {
      ledger = { version: 1, days: { ...parsed.days } }
    }
  } catch {
    // Missing or corrupt: rebuild from the logs only.
  }
  for (const [day, cost] of Object.entries(days)) ledger.days[day] = cost
  const sorted = {}
  for (const key of Object.keys(ledger.days).sort()) sorted[key] = ledger.days[key]
  await fs.mkdir(dirname(file), { recursive: true })
  const tmp = file + '.recalc.tmp'
  await fs.writeFile(tmp, JSON.stringify({ version: 1, days: sorted }, null, 2), 'utf8')
  await fs.rename(tmp, file)
  return sorted
}

async function main() {
  const args = process.argv.slice(2)
  const valueOf = (name, fallback) => {
    const index = args.indexOf('--' + name)
    return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback
  }
  const days = Math.max(1, Number(valueOf('days', 2)) || 2)
  const interval = Math.max(5, Number(valueOf('interval', 60)) || 60) * 1000
  const dry = args.includes('--dry')
  const loop = args.includes('--loop')
  const quiet = args.includes('--quiet')
  const file = valueOf('file', LEDGER_PATH)

  const run = async () => {
    const { days: values, scanned, records } = await computeDays({ days })
    const written = dry ? values : await mergeInto(file, values)
    if (!quiet) {
      console.log(
        new Date().toISOString() + ' ' + JSON.stringify({ scanned, records, computed: values, ledger: written })
      )
    }
  }

  await run()
  if (loop) {
    const again = () => {
      run()
        .catch((error) => console.error(new Date().toISOString(), String((error && error.stack) || error)))
        .finally(() => setTimeout(again, interval))
    }
    setTimeout(again, interval)
    console.log(new Date().toISOString() + ' recalc loop every ' + interval / 1000 + 's')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(String((error && error.stack) || error))
    process.exit(1)
  })
}
