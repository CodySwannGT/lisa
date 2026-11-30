/**
 * What a plugin guard leaves in the session's state directory, and when it
 * refuses to leave anything.
 *
 * A guard the dispatcher did not start writes one heartbeat per tool, which is
 * the only evidence the dispatcher accepts before skipping that guard
 * (CodySwannGT/lisa#5231). The same library used to carry a memo that hashed
 * the guard, the library and the payload on every call; it is gone
 * (CodySwannGT/lisa#5238), and these cases pin that nothing of it is left on a
 * guard's path while the directory checks it shared with the heartbeat stay.
 * @module tests/unit/hooks/guard-heartbeat-state
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createSymlink } from "../../support/borrowed-node-modules.mjs";

import {
  BLOCK_INSTRUCTION_FILES,
  BLOCK_NO_VERIFY,
  cleanupScratchRoots,
  scratchRoot,
} from "../../helpers/enforcement-fallback-fixtures.js";
import { boundedSpawnSync } from "../../helpers/io-latency-budget.js";

import {
  BASH_TOOL,
  HARMLESS,
  HEARTBEAT,
  type World,
  call,
  dispatch,
  heartbeat,
  makeWorld,
  pluginGuards,
  warmBothChannels,
} from "./support/plugin-live-world.js";

afterEach(cleanupScratchRoots);

/** The preamble guards carried while the memo existed. */
const OLDER_GUARD = `#!/usr/bin/env bash
set -euo pipefail
input="$(cat)"
lisa_guard_hook_dir="\${BASH_SOURCE[0]%/*}"
lisa_guard_dedupe_lib="$lisa_guard_hook_dir/guard-dedupe.bash"
if [ -r "$lisa_guard_dedupe_lib" ]; then
  . "$lisa_guard_dedupe_lib"
  trap 'lisa_guard_dedupe_record $?' EXIT
  lisa_guard_dedupe ${BLOCK_NO_VERIFY} "$input" "$lisa_guard_hook_dir/extra.py"
fi
exit 0
`;

/**
 * The state directory every session directory of this world lives in.
 * @param world - The world
 * @returns Absolute path
 */
function stateBase(world: World): string {
  return path.dirname(world.sessionDir);
}

/**
 * Run one plugin guard the way a harness does, with extra directories first
 * on `PATH`.
 * @param world - The world the call happens in
 * @param guard - Guard name
 * @param bin - Directory to search before the inherited `PATH`
 * @returns Exit status and standard error
 */
function runPluginGuard(
  world: World,
  guard: string,
  bin: string
): { status: number | null; stderr: string } {
  const result = boundedSpawnSync({
    label: "plugin channel guard",
    command: "/bin/bash",
    args: [path.join(world.pluginHooks, `${guard}.sh`)],
    input: JSON.stringify(call(HARMLESS)),
    cwd: world.root,
    env: {
      ...process.env,
      TMPDIR: world.tmp,
      LISA_PROBE_CHANNEL: "plugin",
      LISA_PROBE_LOG: world.log,
      LISA_GUARD_DISPATCHED: undefined,
      PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
    },
  });

  return { status: result.status, stderr: String(result.stderr ?? "") };
}

describe("a plugin guard's heartbeat", () => {
  it("names the directory the guard ran from and the dispatcher's tally", () => {
    const world = makeWorld();

    pluginGuards(world);
    expect(readFileSync(heartbeat(world), "utf-8")).toBe(
      `0\t${world.pluginHooks}\n`
    );

    dispatch(world);
    pluginGuards(world);
    expect(readFileSync(heartbeat(world), "utf-8")).toBe(
      `1\t${world.pluginHooks}\n`
    );
  });

  it("is written without hashing anything, in a session with both channels", () => {
    const world = makeWorld();
    const bin = scratchRoot();
    const digests = path.join(bin, "digest-calls");
    for (const tool of ["shasum", "sha256sum"]) {
      writeFileSync(
        path.join(bin, tool),
        `#!/bin/bash\nprintf '%s\\n' ${tool} >>${JSON.stringify(digests)}\nexit 1\n`
      );
      chmodSync(path.join(bin, tool), 0o755);
    }
    warmBothChannels(world);

    const result = runPluginGuard(world, BLOCK_INSTRUCTION_FILES, bin);

    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(digests)).toBe(false);
    // The roster markers, the tally and the heartbeats, and nothing else: no
    // channel list and no recorded verdict.
    expect(new Set(readdirSync(world.sessionDir))).toEqual(
      new Set([
        `dispatched.${BASH_TOOL}.${BLOCK_INSTRUCTION_FILES}`,
        `dispatched.${BASH_TOOL}.${BLOCK_NO_VERIFY}`,
        `dispatcher-calls.${BASH_TOOL}`,
        `${HEARTBEAT}.${BASH_TOOL}.${BLOCK_INSTRUCTION_FILES}`,
        `${HEARTBEAT}.${BASH_TOOL}.${BLOCK_NO_VERIFY}`,
      ])
    );
  });

  it("is still written by an older guard that calls the removed memo", () => {
    // `lisa refresh-hooks` replaces the library beside guards it leaves alone.
    const world = makeWorld();
    writeFileSync(
      path.join(world.pluginHooks, `${BLOCK_NO_VERIFY}.sh`),
      OLDER_GUARD
    );

    const result = runPluginGuard(world, BLOCK_NO_VERIFY, world.bin);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    expect(readFileSync(heartbeat(world), "utf-8")).toBe(
      `0\t${world.pluginHooks}\n`
    );
  });
});

describe("state a guard will not write into", () => {
  it.each([0o770, 0o777, 0o1777])(
    "a state directory other users can write to (%o)",
    mode => {
      const world = makeWorld();
      mkdirSync(stateBase(world));
      chmodSync(stateBase(world), mode);

      expect(pluginGuards(world)).toBe(false);

      expect(readdirSync(stateBase(world))).toEqual([]);
    }
  );

  it("a private state directory below a writable ancestor that is not sticky", () => {
    const world = makeWorld();
    chmodSync(world.tmp, 0o777);

    expect(pluginGuards(world)).toBe(false);

    expect(readdirSync(stateBase(world))).toEqual([]);
  });

  it("a session directory other users can write to", () => {
    const world = makeWorld();
    mkdirSync(world.sessionDir, { recursive: true, mode: 0o700 });
    chmodSync(world.sessionDir, 0o777);

    expect(pluginGuards(world)).toBe(false);

    expect(readdirSync(world.sessionDir)).toEqual([]);
  });

  it("a session directory that is a symbolic link", () => {
    const world = makeWorld();
    const elsewhere = scratchRoot();
    mkdirSync(stateBase(world), { mode: 0o700 });
    createSymlink(elsewhere, world.sessionDir);

    expect(pluginGuards(world)).toBe(false);

    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it("is still used below a shared temp directory that is sticky", () => {
    // The control for the cases above: a writable ancestor is refused for
    // being unprotected, not for being writable.
    const world = makeWorld();
    chmodSync(world.tmp, 0o1777);

    pluginGuards(world);

    expect(existsSync(heartbeat(world))).toBe(true);
  });
});
