/**
 * The ticket-filing hook stays removed (CodySwannGT/lisa#5230).
 *
 * `block-direct-issue-create` refused a tracker creation that carried no
 * readiness declaration. To see a creation on every substrate it was
 * registered with an empty matcher, so it started before every tool call of
 * any kind on every agent, and it kept refusing commands that filed nothing.
 * It was removed under the Proportion principle; the ticket-writing skills
 * still require the declaration and `lisa-repair-intake` reports a ticket
 * filed around them.
 *
 * A removal is easy to undo by accident: a generator table, a catalog or a
 * guard list that still names the hook brings it back on the next build. Each
 * case below reads one delivery channel and requires the hook to be absent
 * from it.
 * @module tests/unit/hooks/direct-issue-create-hook-removed
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { HOOK_CATALOG } from "../../../src/codex/hooks-catalog.js";
import { ENFORCEMENT_GUARDS } from "../../../src/core/enforcement-coverage.js";
import { PLUGIN_CATALOG } from "../../../src/opencode/plugin-catalog.js";
import { boundedExecFileSync } from "../../helpers/io-latency-budget.js";

/** This repository's root, three levels above this suite. */
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

/** The removed hook's name, as every channel spelled it. */
const REMOVED = "block-direct-issue-create";

/** A guard that still ships everywhere, read to prove a file is not empty. */
const KEPT = "block-no-verify";

/** Hook registrations each agent's generated plugin ships. */
const REGISTRATIONS = [
  "plugins/src/base/.claude-plugin/plugin.json",
  "plugins/lisa/.claude-plugin/plugin.json",
  "plugins/lisa/.codex-plugin/hooks.json",
  "plugins/lisa-cursor/hooks/hooks.json",
  "plugins/lisa-copilot/.claude-plugin/plugin.json",
  "plugins/lisa-devin/hooks.json",
  "plugins/lisa-agy/hooks.json",
] as const;

/** Lists of guards a dispatcher, a build or a generator reads. */
const GUARD_LISTS = [
  "scripts/lisa-enforcement-fallback.sh",
  "all/copy-overwrite/scripts/lisa-enforcement-fallback.sh",
  "scripts/lisa-enforcement-freshness.mjs",
  "all/copy-overwrite/scripts/lisa-enforcement-freshness.mjs",
  "scripts/build-plugins.sh",
  "scripts/generate-agy-plugin-artifacts.mjs",
  "scripts/lib/per-agent-hook-filter.mjs",
] as const;

/**
 * Read a repository file.
 * @param relative Repository-relative path.
 * @returns Its contents.
 */
const read = (relative: string): string =>
  readFileSync(path.join(REPO_ROOT, relative), "utf8");

/** One matcher block in a Claude-shaped hook manifest. */
interface MatcherBlock {
  readonly matcher?: string;
  readonly hooks?: readonly { readonly command?: string }[];
}

describe("the ticket-filing hook is shipped to no agent", () => {
  it.each(REGISTRATIONS)("%s does not register it", manifest => {
    // Non-vacuity: the manifest is a real registration file with other hooks
    // in it, so "absent" is not the answer an empty or missing file gives.
    const text = read(manifest);
    expect(text).toContain(KEPT);
    expect(text).not.toContain(REMOVED);
  });

  it("is tracked nowhere a plugin, a host template or an agent port ships from", () => {
    const tracked = boundedExecFileSync({
      label: "git ls-files",
      command: "git",
      args: [
        "ls-files",
        "--",
        `plugins/**/${REMOVED}*`,
        `all/**/${REMOVED}*`,
        `src/**/*${REMOVED}*`,
      ],
      cwd: REPO_ROOT,
    }).trim();
    expect(tracked).toBe("");
  });

  it("is in no Codex or OpenCode catalog, and no census cohort", () => {
    expect(HOOK_CATALOG.map(entry => entry.id)).not.toContain(REMOVED);
    expect(PLUGIN_CATALOG.map(entry => entry.id)).not.toContain(REMOVED);
    expect([...ENFORCEMENT_GUARDS]).not.toContain(REMOVED);
    // Non-vacuity: the catalogs were read, not imported empty.
    expect(HOOK_CATALOG.map(entry => entry.id)).toContain(KEPT);
    expect(PLUGIN_CATALOG.map(entry => entry.id)).toContain(KEPT);
  });

  it.each(GUARD_LISTS)("%s does not list it", file => {
    const text = read(file);
    expect(text).toContain(KEPT);
    expect(text).not.toContain(REMOVED);
  });
});

describe("no Lisa hook starts before every tool call on its account", () => {
  it("leaves no empty PreToolUse matcher in the Claude plugin", () => {
    // The empty matcher existed only for this hook. One coming back means some
    // hook is again paid for by every Read, Grep and Bash call in a session.
    const manifest = JSON.parse(
      read("plugins/src/base/.claude-plugin/plugin.json")
    ) as { hooks: { PreToolUse: readonly MatcherBlock[] } };
    const blocks = manifest.hooks.PreToolUse;

    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.filter(block => (block.matcher ?? "") === "")).toEqual([]);
  });
});

describe("a host that already has the hook loses it on the next apply", () => {
  it("retires the host copy through the deletion ledger", () => {
    const host = `scripts/lisa-hooks/${REMOVED}.sh`;
    const deletions = JSON.parse(read("all/deletions.json")) as {
      paths: readonly string[];
      retireUnmodified: Readonly<Record<string, readonly string[]>>;
    };

    expect(deletions.paths).toContain(host);
    // Retired only while byte-identical to a shipped version: an entry with no
    // digests would delete nothing, and one that deleted unconditionally would
    // take a host's edited copy with it.
    expect(deletions.retireUnmodified[host]?.length ?? 0).toBeGreaterThan(0);
  });
});

describe("the filing contract outlives the hook", () => {
  it.each([
    "plugins/src/base/skills/lisa-github-write-issue/SKILL.md",
    "plugins/src/base/skills/lisa-jira-write-ticket/SKILL.md",
    "plugins/src/base/skills/lisa-linear-write-issue/SKILL.md",
    "plugins/src/base/skills/lisa-repair-intake/SKILL.md",
  ])("%s still carries the hold marker the intake sweeps parse", skill => {
    // The writers stamp it and the repair sweep reads it. It is the
    // machine-read half of the contract; the guidance prose around it is
    // reviewed, not pinned.
    expect(read(skill)).toContain("[lisa-human-gate]");
  });
});
