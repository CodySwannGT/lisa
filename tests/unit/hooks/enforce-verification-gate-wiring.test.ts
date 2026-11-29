/**
 * Where the verification gate is registered (CodySwannGT/lisa#5222).
 *
 * On PreToolUse the gate does one thing: it arms when the Skill tool loads
 * lisa-implement. Registered with an empty matcher it was started before every
 * read, search, edit and shell command only to exit. These pin the narrow
 * registration, and prove the two behaviours the narrowing must not cost.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const HOOK = "enforce-verification-gate.sh";

/** One matcher group in a Claude-shaped hook manifest. */
type HookBlock = { matcher?: string; hooks: { command: string }[] };

/**
 * Every matcher the gate is registered under for one event in a Claude-shaped
 * plugin manifest.
 * @param manifestPath - Repo-relative manifest path
 * @param event - The hook event name
 * @returns The matcher of each block that runs the gate
 */
function gateMatchers(manifestPath: string, event: string): string[] {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, manifestPath), "utf-8")
  ) as { hooks: Record<string, HookBlock[]> };
  return (manifest.hooks[event] ?? [])
    .filter(block => block.hooks.some(hook => hook.command.includes(HOOK)))
    .map(block => block.matcher ?? "");
}

describe("enforce-verification-gate — where it runs", () => {
  it.each([
    "plugins/src/base/.claude-plugin/plugin.json",
    "plugins/lisa/.claude-plugin/plugin.json",
  ])("starts before Skill calls only in %s", manifestPath => {
    expect(gateMatchers(manifestPath, "PreToolUse")).toEqual(["Skill"]);
  });

  it("still runs on the events that arm, exempt and enforce it", () => {
    const manifestPath = "plugins/src/base/.claude-plugin/plugin.json";
    for (const event of ["UserPromptSubmit", "SubagentStart", "Stop"]) {
      expect(gateMatchers(manifestPath, event), event).toHaveLength(1);
    }
  });

  it("carries the Skill matcher to Devin as Devin's own tool name", () => {
    // Devin names the tool `skill`; a matcher left as `Skill` would never
    // fire there and the gate would stop arming on a programmatic load.
    const devin = JSON.parse(
      fs.readFileSync(
        path.join(REPO_ROOT, "plugins/lisa-devin/hooks.json"),
        "utf-8"
      )
    ) as { hooks: Record<string, HookBlock[]> };
    const matchers = (devin.hooks.PreToolUse ?? [])
      .filter(block => block.hooks.some(hook => hook.command.includes(HOOK)))
      .map(block => block.matcher ?? "");
    expect(matchers).toEqual(["^(skill)$"]);
  });
});
