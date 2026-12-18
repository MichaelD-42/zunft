import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseConfig } from "../src/config.ts";

test("an empty config takes the defaults", () => {
  assert.deepEqual(parseConfig("{}"), {
    reviewers: ["mattpocock-skills:code-review", "code-review"],
    maxRounds: 4,
    usageThreshold: 0.8,
    tracker: "backlog",
    ci: [],
    protectedPaths: [".github/**"],
    labels: { readyForAgent: "ready-for-agent", needsTriage: "needs-triage" },
  });
});

test("a given value replaces its default", () => {
  const given = {
    reviewers: ["a"],
    maxRounds: 6,
    usageThreshold: 0.5,
    tracker: "github",
    ci: ["npm test"],
    protectedPaths: [".github/**", "ci/*.yml"],
    labels: { readyForAgent: "ready", needsTriage: "triage" },
  };
  assert.deepEqual(parseConfig(JSON.stringify(given)), given);
  assert.ok(!("error" in parseConfig('{"protectedPaths": []}')));
});

test("an unknown key is rejected: an auth field, and every key retired in 0.6.0", () => {
  const retired = ["parallel", "beschauModel", "noProgressRounds", "maxFixRounds", "reviewerFailures", "denialsPerRound", "beschauVetoes", "mutation", "testFirstSkills", "debugSkills"];
  for (const key of ["apiKey", "ANTHROPIC_API_KEY", "token", "reviewer", ...retired])
    assert.deepEqual(parseConfig(JSON.stringify({ [key]: 1 })), { error: `config.json: unknown key "${key}"` }, key);
});

test("text that is not a JSON object is rejected", () => {
  for (const text of ["[]", "null", "7", '"x"']) assert.deepEqual(parseConfig(text), { error: "config.json must be an object" }, text);
  for (const text of ["", "{"]) assert.match((parseConfig(text) as { error: string }).error, /^config\.json is not JSON: /);
});

test("each rejection says what the key must be", () => {
  const cases: [string, unknown, string][] = [
    ["reviewers", [], "a non-empty list of skill names"],
    ["reviewers", ["a", ""], "a non-empty list of skill names"],
    ["maxRounds", 0, "a whole number of at least 1"],
    ["maxRounds", 1.5, "a whole number of at least 1"],
    ["usageThreshold", "0.5", "a number above 0, at most 1"],
    ["usageThreshold", 0, "a number above 0, at most 1"],
    ["usageThreshold", 1.2, "a number above 0, at most 1"],
    ["tracker", "jira", '"backlog" or "github"'],
    ["ci", "npm test", "a list of shell commands"],
    ["ci", ["npm test", ""], "a list of shell commands"],
    ["protectedPaths", [7], "a list of path patterns"],
    ["protectedPaths", [["a"]], "a list of path patterns"],
    ["labels", { readyForAgent: "a", needsTriage: "" }, "{readyForAgent, needsTriage}, each a label name"],
    ["labels", { readyForAgent: "a", needsTriage: "b", extra: "c" }, "{readyForAgent, needsTriage}, each a label name"],
    ["labels", null, "{readyForAgent, needsTriage}, each a label name"],
  ];
  for (const [key, value, want] of cases)
    assert.deepEqual(parseConfig(JSON.stringify({ [key]: value })), { error: `config.json: "${key}" must be ${want}` }, `${key} ${JSON.stringify(value)}`);
});

test("the edges of each range are accepted", () => {
  const edges = { maxRounds: 1, usageThreshold: 1 };
  assert.deepEqual(parseConfig(JSON.stringify(edges)), { ...parseConfig("{}"), ...edges });
});

test("this repo's .zunft/config.json parses", () => {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const config = parseConfig(readFileSync(join(root, ".zunft/config.json"), "utf8"));
  assert.ok(!("error" in config), "error" in config ? config.error : "");
  assert.deepEqual(config.reviewers, ["mattpocock-skills:code-review", "code-review"]);
  assert.ok(config.ci.some((c) => c.includes("npm run mutate")), "mutation testing is one of the ci commands");
});
