import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pauseMessage, pausedBy, readUsage, recordUsage } from "../src/usage.ts";
import { temp } from "./helpers.ts";

const NOW = Date.parse("2026-12-15T08:00:00Z");
const IN_AN_HOUR = NOW / 1000 + 3600;
const IN_TWO_DAYS = NOW / 1000 + 48 * 3600;
const window = (utilization: number | null, resetsAt: number | null, status: "allowed" | "allowed_warning" | "rejected" = "allowed") => ({ utilization, resetsAt, status });
const five = (...w: Parameters<typeof window>) => ({ five_hour: window(...w) });

test("below the threshold, the run goes on", () => {
  assert.equal(pausedBy(five(0.79, IN_AN_HOUR, "allowed_warning"), 0.8, NOW), null);
});

test("at or above the threshold with a reset still ahead, the run pauses with the message", () => {
  assert.equal(pausedBy(five(0.8, IN_AN_HOUR), 0.8, NOW), "paused: usage five_hour at 80%, resets 2026-12-15T09:00:00.000Z");
  assert.equal(pausedBy(five(0.934, IN_AN_HOUR), 0.8, NOW), "paused: usage five_hour at 93%, resets 2026-12-15T09:00:00.000Z");
});

test("above the threshold with the reset passed, the run goes on", () => {
  assert.equal(pausedBy(five(0.95, NOW / 1000 - 1), 0.8, NOW), null);
  assert.equal(pausedBy(five(0.95, NOW / 1000), 0.8, NOW), null);
});

test("any window past the threshold pauses the run, until the latest reset of those that are", () => {
  const week = "paused: usage seven_day at 81%, resets 2026-12-17T08:00:00.000Z";
  assert.equal(pausedBy({ five_hour: window(0.2, IN_AN_HOUR), seven_day: window(0.81, IN_TWO_DAYS) }, 0.8, NOW), week);
  assert.equal(pausedBy({ five_hour: window(0.99, IN_AN_HOUR), seven_day: window(0.81, IN_TWO_DAYS) }, 0.8, NOW), week);
  assert.equal(pausedBy({ seven_day: window(0.81, IN_TWO_DAYS), five_hour: window(0.99, IN_AN_HOUR) }, 0.8, NOW), week);
  assert.match(String(pausedBy({ five_hour: window(0.9, IN_AN_HOUR), seven_day: window(0.5, IN_TWO_DAYS) }, 0.8, NOW)), /five_hour at 90%/);
  assert.match(String(pausedBy({ five_hour: window(0.9, IN_AN_HOUR), seven_day: window(0.99, NOW / 1000 - 1) }, 0.8, NOW)), /five_hour at 90%/);
});

test("a refusal, or a warning without a number, pauses until the reset", () => {
  assert.equal(pausedBy(five(null, IN_AN_HOUR, "allowed_warning"), 1, NOW), "paused: usage five_hour at ?%, resets 2026-12-15T09:00:00.000Z");
  for (const utilization of [null, 0.1]) {
    assert.match(String(pausedBy(five(utilization, IN_AN_HOUR, "rejected"), 0.8, NOW)), /^paused: /);
    assert.equal(pausedBy(five(utilization, NOW / 1000, "rejected"), 0.8, NOW), null);
  }
});

test("the pause message marks what is not known", () => {
  assert.equal(pauseMessage("?", null), "paused: usage ? at ?%, resets ?");
  assert.equal(pauseMessage("five_hour", window(null, null, "rejected")), "paused: usage five_hour at ?%, resets ?");
});

test("no record, or a record without the numbers, runs", () => {
  assert.equal(pausedBy(null, 0.8, NOW), null);
  assert.equal(pausedBy({}, 0.8, NOW), null);
  assert.equal(pausedBy(five(null, IN_AN_HOUR), 0.8, NOW), null);
  assert.equal(pausedBy(five(0.9, null), 0.8, NOW), null);
});

