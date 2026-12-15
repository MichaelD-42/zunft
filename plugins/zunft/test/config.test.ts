import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseConfig } from "../src/config.ts";

test("an empty config takes the defaults", () => {
  assert.deepEqual(parseConfig("{}"), {
    parallel: 1,
    reviewers: ["mattpocock-skills:code-review", "code-review"],
    beschauModel: "haiku",
    noProgressRounds: 3,
    maxFixRounds: 2,
    reviewerFailures: 2,
    denialsPerRound: 3,
    beschauVetoes: 2,
    usageThreshold: 0.8,
    tracker: "backlog",
    ci: [],
    mutation: null,
    testFirstSkills: ["mattpocock-skills:tdd"],
    debugSkills: ["mattpocock-skills:diagnosing-bugs"],
    protectedPaths: [".github/**"],
    labels: { readyForAgent: "ready-for-agent", needsTriage: "needs-triage" },
  });
});

test("the GitHub tracker and the item 2 keys take their values", () => {
  const given = {
    tracker: "github",
    testFirstSkills: ["tdd"],
    debugSkills: ["debug"],
    protectedPaths: [".github/**", "ci/*.yml"],
    labels: { readyForAgent: "ready", needsTriage: "triage" },
  };
  const config = parseConfig(JSON.stringify(given));
  assert.deepEqual(config, { ...parseConfig("{}"), ...given });
  assert.ok(!("error" in parseConfig('{"protectedPaths": []}')));
});

test("a given value replaces its default", () => {
  const config = parseConfig('{"ci": ["npm test"], "mutation": "npm run mutate", "noProgressRounds": 5}');
  assert.ok(!("error" in config));
  assert.deepEqual(config.ci, ["npm test"]);
  assert.equal(config.mutation, "npm run mutate");
  assert.equal(config.noProgressRounds, 5);
});

test("an unknown key, an auth field above all, is rejected", () => {
  for (const key of ["apiKey", "ANTHROPIC_API_KEY", "token", "reviewer"]) {
    const config = parseConfig(JSON.stringify({ [key]: "x" }));
    assert.ok("error" in config, key);
    assert.match(config.error, new RegExp(`unknown key "${key}"`));
  }
});

test("a value out of range or of the wrong type is rejected, naming its key", () => {
  const bad: Record<string, unknown> = {
    parallel: 2,
    reviewers: [],
    beschauModel: "",
    noProgressRounds: 0,
    maxFixRounds: 3,
    reviewerFailures: 1.5,
    denialsPerRound: "3",
    beschauVetoes: -1,
    usageThreshold: 1.2,
    tracker: "jira",
    ci: "npm test",
    mutation: 7,
    testFirstSkills: [],
    debugSkills: "debug",
    protectedPaths: [""],
    labels: { readyForAgent: "ready" },
  };
  for (const [key, value] of Object.entries(bad)) {
    const config = parseConfig(JSON.stringify({ [key]: value }));
    assert.ok("error" in config, key);
    assert.match(config.error, new RegExp(`"${key}"`), key);
  }
  assert.ok("error" in parseConfig('{"usageThreshold": 0}'));
  assert.ok(!("error" in parseConfig('{"usageThreshold": 1, "maxFixRounds": 1, "reviewers": ["a"]}')));
});

test("text that is not a JSON object is rejected", () => {
  for (const text of ["[]", "null", "7", '"x"']) assert.deepEqual(parseConfig(text), { error: "config.json must be an object" }, text);
  for (const text of ["", "{"]) assert.match((parseConfig(text) as { error: string }).error, /^config\.json is not JSON: /);
});

test("each rejection says what the key must be", () => {
  const cases: [string, unknown, string][] = [
    ["parallel", 2, "1 (one item at a time)"],
    ["reviewers", ["a", ""], "a non-empty list of skill names"],
    ["beschauModel", ["haiku"], "a model name"],
    ["noProgressRounds", 1.5, "a whole number of at least 1"],
    ["maxFixRounds", 0, "1 or 2"],
    ["reviewerFailures", 0, "a whole number of at least 1"],
    ["denialsPerRound", 0, "a whole number of at least 1"],
    ["beschauVetoes", 0, "a whole number of at least 1"],
    ["usageThreshold", "0.5", "a number above 0, at most 1"],
    ["tracker", "jira", '"backlog" or "github"'],
    ["ci", ["npm test", ""], "a list of shell commands"],
    ["mutation", "", "a shell command or null"],
    ["testFirstSkills", ["a", ""], "a non-empty list of skill names"],
    ["debugSkills", [], "a non-empty list of skill names"],
    ["protectedPaths", [7], "a list of path patterns"],
    ["labels", { readyForAgent: "a", needsTriage: "" }, "{readyForAgent, needsTriage}, each a label name"],
    ["labels", { readyForAgent: "a", needsTriage: "b", extra: "c" }, "{readyForAgent, needsTriage}, each a label name"],
    ["labels", null, "{readyForAgent, needsTriage}, each a label name"],
  ];
  for (const [key, value, want] of cases)
    assert.deepEqual(parseConfig(JSON.stringify({ [key]: value })), { error: `config.json: "${key}" must be ${want}` }, key);
});

test("the edges of each range are accepted", () => {
  const edges = { noProgressRounds: 1, reviewerFailures: 1, denialsPerRound: 1, beschauVetoes: 1, usageThreshold: 1, mutation: null };
  assert.deepEqual(parseConfig(JSON.stringify(edges)), { ...parseConfig("{}"), ...edges });
});

test("this repo's .zunft/config.json parses", () => {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const config = parseConfig(readFileSync(join(root, ".zunft/config.json"), "utf8"));
  assert.ok(!("error" in config), "error" in config ? config.error : "");
  assert.deepEqual(config.reviewers, ["mattpocock-skills:code-review", "code-review"]);
  assert.equal(config.tracker, "backlog");
  assert.ok(config.ci.length > 0);
  const raw = JSON.parse(readFileSync(join(root, ".zunft/config.json"), "utf8"));
  for (const key of ["testFirstSkills", "debugSkills", "protectedPaths", "labels"]) assert.ok(Object.hasOwn(raw, key), `names ${key}`);
});
