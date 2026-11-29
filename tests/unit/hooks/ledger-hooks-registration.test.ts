/**
 * Where the two ledger hooks are registered (CodySwannGT/lisa#5226).
 *
 * `withdrawn-rulings` and `operational-hazards` show their ledgers to a session
 * or subagent as it starts. They used to run again after nearly every tool
 * call to catch a change landing mid-session: two processes per call, in every
 * session, for a rare event. These pin that the per-call registration is gone
 * and that the start-of-session delivery it must not cost is still there.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const HOOKS = ["withdrawn-rulings.sh", "operational-hazards.sh"];
const SOURCE_MANIFEST = "plugins/src/base/.claude-plugin/plugin.json";
const BUILT_CLAUDE_MANIFEST = "plugins/lisa/.claude-plugin/plugin.json";

/** One matcher group in a Claude-shaped hook manifest. */
type HookBlock = { matcher?: string; hooks: { command: string }[] };

/**
 * Every command that runs one hook for one event in a Claude-shaped plugin
 * manifest.
 * @param manifestPath - Repo-relative manifest path
 * @param event - The hook event name
 * @param hook - The hook script's file name
 * @returns The registered command strings that run the hook
 */
function commandsRunning(
  manifestPath: string,
  event: string,
  hook: string
): string[] {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, manifestPath), "utf-8")
  ) as { hooks: Record<string, HookBlock[]> };
  return (manifest.hooks[event] ?? [])
    .flatMap(block => block.hooks.map(entry => entry.command))
    .filter(command => command.includes(hook));
}

describe.each([SOURCE_MANIFEST, BUILT_CLAUDE_MANIFEST])(
  "the ledger hooks — where they run in %s",
  manifestPath => {
    it.each(HOOKS)("never runs %s after a tool call", hook => {
      expect(commandsRunning(manifestPath, "PostToolUse", hook)).toEqual([]);
    });

    it.each(HOOKS)("runs %s once when a session starts", hook => {
      expect(commandsRunning(manifestPath, "SessionStart", hook)).toEqual([
        `\${CLAUDE_PLUGIN_ROOT}/hooks/${hook} --session-start`,
      ]);
    });

    it.each(HOOKS)("runs %s once when a subagent starts", hook => {
      expect(commandsRunning(manifestPath, "SubagentStart", hook)).toEqual([
        `\${CLAUDE_PLUGIN_ROOT}/hooks/${hook} --session-start`,
      ]);
    });
  }
);

describe("the ledger hooks — on the other agents", () => {
  it.each([
    "plugins/lisa/.codex-plugin/hooks.json",
    "plugins/lisa-cursor/hooks/hooks.json",
    "plugins/lisa-copilot/.claude-plugin/plugin.json",
    "plugins/lisa-devin/hooks.json",
  ])("ships no per-tool-call polling in %s", manifestPath => {
    // These manifests are generated from the source manifest, each in its own
    // agent's shape, so the removed mode is searched for by its argument
    // rather than by event name.
    const text = fs.readFileSync(path.join(REPO_ROOT, manifestPath), "utf-8");
    for (const hook of HOOKS) {
      expect(text, hook).not.toContain(`${hook} --hook`);
    }
  });
});