test("a real event's windows are stored, and one of them past the threshold pauses the run", async (t) => {
  const dir = join(temp(t), ".zunft", "state");
  assert.equal(await readUsage(dir), null);
  const real = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/streams/round.jsonl"), "utf8").split("\n").find((l) => l.includes("unifiedWindows"))!).rate_limit_info;
  recordUsage(dir, real);
  assert.deepEqual(await readUsage(dir), { five_hour: window(0.51, 1797000000), seven_day: window(0.22, 1797789600) });
  const at = 1797000000_000 - 1;
  assert.equal(pausedBy(await readUsage(dir), 0.8, at), null);
  assert.match(String(pausedBy(await readUsage(dir), 0.5, at)), /^paused: usage five_hour at 51%/);
});

test("the named window takes the event's own status, number and reset before the undocumented ones", async (t) => {
  const dir = temp(t);
  recordUsage(dir, { status: "rejected", rateLimitType: "five_hour", utilization: 1, resetsAt: 5, unifiedWindows: { five_hour: window(0.9, 4) } });
  assert.deepEqual(await readUsage(dir), five(1, 5, "rejected"));
  recordUsage(dir, { status: "allowed", rateLimitType: "five_hour", unifiedWindows: { five_hour: window(0.1, 9) } });
  assert.deepEqual(await readUsage(dir), five(0.1, 9));
  assert.deepEqual(recordUsage(dir, { status: "allowed_warning", rateLimitType: "seven_day" }), ["seven_day", window(null, null, "allowed_warning")]);
  assert.deepEqual(recordUsage(dir, { status: "rejected" }), ["?", window(null, null, "rejected")]);
});

test("an event for one window leaves the others as they were, so it cannot hide one past the threshold", async (t) => {
  const dir = temp(t);
  recordUsage(dir, { status: "allowed_warning", rateLimitType: "seven_day", utilization: 0.9, resetsAt: IN_TWO_DAYS });
  recordUsage(dir, { status: "allowed", rateLimitType: "five_hour", utilization: 0.1, resetsAt: IN_AN_HOUR });
  assert.match(String(pausedBy(await readUsage(dir), 0.8, NOW)), /^paused: usage seven_day at 90%/);
  recordUsage(dir, { status: "allowed", rateLimitType: "seven_day", utilization: 0, resetsAt: IN_TWO_DAYS });
  assert.equal(pausedBy(await readUsage(dir), 0.8, NOW), null, "a newer number for the same window counts");
});

test("malformed windows are dropped, and malformed numbers read as missing", async (t) => {
  const dir = temp(t);
  const odd = { a: null, b: 3, c: { utilization: "0.9", resetsAt: "soon", status: "fine" }, d: { utilization: 0.4, resetsAt: 7, status: "rejected", later: 1 }, e: window(0.8, 8, "allowed_warning") };
  recordUsage(dir, { status: "allowed", rateLimitType: "five_hour", unifiedWindows: odd });
  assert.deepEqual(await readUsage(dir), { c: window(null, null), d: window(0.4, 7, "rejected"), e: window(0.8, 8, "allowed_warning"), ...five(null, null) });
  for (const unifiedWindows of [null, 7, "x"]) recordUsage(dir, { status: "allowed", rateLimitType: "five_hour", unifiedWindows });
  assert.deepEqual(Object.keys((await readUsage(dir))!).sort(), ["c", "d", "e", "five_hour"]);
});

test("a record that does not parse is no record, and the next event replaces it", async (t) => {
  const dir = temp(t);
  for (const bad of ["{", JSON.stringify({ rateLimitType: "five_hour", utilization: 0.9, resetsAt: 1, status: "allowed" })]) {
    writeFileSync(join(dir, "usage.json"), bad);
    assert.equal(await readUsage(dir), null);
    recordUsage(dir, { status: "allowed", rateLimitType: "five_hour", utilization: 0.1, resetsAt: 2 });
    assert.deepEqual(await readUsage(dir), five(0.1, 2));
  }
  assert.deepEqual(readdirSync(dir), ["usage.json"], "no temp file left");
});
