/**
 * Pins the removal of the `block-masked-exit-status` hook
 * (CodySwannGT/lisa#5225).
 *
 * The hook started before every shell command to stop one agent misreading
 * `$?` after a filtered pipeline. That mistake never reaches a commit, push or
 * merge on its own, so the proportion principle retired the control and left
 * the guidance to the always-loaded `falsifiable-checks` rule. This suite
 * fails if any agent's plugin ships or registers the hook again.
 * @module tests/unit/plugins/retired-masked-exit-status-hook
 */
import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { REPO_ROOT } from "../../../scripts/lib/hook-registration-audit.mjs";
import { shouldShipScript } from "../../../scripts/lib/per-agent-hook-filter.mjs";

/** The retired hook's script name. */
const RETIRED_SCRIPT = "block-masked-exit-status.sh";

/** The retired hook's name without an extension, as an adapter would carry it. */
const RETIRED_STEM = "block-masked-exit-status";

/** Every agent the per-agent hook filter knows. */
const AGENTS = [
  "claude",
  "codex",
  "cursor",
  "agy",
  "copilot",
  "devin",
] as const;

/** Manifest files, relative to a plugin directory, that can register a hook. */
const MANIFESTS = [
  ".claude-plugin/plugin.json",
  ".codex-plugin/hooks.json",
  "hooks/hooks.json",
  "hooks.json",
];

/**
 * The generator source plus every generated plugin directory.
 * @returns Absolute plugin directory paths.
 */
function pluginDirectories(): readonly string[] {
  const pluginsRoot = path.join(REPO_ROOT, "plugins");
  const generated = fs
    .readdirSync(pluginsRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name.startsWith("lisa"))
    .map(entry => path.join(pluginsRoot, entry.name));
  return [path.join(pluginsRoot, "src", "base"), ...generated];
}

/**
 * Plugin directories that ship a file belonging to the retired hook.
 * @returns Repository-relative paths of the offending files.
 */
function shippedCopies(): readonly string[] {
  return pluginDirectories().flatMap(directory => {
    const hooksDirectory = path.join(directory, "hooks");
    if (!fs.existsSync(hooksDirectory)) return [];
    return fs
      .readdirSync(hooksDirectory)
      .filter(name => name.startsWith(RETIRED_STEM))
      .map(name => path.relative(REPO_ROOT, path.join(hooksDirectory, name)));
  });
}

/**
 * Manifests that still name the retired hook.
 * @returns Repository-relative paths of the offending manifests.
 */
function registeringManifests(): readonly string[] {
  return pluginDirectories().flatMap(directory =>
    MANIFESTS.map(manifest => path.join(directory, manifest))
      .filter(file => fs.existsSync(file))
      .filter(file => fs.readFileSync(file, "utf8").includes(RETIRED_STEM))
      .map(file => path.relative(REPO_ROOT, file))
  );
}

describe("the retired block-masked-exit-status hook", () => {
  it("finds the plugin directories it is meant to inspect", () => {
    const directories = pluginDirectories();
    expect(directories.length).toBeGreaterThan(5);
    expect(
      directories.some(directory =>
        fs.existsSync(path.join(directory, "hooks", "block-no-verify.sh"))
      )
    ).toBe(true);
  });

  it("is shipped in no plugin directory", () => {
    expect(shippedCopies()).toEqual([]);
  });

  it("is registered in no agent's manifest", () => {
    expect(registeringManifests()).toEqual([]);
  });

  it("has no per-agent ship rule left behind", () => {
    // An unlisted script falls back to the filter's default for every agent,
    // so a leftover entry is the only way these answers could differ from an
    // unknown script's.
    const unknown = "never-existed-hook.sh";
    AGENTS.forEach(agent => {
      expect(shouldShipScript(RETIRED_SCRIPT, agent)).toBe(
        shouldShipScript(unknown, agent)
      );
    });
  });
});
