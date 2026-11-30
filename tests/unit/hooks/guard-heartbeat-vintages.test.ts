/**
 * A guard keeps deciding whatever library sits beside it, and a guard the
 * dispatcher starts leaves session state to the dispatcher.
 *
 * Guards and their shared library are written to a host one file at a time, so
 * an interrupted apply can leave a guard of this version beside a library that
 * predates `lisa_guard_heartbeat`. Under `set -e` an unguarded call to a
 * missing function ends the guard with status 127 before it has looked at the
 * tool call (CodySwannGT/lisa#5238 review).
 * @module tests/unit/hooks/guard-heartbeat-vintages
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  BLOCK_NO_VERIFY,
  BLOCKED,
  REPO_ROOT,
  cleanupScratchRoots,
} from "../../helpers/enforcement-fallback-fixtures.js";
import { boundedSpawnSync } from "../../helpers/io-latency-budget.js";

import {
  BASH_TOOL,
  BYPASS,
  DISPATCHER,
  HARMLESS,
  type World,
  call,
  dispatch,
  heartbeat,
  makeWorld,
} from "./support/plugin-live-world.js";

afterEach(cleanupScratchRoots);

/** The guards as written, before any build copies them anywhere. */
const SOURCE_HOOKS = path.join(REPO_ROOT, "plugins", "src", "base", "hooks");

/** Every guard that sources the shared library. */
const DUAL_CHANNEL_GUARDS = [
  "block-blind-automerge",
  "block-instruction-file-edits",
  "block-managed-file-edits",
  BLOCK_NO_VERIFY,
  "worktree-binding-guard",
];

/** The library as it was before the heartbeat function had a name of its own. */
const OLDER_LIBRARY = `# shellcheck shell=bash
lisa_guard_dedupe() {
  return 0
}

lisa_guard_dedupe_record() {
  return 0
}
`;

/**
 * Run the plugin channel's `block-no-verify` for one command.
 * @param world - The world the call happens in
 * @param command - The shell command proposed
 * @param dispatched - Whether the guard carries the dispatcher's marker
 * @returns Exit status and standard error
 */
function runGuard(
  world: World,
  command: string,
  dispatched = false
): { status: number | null; stderr: string } {
  const result = boundedSpawnSync({
    label: "plugin channel guard",
    command: "/bin/bash",
    args: [path.join(world.pluginHooks, `${BLOCK_NO_VERIFY}.sh`)],
    input: JSON.stringify(call(command)),
    cwd: world.root,
    env: {
      ...process.env,
      TMPDIR: world.tmp,
      LISA_GUARD_DISPATCHED: dispatched ? "1" : undefined,
    },
  });

  return { status: result.status, stderr: String(result.stderr ?? "") };
}

describe("a guard of this version beside an older library", () => {
  it("still allows a harmless command and refuses a bypass", () => {
    const world = makeWorld();
    copyFileSync(
      path.join(SOURCE_HOOKS, `${BLOCK_NO_VERIFY}.sh`),
      path.join(world.pluginHooks, `${BLOCK_NO_VERIFY}.sh`)
    );
    writeFileSync(
      path.join(world.pluginHooks, "guard-dedupe.bash"),
      OLDER_LIBRARY
    );

    const harmless = runGuard(world, HARMLESS);
    const bypass = runGuard(world, BYPASS);

    expect(harmless.status, harmless.stderr).toBe(0);
    expect(harmless.stderr).not.toContain("command not found");
    expect(bypass.status, bypass.stderr).toBe(BLOCKED);
    expect(bypass.stderr).toContain("Blocked");
    // No heartbeat: the dispatcher goes on running this guard itself.
    expect(existsSync(heartbeat(world))).toBe(false);
  });

  it.each(DUAL_CHANNEL_GUARDS)(
    "%s calls the heartbeat only when the library defines it",
    guard => {
      const source = readFileSync(
        path.join(SOURCE_HOOKS, `${guard}.sh`),
        "utf-8"
      );
      const calls = source
        .split("\n")
        .map((line, index, lines) => ({ line, before: lines[index - 1] }))
        .filter(({ line }) => line.trim().startsWith("lisa_guard_heartbeat "));

      expect(calls).toHaveLength(1);
      expect(calls[0]?.before?.trim()).toBe(
        "if declare -F lisa_guard_heartbeat >/dev/null; then"
      );
    }
  );
});

describe("session state when the dispatcher starts the guards", () => {
  it("is not touched by a guard that carries the dispatcher's marker", () => {
    const world = makeWorld();
    copyFileSync(
      path.join(SOURCE_HOOKS, `${BLOCK_NO_VERIFY}.sh`),
      path.join(world.pluginHooks, `${BLOCK_NO_VERIFY}.sh`)
    );

    const result = runGuard(world, HARMLESS, true);

    expect(result.status, result.stderr).toBe(0);
    expect(readdirSync(world.tmp)).toEqual([]);
  });

  it("is made by the dispatcher on the first call, private to this user", () => {
    const world = makeWorld();

    const result = dispatch(world);

    expect(result.ran).toContain(DISPATCHER);
    expect(statSync(world.sessionDir).mode & 0o777).toBe(0o700);
    expect(readdirSync(world.sessionDir)).toContain(
      `dispatched.${BASH_TOOL}.${BLOCK_NO_VERIFY}`
    );
  });

  it("is not made inside a state directory other users can write to", () => {
    const world = makeWorld();
    const base = path.dirname(world.sessionDir);
    mkdirSync(base);
    chmodSync(base, 0o770);

    const result = dispatch(world, call(BYPASS));

    expect(result.status, result.output).toBe(BLOCKED);
    expect(readdirSync(base)).toEqual([]);
  });
});
