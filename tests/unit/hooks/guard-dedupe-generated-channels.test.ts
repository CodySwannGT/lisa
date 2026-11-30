/**
 * Real distributed channels must agree on bytes, including ownership banners.
 * @module tests/unit/hooks/guard-dedupe-generated-channels
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const HOST_HOOKS = "all/copy-overwrite/scripts/lisa-hooks";
const PLUGIN_HOOKS = "plugins/lisa/hooks";
const SHARED_FILES = [
  "block-no-verify.sh",
  "block-instruction-file-edits.sh",
  "block-managed-file-edits.sh",
  "block-blind-automerge.sh",
  "worktree-binding-guard.sh",
  "worktree-binding-guard.mjs",
  "parity-safety-net-heredoc.py",
  "guard-dedupe.bash",
];

describe("generated guard channels", () => {
  it.each(SHARED_FILES)("ships byte-identical %s to both channels", file => {
    expect(readFileSync(path.join(HOST_HOOKS, file))).toEqual(
      readFileSync(path.join(PLUGIN_HOOKS, file))
    );
  });
});
