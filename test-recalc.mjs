
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { usageOf, isPeakMs, costOfUsage, modelKind, WORKDAY_HOLIDAYS, beijingDay, dayStartMs } from "./recalc.mjs";

const at = (s) => Date.parse(s);

// DSH's four usage buckets are disjoint: inputTokens is the uncached miss count,
// cacheReadTokens is reported separately and must not be subtracted again.
{
  const record = { data: { usage: { inputTokens: 1e6, cacheReadTokens: 4e6, cacheWriteTokens: 0, outputTokens: 3e6 } } };
  assert.deepEqual(usageOf(record), { miss: 1e6, hit: 4e6, write: 0, out: 3e6 });
  assert.equal(usageOf({ data: {} }), null);
}

// Official peak windows: Beijing weekdays 09:00-12:00 and 14:00-18:00, but not on
// Chinese statutory holidays; weekends (including make-up workdays) are off-peak.
{
  assert.equal(isPeakMs(at("2026-12-21T10:00:00+08:00")), true);  // Monday
  assert.equal(isPeakMs(at("2026-12-21T11:59:59+08:00")), true);
  assert.equal(isPeakMs(at("2026-12-21T12:00:00+08:00")), false);
  assert.equal(isPeakMs(at("2026-12-21T14:00:00+08:00")), true);
  assert.equal(isPeakMs(at("2026-12-21T18:00:00+08:00")), false);
  assert.equal(isPeakMs(at("2026-12-19T10:00:00+08:00")), false); // Saturday
  assert.equal(isPeakMs(at("2026-10-10T10:00:00+08:00")), false); // make-up Saturday still weekend
  assert.equal(isPeakMs(at("2027-01-01T10:00:00+08:00")), false); // Friday, New Year's Day
  assert.equal(isPeakMs(at("2027-10-01T14:30:00+08:00")), false); // National Day
  assert.ok(WORKDAY_HOLIDAYS.has("2026-10-01") && WORKDAY_HOLIDAYS.has("2027-01-01"));
}

// Cost table matches the official CNY sheet (per million tokens).
{
  const miss = (peak, kind) => costOfUsage({ miss: 1e6, hit: 0, write: 0, out: 0 }, peak, kind);
  const hit = (peak, kind) => costOfUsage({ miss: 0, hit: 1e6, write: 0, out: 0 }, peak, kind);
  const out = (peak, kind) => costOfUsage({ miss: 0, hit: 0, write: 0, out: 1e6 }, peak, kind);
  assert.equal(miss(true, "flash"), 2);
  assert.equal(miss(false, "flash"), 1);
  assert.equal(hit(true, "flash"), 0.04);
  assert.equal(hit(false, "flash"), 0.02);
  assert.equal(out(true, "flash"), 8);
  assert.equal(out(false, "flash"), 4);
  assert.equal(miss(true, "pro"), 9);
  assert.equal(miss(false, "pro"), 4.5);
  assert.equal(hit(true, "pro"), 0.3);
  assert.equal(hit(false, "pro"), 0.15);
  assert.equal(out(true, "pro"), 27);
  assert.equal(out(false, "pro"), 13.5);
  assert.equal(modelKind("deepseek-v4-pro"), "pro");
  assert.equal(modelKind("deepseek-flash"), "flash");
}

// Beijing day boundaries and --since helpers.
{
  assert.equal(beijingDay(at("2026-12-21T00:00:00+08:00")), "2026-12-21");
  assert.equal(beijingDay(at("2026-12-20T23:59:59+08:00")), "2026-12-20");
  assert.equal(dayStartMs("2026-11-03"), at("2026-11-03T00:00:00+08:00"));
}

console.log("test-recalc: all assertions passed");