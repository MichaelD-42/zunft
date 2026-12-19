import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { doctor, TESTED } from "../src/doctor.ts";
import { git, repo, temp, write, type T } from "./helpers.ts";

const ENABLED = JSON.stringify({ enabledPlugins: { "mattpocock-skills@m": true, "ponytail@p": true } });

const GH = process.platform === "win32" ? "gh.exe" : "gh";

/** A home with both plugins enabled and installed at the pins, a repo with origin/main and a ci command, and gh on PATH. */
function setup(t: T) {
  const home = temp(t);
  const bin = temp(t);
  write(bin, GH, "");
  chmodSync(join(bin, GH), 0o755);
  write(home, ".claude/settings.json", ENABLED);
  installed(home, { "mattpocock-skills@m": [{ version: TESTED["mattpocock-skills"] }], "ponytail@p": [{ version: TESTED.ponytail }] });
  const root = temp(t);
  const origin = join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  const r = repo(t);
  write(r, ".zunft/config.json", JSON.stringify({ ci: ["npm ci", "npm test"] }));
  git(r, "add", "-A");
  git(r, "commit", "-qm", "seed");
  git(r, "remote", "add", "origin", origin);
  git(r, "push", "-q", "origin", "HEAD:main");
  git(r, "fetch", "-q", "origin");
  return { home, repo: r, env: { PATH: bin } as NodeJS.ProcessEnv };
}

function installed(home: string, plugins: unknown) {
  write(home, ".claude/plugins/installed_plugins.json", JSON.stringify({ version: 2, plugins }));
}

const ALL_OK = [
  "ok origin/main",
  "ok ci commands in .zunft/config.json: npm ci, npm test",
  "ok gh on PATH",
  "ok mattpocock-skills, ponytail enabled in the Claude Code settings",
  "ok mattpocock-skills 1.3.1, ponytail 5.3.3 as tested",
  "ok auth from Claude Code login",
];

test("the pins are mattpocock-skills 1.3.1 and ponytail 5.3.3", () => {
  assert.deepEqual(TESTED, { "mattpocock-skills": "1.3.1", ponytail: "5.3.3" });
});

test("a ready repo and home give six ok lines in order", async (t) => {
  const s = setup(t);
  assert.deepEqual(await doctor(s.home, s.repo, s.env), ALL_OK);
});

test("origin: no remote, then a remote without origin/main", async (t) => {
  const s = setup(t);
  git(s.repo, "update-ref", "-d", "refs/remotes/origin/main");
  assert.equal((await doctor(s.home, s.repo, s.env))[0], "missing origin/main: git fetch origin (push main first if the remote is empty)");
  git(s.repo, "remote", "remove", "origin");
  assert.equal((await doctor(s.home, s.repo, s.env))[0], "missing origin remote: git remote add origin <url>");
});

test("origin in a directory that is not a git repo is missing, not an error", async (t) => {
  const s = setup(t);
  const lines = await doctor(s.home, temp(t), s.env);
  assert.equal(lines[0], "missing origin remote: git remote add origin <url>");
  assert.equal(lines.length, 6);
});

test("ci: missing without a command, a config or a config that parses, whatever workflows the repo has", async (t) => {
  const s = setup(t);
  const missing = "missing ci commands in .zunft/config.json: add the one that runs the tests under `ci`; without it only the reviews check a build";
  for (const config of ['{ "ci": [] }', "{}", "{", '{ "ci": ["npm test"], "colour": 1 }']) {
    write(s.repo, ".zunft/config.json", config);
    assert.equal((await doctor(s.home, s.repo, s.env))[1], missing, config);
  }
  const bare = temp(t);
  write(bare, ".github/workflows/test.yml", "on: push\n");
  assert.equal((await doctor(s.home, bare, s.env))[1], missing);
});

test("gh: missing when no PATH directory holds it", async (t) => {
  const s = setup(t);
  for (const env of [{ PATH: temp(t) }, {}]) {
    assert.equal((await doctor(s.home, s.repo, env))[2], "missing gh on PATH: install the GitHub CLI (https://cli.github.com), then gh auth login");
  }
});

test("gh: found in any PATH directory, but only as a file that can be run", async (t) => {
  const s = setup(t);
  const gh = async (PATH: string) => (await doctor(s.home, s.repo, { PATH }))[2].split(":")[0];
  const bin = String(s.env.PATH);
  assert.equal(await gh([temp(t), bin].join(delimiter)), "ok gh on PATH");
  assert.equal(await gh([bin, temp(t)].join(delimiter)), "ok gh on PATH");
  const folder = temp(t);
  mkdirSync(join(folder, GH));
  assert.equal(await gh(folder), "missing gh on PATH", "a directory");
  if (process.platform === "win32") return; // Windows has no execute bit
  const plain = temp(t);
  write(plain, GH, "");
  assert.equal(await gh(plain), "missing gh on PATH", "a file without the execute bit");
});

test("gh: on Windows it is gh.exe, elsewhere gh", async (t) => {
  const s = setup(t);
  const real = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", real));
  for (const [platform, exe, other] of [["win32", "gh.exe", "gh"], ["linux", "gh", "gh.exe"]]) {
    Object.defineProperty(process, "platform", { ...real, value: platform });
    for (const [file, want] of [[exe, "ok gh on PATH"], [other, "missing gh on PATH"]]) {
      const bin = temp(t);
      write(bin, file, "");
      chmodSync(join(bin, file), 0o755);
      assert.equal((await doctor(s.home, s.repo, { PATH: bin }))[2].split(":")[0], want, `${file} on ${platform}`);
    }
  }
});

