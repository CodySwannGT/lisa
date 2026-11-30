/**
 * A two-channel world for the dispatcher's plugin-live stand-down.
 *
 * One disposable project whose dispatcher resolves a real guard and a probe,
 * a separate plugin directory holding its own copies, and the helpers that
 * play tool calls on either channel (CodySwannGT/lisa#5231).
 * @module tests/unit/hooks/support/plugin-live-world
 */
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { userInfo } from "node:os";
import path from "node:path";

import { expect } from "vitest";

import {
  BLOCK_INSTRUCTION_FILES,
  BLOCK_NO_VERIFY,
  BLOCKED,
  HOST_TREE,
  REPO_ROOT,
  installRealGuards,
  runFallback,
  scratchRoot,
} from "../../../helpers/enforcement-fallback-fixtures.js";
import { boundedSpawnSync } from "../../../helpers/io-latency-budget.js";

/** The dedupe library, in the tree every channel's copy is generated from. */
const LIBRARY = path.join(
  REPO_ROOT,
  "plugins",
  "src",
  "base",
  "hooks",
  "guard-dedupe.bash"
);

const LIBRARY_NAME = "guard-dedupe.bash";
const SESSION = "session-live";
export const HARMLESS = "ls -la";
export const BYPASS = "git commit --no-verify -m x";
export const DISPATCHER = "dispatcher";
const PLUGIN = "plugin";
export const BASH_TOOL = "Bash";
const COUNTER = "dispatcher-calls";
export const HEARTBEAT = "plugin-live";

/** Every guard the plugin channel registers in this world. */
const PLUGIN_ROSTER = [BLOCK_NO_VERIFY, BLOCK_INSTRUCTION_FILES] as const;

/**
 * A guard that records that it ran, then permits.
 *
 * It carries the same preamble the real guards do, so it sources the library
 * under test and behaves as a dual-channel guard on whichever channel runs it.
 */
const PROBE = `#!/usr/bin/env bash
set -euo pipefail
input="$(cat)"
lisa_guard_hook_dir="\${BASH_SOURCE[0]%/*}"
lisa_guard_dedupe_lib="$lisa_guard_hook_dir/guard-dedupe.bash"
if [ -r "$lisa_guard_dedupe_lib" ]; then
  . "$lisa_guard_dedupe_lib"
  trap 'lisa_guard_dedupe_record $?' EXIT
  lisa_guard_dedupe block-instruction-file-edits "$input"
fi
printf '%s\\n' "$LISA_PROBE_CHANNEL" >>"$LISA_PROBE_LOG"
exit 0
`;

/** A `node` that records being started and then fails. */
const NODE_SHIM = `#!/bin/bash
printf 'node\\n' >>"$LISA_PROBE_LOG"
exit 1
`;

/** One disposable project with a host guard tree and a separate plugin copy. */
export interface World {
  readonly root: string;
  readonly tmp: string;
  readonly log: string;
  readonly bin: string;
  readonly hostTree: string;
  readonly pluginHooks: string;
  readonly sessionDir: string;
}

/**
 * Build a project whose dispatcher resolves the real `block-no-verify` and a
 * probe, plus a plugin directory holding its own copy of both.
 * @returns The world
 */
export function makeWorld(): World {
  const root = scratchRoot();
  const tmp = scratchRoot();
  const hostTree = path.join(root, HOST_TREE);
  const pluginHooks = path.join(scratchRoot(), "plugin-cache", "hooks");
  const bin = path.join(root, "bin");
  const log = path.join(root, "probe.log");

  mkdirSync(bin);
  for (const dir of [hostTree, pluginHooks]) {
    installRealGuards(dir, [BLOCK_NO_VERIFY]);
    copyFileSync(LIBRARY, path.join(dir, LIBRARY_NAME));
    writeFileSync(path.join(dir, `${BLOCK_INSTRUCTION_FILES}.sh`), PROBE);
    chmodSync(path.join(dir, `${BLOCK_INSTRUCTION_FILES}.sh`), 0o755);
  }
  writeFileSync(path.join(bin, "node"), NODE_SHIM);
  chmodSync(path.join(bin, "node"), 0o755);
  writeFileSync(log, "");
  return {
    root,
    tmp,
    log,
    bin,
    hostTree,
    pluginHooks,
    sessionDir: path.join(
      realpathSync(tmp),
      `lisa-guard-memo-${userInfo().uid}`,
      SESSION
    ),
  };
}

