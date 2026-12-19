import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pauseMessage, pausedBy, readUsage, recordUsage } from "../src/usage.ts";
import { temp } from "./helpers.ts";

const NOW = Date.parse("2026-12-15T08:00:00Z");
const IN_AN_HOUR = NOW / 1000 + 3600;
const usage = (utilization: number | null, resetsAt: number | null) => ({ rateLimitType: "five_hour", utilization, resetsAt, status: "allowed_warning" as const });

test("below the threshold, the run goes on", () => {
  assert.equal(pausedBy(usage(0.79, IN_AN_HOUR), 0.8, NOW), null);
});

test("at or above the threshold with a reset still ahead, the run pauses with the message", () => {
  assert.equal(pausedBy(usage(0.8, IN_AN_HOUR), 0.8, NOW), "paused: usage five_hour at 80%, resets 2026-12-15T09:00:00.000Z");
  assert.equal(pausedBy(usage(0.934, IN_AN_HOUR), 0.8, NOW), "paused: usage five_hour at 93%, resets 2026-12-15T09:00:00.000Z");
});

test("above the threshold with the reset passed, the run goes on", () => {
  assert.equal(pausedBy(usage(0.95, NOW / 1000 - 1), 0.8, NOW), null);
  assert.equal(pausedBy(usage(0.95, NOW / 1000), 0.8, NOW), null);
});

test("the pause message marks what the record does not hold", () => {
  assert.equal(pauseMessage(null), "paused: usage ? at ?%, resets ?");
  assert.equal(pauseMessage({ rateLimitType: null, utilization: null, resetsAt: null, status: "rejected" }), "paused: usage ? at ?%, resets ?");
});

test("no record, or a record without the numbers, runs", () => {
  assert.equal(pausedBy(null, 0.8, NOW), null);
  assert.equal(pausedBy(usage(null, IN_AN_HOUR), 0.8, NOW), null);
  assert.equal(pausedBy(usage(0.9, null), 0.8, NOW), null);
});

test("a rate_limit_event's info is stored as usage.json and read back; none reads as null", async (t) => {
  const dir = join(temp(t), ".zunft", "state");
  assert.equal(await readUsage(dir), null);
  const info = { status: "allowed_warning", rateLimitType: "seven_day", utilization: 0.81, resetsAt: IN_AN_HOUR, isUsingOverage: false } as const;
  const stored = await recordUsage(dir, info);
  assert.deepEqual(stored, { rateLimitType: "seven_day", utilization: 0.81, resetsAt: IN_AN_HOUR, status: "allowed_warning" });
  assert.deepEqual(await readUsage(dir), stored);
  await recordUsage(dir, { status: "allowed" });
  assert.deepEqual(await readUsage(dir), { rateLimitType: null, utilization: null, resetsAt: null, status: "allowed" });
  writeFileSync(join(dir, "usage.json"), "{");
  assert.equal(await readUsage(dir), null, "a record that does not parse is no record");
});

test("records written at the same time do not fail each other, and leave no temp file", async (t) => {
  const dir = temp(t);
  await Promise.all(Array.from({ length: 50 }, () => recordUsage(dir, { status: "allowed" })));
  assert.deepEqual(readdirSync(dir), ["usage.json"]);
});
