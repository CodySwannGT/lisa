/**
 * The dispatcher's plugin-live stand-down refuses evidence it cannot check.
 *
 * Each case starts from a session in which the dispatcher WOULD stand down,
 * spoils one piece of the evidence, and requires the guards to run and refuse
 * (CodySwannGT/lisa#5231).
 * @module tests/unit/hooks/enforcement-fallback-plugin-live-evidence
 */
import { chmodSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createSymlink } from "../../support/borrowed-node-modules.mjs";

import {
  BLOCKED,
  cleanupScratchRoots,
} from "../../helpers/enforcement-fallback-fixtures.js";
import {
  BYPASS,
  type World,
  call,
  counter,
  dispatch,
  heartbeat,
  makeWorld,
  pluginGuards,
  warmBothChannels,
  writeCurrentHeartbeat,
} from "./support/plugin-live-world.js";

afterEach(cleanupScratchRoots);

// Each entry spoils one piece of otherwise valid evidence.
const spoilers: ReadonlyArray<
  readonly [name: string, spoil: (world: World) => void]
> = [
  [
    "a heartbeat is not a counter and a directory",
    world => writeFileSync(heartbeat(world), "garbage\n"),
  ],
  ["a heartbeat is empty", world => writeFileSync(heartbeat(world), "")],
  ["a heartbeat is missing", world => rmSync(heartbeat(world))],
  [
    "a heartbeat claims a call the dispatcher has not made yet",
    world => writeFileSync(heartbeat(world), `999\t${world.pluginHooks}\n`),
  ],
  [
    "a heartbeat names the dispatcher's own guard tree",
    world => writeCurrentHeartbeat(world, world.hostTree),
  ],
  [
    "a heartbeat names a directory that holds no guards",
    world => writeCurrentHeartbeat(world, path.join(world.root, "gone")),
  ],
  [
    "a heartbeat names a relative directory",
    world => writeCurrentHeartbeat(world, "plugin-cache/hooks"),
  ],
  [
    "a heartbeat is a symbolic link",
    world => {
      // The link points at a copy that would be accepted as a regular file.
      const real = path.join(world.root, "planted-heartbeat");
      copyFileSync(heartbeat(world), real);
      rmSync(heartbeat(world));
      createSymlink(real, heartbeat(world));
    },
  ],
  ["the call counter is missing", world => rmSync(counter(world))],
  [
    "the call counter is not a number",
    world => writeFileSync(counter(world), "many\n"),
  ],
  [
    "the session's state directory is writable by other users",
    world => chmodSync(world.sessionDir, 0o777),
  ],
  [
    "the state directory is writable by the group",
    world => chmodSync(path.dirname(world.sessionDir), 0o770),
  ],
];

describe("spoiled evidence", () => {
  it.each(spoilers)("runs the guards when %s", (_name, spoil) => {
    const world = makeWorld();
    warmBothChannels(world);
    // Control: without the spoiler this very call would stand down.
    expect(dispatch(world).ran).toEqual([]);
    pluginGuards(world);

    spoil(world);
    const result = dispatch(world, call(BYPASS));

    expect(result.status, result.output).toBe(BLOCKED);
  });
});