/**
 * A PreToolUse payload for this world's session.
 * @param command - The shell command proposed
 * @param tool - Tool the call is for
 * @param session - Session the call belongs to
 * @returns The payload
 */
export function call(
  command: string,
  tool = BASH_TOOL,
  session = SESSION
): unknown {
  return {
    session_id: session,
    tool_name: tool,
    tool_input: { command },
  };
}

/**
 * Read which channels evaluated the probe, and whether Node started, since the
 * last read.
 * @param world - The world to read
 * @returns Log lines in order
 */
function drain(world: World): string[] {
  const lines = readFileSync(world.log, "utf-8").split("\n").filter(Boolean);

  writeFileSync(world.log, "");
  return lines;
}

/**
 * Run the dispatcher for one tool call.
 * @param world - The world the call happens in
 * @param payload - The tool call
 * @returns Exit status, output, and what ran
 */
export function dispatch(
  world: World,
  payload: unknown = call(HARMLESS)
): { status: number | null; output: string; ran: string[] } {
  const result = runFallback(payload, world.root, world.tmp, {
    LISA_PROBE_CHANNEL: DISPATCHER,
    LISA_PROBE_LOG: world.log,
    PATH: `${world.bin}${path.delimiter}${process.env.PATH ?? ""}`,
  });

  return { ...result, ran: drain(world) };
}

/**
 * Run the plugin channel's guards for one tool call, the way a harness runs
 * plugin hooks: each as its own process, never through the dispatcher.
 * @param world - The world the call happens in
 * @param payload - The tool call
 * @param roster - Guards the plugin registers
 * @returns Whether any plugin guard refused the call
 */
export function pluginGuards(
  world: World,
  payload: unknown = call(HARMLESS),
  roster: readonly string[] = PLUGIN_ROSTER
): boolean {
  const statuses = roster.map(
    guard =>
      boundedSpawnSync({
        label: "plugin channel guard",
        command: "/bin/bash",
        args: [path.join(world.pluginHooks, `${guard}.sh`)],
        input: JSON.stringify(payload),
        cwd: world.root,
        env: {
          ...process.env,
          TMPDIR: world.tmp,
          LISA_PROBE_CHANNEL: PLUGIN,
          LISA_PROBE_LOG: world.log,
          LISA_GUARD_MEMO_DIR: undefined,
          LISA_GUARD_DISPATCHED: undefined,
        },
      }).status
  );

  drain(world);
  return statuses.includes(BLOCKED);
}

/**
 * Play the opening of a session in which both channels fire, until the
 * dispatcher has the evidence it needs: the plugin's guards create the session
 * state, the dispatcher starts its counter on a full run, and the plugin's
 * guards then report having seen that counter.
 * @param world - The world to warm
 * @param roster - Guards the plugin registers
 */
export function warmBothChannels(
  world: World,
  roster: readonly string[] = PLUGIN_ROSTER
): void {
  pluginGuards(world, call(HARMLESS), roster);
  expect(dispatch(world).ran).toContain(DISPATCHER);
  pluginGuards(world, call(HARMLESS), roster);
}

/**
 * Path of the dispatcher's call counter for a tool.
 * @param world - The world
 * @param tool - Tool the counter belongs to
 * @returns Absolute path
 */
export function counter(world: World, tool = BASH_TOOL): string {
  return path.join(world.sessionDir, `${COUNTER}.${tool}`);
}

/**
 * Path of the heartbeat the plugin's `block-no-verify` leaves for Bash.
 * @param world - The world
 * @returns Absolute path
 */
export function heartbeat(world: World): string {
  return path.join(
    world.sessionDir,
    `${HEARTBEAT}.${BASH_TOOL}.${BLOCK_NO_VERIFY}`
  );
}

/**
 * How many calls the dispatcher has tallied for Bash: one mark per call.
 * @param world - The world
 * @returns The tally's length
 */
export function callsTallied(world: World): number {
  return readFileSync(counter(world), "utf-8").length;
}

/**
 * Write a heartbeat that is current by count and names the given directory.
 * @param world - The world
 * @param channel - Directory the heartbeat claims the guard ran from
 */
export function writeCurrentHeartbeat(world: World, channel: string): void {
  const calls = callsTallied(world);

  writeFileSync(heartbeat(world), `${calls}\t${channel}\n`);
}
