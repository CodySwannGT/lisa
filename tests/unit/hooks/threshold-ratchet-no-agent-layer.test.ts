/**
 * The threshold ratchet has no agent-time layer (CodySwannGT/lisa#5227).
 *
 * It used to be registered on PostToolUse for every edit and shell command.
 * A loosened threshold does no harm until it is committed, and the same
 * comparator already runs at commit, at push and on every pull request. These
 * pin that no agent starts it after a tool call, and prove the comparator the
 * remaining layers run is still there and still refuses.
 */
import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { shouldShipScript } from "../../../scripts/lib/per-agent-hook-filter.mjs";
import { boundedSpawnSync } from "../../helpers/io-latency-budget.js";
import { resolveGit } from "../../support/git-executable.js";

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const WRAPPER = "threshold-ratchet.sh";
const ENTRY = "plugins/src/base/hooks/threshold-ratchet.mjs";
const THRESHOLDS = "eslint.thresholds.json";
const WEAKENED = "Quality gate weakened";
const GIT = resolveGit();

/** Every file an agent reads its hook registrations from. */
const MANIFESTS = [
  "plugins/src/base/.claude-plugin/plugin.json",
  "plugins/lisa/.claude-plugin/plugin.json",
  "plugins/lisa/.codex-plugin/hooks.json",
  "plugins/lisa-cursor/hooks/hooks.json",
  "plugins/lisa-copilot/.claude-plugin/plugin.json",
  "plugins/lisa-devin/hooks.json",
  "plugins/lisa-agy/hooks.json",
];

/** Every directory a plugin's hook scripts are built into. */
const HOOK_DIRECTORIES = [
  "plugins/src/base/hooks",
  "plugins/lisa/hooks",
  "plugins/lisa-cursor/hooks",
  "plugins/lisa-copilot/hooks",
  "plugins/lisa-devin/hooks",
  "plugins/lisa-agy/hooks",
];

const fixtures: string[] = [];

afterEach(() => {
  for (const dir of fixtures.splice(0)) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

/**
 * Run git in a fixture repository and require it to succeed.
 * @param cwd - Repository directory
 * @param args - Git arguments
 */
function git(cwd: string, ...args: string[]): void {
  const result = boundedSpawnSync({
    label: `git ${args[0]}`,
    command: GIT,
    args: [
      "-c",
      "user.name=Ratchet Test",
      "-c",
      "user.email=ratchet@example.invalid",
      ...args,
    ],
    cwd,
  });
  expect(result.status, `git ${args.join(" ")}`).toBe(0);
}

/**
 * Commit a lint ceiling on `main`, then a second value on a topic branch.
 * @param topicCeiling - The ceiling the topic branch commits
 * @returns Absolute path to the repository, on the topic branch
 */
function repoChangingCeiling(topicCeiling: number): string {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "lisa-ratchet-no-agent-layer-"))
  );
  fixtures.push(dir);
  git(dir, "init", "-q", "-b", "main");
  fs.writeFileSync(
    path.join(dir, THRESHOLDS),
    JSON.stringify({ maxWarnings: 10 })
  );
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "baseline");
  git(dir, "checkout", "-qb", "topic");
  fs.writeFileSync(
    path.join(dir, THRESHOLDS),
    JSON.stringify({ maxWarnings: topicCeiling })
  );
  git(dir, "commit", "-qam", "change the ceiling");
  return dir;
}

/**
 * Run the comparator the push gate and CI run.
 * @param cwd - Repository directory
 * @param args - Mode arguments
 * @returns Exit status and everything written to either stream
 */
function comparator(
  cwd: string,
  args: readonly string[]
): { status: number | null; output: string } {
  const result = boundedSpawnSync({
    label: `the threshold comparator ${args.join(" ")}`,
    command: process.execPath,
    args: [path.join(REPO_ROOT, ENTRY), ...args],
    cwd,
  });
  return {
    status: result.status,
    output: `${String(result.stdout ?? "")}${String(result.stderr ?? "")}`,
  };
}

describe("threshold ratchet — no agent-time layer", () => {
  it.each(MANIFESTS)("is registered on no hook event in %s", manifestPath => {
    const text = fs.readFileSync(path.join(REPO_ROOT, manifestPath), "utf-8");
    // Parsed first, so a manifest that went missing or empty cannot pass.
    expect(Object.keys(JSON.parse(text) as object).length).toBeGreaterThan(0);
    expect(text).not.toContain("threshold-ratchet");
  });

  it.each(HOOK_DIRECTORIES)("ships no wrapper in %s", directory => {
    expect(fs.existsSync(path.join(REPO_ROOT, directory))).toBe(true);
    expect(fs.existsSync(path.join(REPO_ROOT, directory, WRAPPER))).toBe(false);
  });

  it("has no per-agent ship rule left behind", () => {
    // A script with no rule ships everywhere by default, so the absence of a
    // rule is only safe because the file itself is gone (asserted above).
    const filter = fs.readFileSync(
      path.join(REPO_ROOT, "scripts/lib/per-agent-hook-filter.mjs"),
      "utf-8"
    );
    expect(filter).not.toContain(WRAPPER);
    expect(shouldShipScript(WRAPPER, "claude")).toBe(true);
  });
});

describe("threshold ratchet — the comparator push and CI still run", () => {
  it("refuses a loosened threshold against the base", () => {
    const result = comparator(repoChangingCeiling(25), ["--base", "main"]);

    expect(result.status).toBe(1);
    expect(result.output).toContain(WEAKENED);
    expect(result.output).toContain("maxWarnings");
  });

  it("passes a tightened threshold against the base", () => {
    const result = comparator(repoChangingCeiling(5), ["--base", "main"]);

    expect(result.status).toBe(0);
    expect(result.output).not.toContain(WEAKENED);
  });

  it("no longer accepts the agent-time mode", () => {
    const result = comparator(repoChangingCeiling(25), ["--hook"]);

    expect(result.status).toBe(2);
    expect(result.output).toContain(
      "usage: threshold-ratchet.mjs --staged | --base <ref> [--head <ref>]"
    );
  });
});
