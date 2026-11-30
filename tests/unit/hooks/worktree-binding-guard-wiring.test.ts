/**
 * Where the worktree-binding guard is registered (CodySwannGT/lisa#5228).
 *
 * The guard refuses a commit or push made from a worktree the session is not
 * bound to. It used to start before every shell command and every file write.
 * It is now registered before the shell tool only — the wrapper decides in
 * shell whether a command can commit or push — and no longer before file
 * writes. Session start and the EnterWorktree record are unchanged. These pin
 * that shape in the source manifest and in every manifest generated from it.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const HOOK = "worktree-binding-guard.sh";

/**
 * Every matcher the guard is registered under, per event, in one manifest.
 * Reads both shapes the build emits: a block holding a `hooks` list, and
 * Cursor's flat block carrying its own `command`. Event names are lowercased
 * because Cursor and Copilot spell them `preToolUse`.
 * @param manifestPath - Repo-relative manifest path
 * @returns Lowercased event name to the matchers the guard runs under
 */
function guardMatchers(manifestPath: string): Record<string, string[]> {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, manifestPath), "utf-8")
  ) as { hooks: Record<string, unknown[]> };
  const registered = Object.entries(manifest.hooks).map(
    ([event, blocks]) =>
      [
        event.toLowerCase(),
        blocks
          .filter(block => JSON.stringify(block).includes(HOOK))
          .map(block => (block as { matcher?: string }).matcher ?? ""),
      ] as const
  );
  return Object.fromEntries(
    registered.filter(([, matchers]) => matchers.length > 0)
  );
}

describe("worktree-binding-guard — where it runs", () => {
  it.each([
    ["source", "plugins/src/base/.claude-plugin/plugin.json"],
    ["Claude", "plugins/lisa/.claude-plugin/plugin.json"],
    ["Codex", "plugins/lisa/.codex-plugin/hooks.json"],
    ["Cursor", "plugins/lisa-cursor/hooks/hooks.json"],
    ["Copilot", "plugins/lisa-copilot/.claude-plugin/plugin.json"],
  ])(
    "starts before the shell tool, never before file writes, in the %s manifest",
    (_agent, manifestPath) => {
      expect(guardMatchers(manifestPath)).toEqual({
        pretooluse: ["Bash"],
        posttooluse: ["EnterWorktree"],
        sessionstart: [""],
      });
    }
  );

  it("carries the shell-only registration to Devin under Devin's tool name", () => {
    // Devin names the shell tool `exec` and has no EnterWorktree tool, so its
    // translated manifest holds the shell registration and session start only.
    expect(guardMatchers("plugins/lisa-devin/hooks.json")).toEqual({
      pretooluse: ["^(exec)$"],
      sessionstart: [""],
    });
  });

  it("is not registered directly on file writes in the host settings template", () => {
    // Hosts reach the guard's shell check through the fallback dispatcher; the
    // template registers the guard itself only for the two recording events.
    expect(guardMatchers("all/merge/.claude/settings.json")).toEqual({
      posttooluse: ["EnterWorktree"],
      sessionstart: [""],
    });
  });
});