test("plugins: the user, repo and local settings merge, the local file winning", async (t) => {
  const s = setup(t);
  write(s.repo, ".claude/settings.json", JSON.stringify({ enabledPlugins: { "ponytail@p": false } }));
  assert.equal((await doctor(s.home, s.repo, s.env))[3], "missing ponytail enabled in the Claude Code settings: install and enable with /plugin");
  write(s.repo, ".claude/settings.local.json", JSON.stringify({ enabledPlugins: { "ponytail@p": true, "mattpocock-skills@m": false } }));
  assert.equal((await doctor(s.home, s.repo, s.env))[3], "missing mattpocock-skills enabled in the Claude Code settings: install and enable with /plugin");
});

test("plugins: no settings, or malformed ones, leave both missing without an error", async (t) => {
  const s = setup(t);
  const want = "missing mattpocock-skills, ponytail enabled in the Claude Code settings: install and enable with /plugin";
  for (const text of ["", "not json", "[]", "null", JSON.stringify({ enabledPlugins: [] }), JSON.stringify({ enabledPlugins: { "ponytail@p": "yes" } })]) {
    write(s.home, ".claude/settings.json", text);
    assert.equal((await doctor(s.home, s.repo, s.env))[3], want, text);
  }
  assert.equal((await doctor(temp(t), s.repo, s.env))[3], want);
});

test("versions: another version is changed, naming each; one at its pin is ok", async (t) => {
  const s = setup(t);
  installed(s.home, { "ponytail@p": [{ version: "5.4.0" }] });
  assert.equal(
    (await doctor(s.home, s.repo, s.env))[4],
    "changed ponytail 5.4.0 (tested 5.3.3): read each release's changes, run a loop on it, then raise TESTED in doctor.ts",
  );
  installed(s.home, { "ponytail@p": [{ version: "5.3.3" }, { version: "5.5.0", projectPath: s.repo }], "mattpocock-skills@m": [{ version: "2.0.0" }] });
  assert.equal(
    (await doctor(s.home, s.repo, s.env))[4],
    "changed mattpocock-skills 2.0.0 (tested 1.3.1); ponytail 5.3.3, 5.5.0 (tested 5.3.3): read each release's changes, run a loop on it, then raise TESTED in doctor.ts",
  );
  installed(s.home, { "ponytail@p": [{ version: "5.3.3" }, { version: "9.9.9", projectPath: "/elsewhere" }] });
  assert.equal((await doctor(s.home, s.repo, s.env))[4], "ok ponytail 5.3.3 as tested");
});

test("versions: an install's project path is compared as a path, and one that is no string is not this repo's", async (t) => {
  const s = setup(t);
  installed(s.home, { "ponytail@p": [{ version: "5.3.3" }, { version: "5.5.0", projectPath: `${s.repo}/.claude/..` }, { version: "9.9.9", projectPath: 7 }] });
  assert.match((await doctor(s.home, s.repo, s.env))[4], /^changed ponytail 5\.3\.3, 5\.5\.0 \(tested/);
});

test("versions: no file, or a malformed one, has no versions to compare", async (t) => {
  const s = setup(t);
  const want = "ok no plugin versions to compare";
  assert.equal((await doctor(temp(t), s.repo, s.env))[4], want);
  for (const plugins of [null, [], { "ponytail@p": [{}] }, { "ponytail@p": [{ version: "5.3.3" }, {}] }, { "ponytail@p": null }, { "other@x": [{ version: "1.0.0" }] }]) {
    installed(s.home, plugins);
    assert.equal((await doctor(s.home, s.repo, s.env))[4], want, JSON.stringify(plugins));
  }
  for (const text of ["not json", "{}"]) {
    write(s.home, ".claude/plugins/installed_plugins.json", text);
    assert.equal((await doctor(s.home, s.repo, s.env))[4], want, text);
  }
});

test("auth: ANTHROPIC_API_KEY, then CLAUDE_CODE_OAUTH_TOKEN, else the Claude Code login; always ok", async (t) => {
  const s = setup(t);
  const auth = async (env: NodeJS.ProcessEnv) => (await doctor(s.home, s.repo, { ...s.env, ...env }))[5];
  assert.equal(await auth({ ANTHROPIC_API_KEY: "k", CLAUDE_CODE_OAUTH_TOKEN: "o" }), "ok auth from ANTHROPIC_API_KEY");
  assert.equal(await auth({ CLAUDE_CODE_OAUTH_TOKEN: "o" }), "ok auth from CLAUDE_CODE_OAUTH_TOKEN");
  assert.equal(await auth({ ANTHROPIC_API_KEY: "", CLAUDE_CODE_OAUTH_TOKEN: "" }), "ok auth from Claude Code login");
});

/** Every path under `dir` with its size, modification time and content. */
function snapshot(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .sort()
    .map((p) => {
      const path = join(dir, p);
      const st = statSync(path);
      return `${p} ${st.mtimeMs} ${st.isFile() ? readFileSync(path, "base64") : "dir"}`;
    });
}

test("doctor changes no file in home or repo", async (t) => {
  const s = setup(t);
  write(s.repo, ".claude/settings.local.json", ENABLED);
  const before = [snapshot(s.home), snapshot(s.repo)];
  await doctor(s.home, s.repo, s.env);
  assert.deepEqual([snapshot(s.home), snapshot(s.repo)], before);
});
