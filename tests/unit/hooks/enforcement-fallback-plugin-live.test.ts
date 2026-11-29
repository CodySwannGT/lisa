/**
 * The dispatcher stands down when the plugin's guards are live, and only then.
 *
 * The repository dispatcher exists for a session with no plugin. Where the
 * plugin's own guards run on the same tool call, repeating them measured about
 * 700 ms per call, so the dispatcher exits early on proof of that — a
 * heartbeat written by each guard it did not start (CodySwannGT/lisa#5231).
 *
 * These cases pin both directions: the early exit happens, and nothing short
 * of fresh, checkable evidence for every dispatched guard can cause it.
 * @module tests/unit/hooks/enforcement-fallback-plugin-live
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import {
  BLOCK_INSTRUCTION_FILES,
  BLOCK_NO_VERIFY,
  BLOCKED,
  cleanupScratchRoots,
} from "../../helpers/enforcement-fallback-fixtures.js";
import {
  BASH_TOOL,
  BYPASS,
  DISPATCHER,
  HARMLESS,
  HEARTBEAT,
  call,
  counter,
  dispatch,
  heartbeat,
  makeWorld,
  pluginGuards,
  warmBothChannels,
} from "./support/plugin-live-world.js";

afterEach(cleanupScratchRoots);

describe("plugin live", () => {
  it("exits early without running a guard or starting Node", () => {
    const world = makeWorld();
    warmBothChannels(world);

    const result = dispatch(world);

    expect(result.status, result.output).toBe(0);
    expect(result.ran).toEqual([]);
    expect(result.output).toBe("");
  });

  it("leaves a bypass to the plugin channel instead of evaluating it again", () => {
    const world = makeWorld();
    warmBothChannels(world);

    const result = dispatch(world, call(BYPASS));

    expect(result.status, result.output).toBe(0);
    expect(result.ran).toEqual([]);
    expect(pluginGuards(world, call(BYPASS))).toBe(true);
  });

  it("keeps standing down for as long as the plugin keeps firing", () => {
    const world = makeWorld();
    warmBothChannels(world);

    const ran = [1, 2, 3, 4, 5].flatMap(() => {
      const result = dispatch(world);
      pluginGuards(world);
      return result.ran;
    });

    expect(ran).toEqual([]);
  });

  it("tolerates a guard the plugin runs only on some calls", () => {
    const world = makeWorld();
    warmBothChannels(world);
    // `block-no-verify` last ran long ago; the probe keeps running.
    writeFileSync(heartbeat(world), `0\t${world.pluginHooks}\n`);
    const everyCall = [BLOCK_INSTRUCTION_FILES];

    const ran = [1, 2, 3, 4].flatMap(() => {
      const result = dispatch(world);
      pluginGuards(world, call(HARMLESS), everyCall);
      return result.ran;
    });

    expect(ran).toEqual([]);
  });

  it("still advances its call counter on the fast path", () => {
    const world = makeWorld();
    warmBothChannels(world);
    const before = Number(readFileSync(counter(world)));

    dispatch(world);

    expect(Number(readFileSync(counter(world)))).toBe(before + 1);
  });
});

describe("plugin absent", () => {
  it("runs the guards on every call and still refuses a bypass", () => {
    const world = makeWorld();

    const harmless = [1, 2, 3, 4].map(() => dispatch(world));
    const bypass = dispatch(world, call(BYPASS));

    for (const result of harmless) {
      expect(result.status, result.output).toBe(0);
      expect(result.ran).toContain(DISPATCHER);
    }
    expect(bypass.status, bypass.output).toBe(BLOCKED);
    expect(bypass.output).toContain("Blocked");
  });

  it("never lets the guards it starts vouch for a plugin", () => {
    const world = makeWorld();

    for (const _ of [1, 2, 3, 4]) dispatch(world);

    const state = readdirSync(world.sessionDir);
    expect(state.filter(name => name.startsWith(HEARTBEAT))).toEqual([]);
    expect(state).toContain(`dispatched.${BASH_TOOL}.${BLOCK_NO_VERIFY}`);
  });
});

describe("uncertain", () => {
  it("runs the guards again once the plugin stops firing", () => {
    const world = makeWorld();
    warmBothChannels(world);

    const afterStop = [1, 2, 3].map(() => dispatch(world));
    const bypass = dispatch(world, call(BYPASS));

    expect(afterStop[2]?.ran).toContain(DISPATCHER);
    expect(bypass.status, bypass.output).toBe(BLOCKED);
  });

  it("keeps running when the plugin carries only part of the roster", () => {
    const world = makeWorld();
    // The plugin registers the probe and not `block-no-verify`.
    const partial = [BLOCK_INSTRUCTION_FILES];
    warmBothChannels(world, partial);
    dispatch(world);
    pluginGuards(world, call(HARMLESS), partial);

    const result = dispatch(world, call(BYPASS));

    expect(result.status, result.output).toBe(BLOCKED);
  });

  it("does not accept another session's heartbeat", () => {
    const world = makeWorld();
    warmBothChannels(world);

    const result = dispatch(world, call(HARMLESS, BASH_TOOL, "session-other"));

    expect(result.ran).toContain(DISPATCHER);
  });

  it("does not accept heartbeats written for a different tool", () => {
    const world = makeWorld();
    warmBothChannels(world);
    // The dispatcher builds its own history for Write; the plugin has none.
    const write = call(HARMLESS, "Write");

    const results = [1, 2, 3].map(() => dispatch(world, write));

    expect(
      readdirSync(world.sessionDir).filter(name =>
        name.startsWith(`${HEARTBEAT}.Write`)
      )
    ).toEqual([]);
    expect(existsSync(counter(world, "Write"))).toBe(true);
    for (const result of results) expect(result.ran).toContain(DISPATCHER);
  });

  it("stands down on a tool the plugin scopes a shell-only guard away from", () => {
    const world = makeWorld();
    warmBothChannels(world);
    // On Write the plugin registers the probe and not `block-no-verify`,
    // which it has already run for Bash.
    const write = call(HARMLESS, "Write");
    const scoped = [BLOCK_INSTRUCTION_FILES];
    pluginGuards(world, write, scoped);
    expect(dispatch(world, write).ran).toContain(DISPATCHER);
    pluginGuards(world, write, scoped);

    const result = dispatch(world, write);

    expect(result.status, result.output).toBe(0);
    expect(result.ran).toEqual([]);
  });

  it("runs the guards when the payload names no session", () => {
    const world = makeWorld();
    warmBothChannels(world);

    const result = dispatch(world, {
      tool_name: BASH_TOOL,
      tool_input: { command: HARMLESS },
    });

    expect(result.ran).toContain(DISPATCHER);
  });
});
