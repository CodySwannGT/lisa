/**
 * What counts as a shipped skill running a hook script.
 *
 * The registration audit lets a script go unregistered when a skill or command
 * tells the agent to run it. That has to mean a command, not a mention: a skill
 * that says "do not run this file" names the file and runs nothing, and reading
 * it as an invocation would let any sentence exempt a dead script
 * (CodySwannGT/lisa#5227). One reader serves both the support-module and the
 * entry-point channel, so every case below asserts both.
 * @module tests/unit/plugins/hook-registration-skill-invocation
 */
import fs from "node:fs";
import path from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { auditHookRegistration } from "../../../scripts/lib/hook-registration-audit.mjs";

import {
  materializeFixture,
  releaseFixtures,
} from "./support/hook-registration-fixture.js";

const SOURCE_HOOKS = "plugins/src/base/hooks";
const SKILL_DIR = "plugins/src/base/skills/says-it";
const MODULE = "skill-named.mjs";
const ENTRY_POINT = "skill-named.sh";

/** What the audit reports for a support module nothing runs. */
const MODULE_UNUSED = "support-module-orphan";

/** `it.each` title shared by the tables of references that are not a use. */
const NOT_COUNTED =
  "does not count one that %s, for a module or an entry point";

/** Per-test temp roots, removed after each test. */
const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

afterAll(() => {
  releaseFixtures();
});

/**
 * A copy of the tree with a support module and an entry point no manifest
 * registers, and one skill whose text is all that could reach them.
 * @param skillText - The skill's markdown
 * @returns Absolute path to the copy
 */
function treeWhereASkillSays(skillText: string): string {
  const root = materializeFixture(tempRoots);
  fs.writeFileSync(
    path.join(root, SOURCE_HOOKS, MODULE),
    "export const used = true;\n"
  );
  fs.writeFileSync(
    path.join(root, SOURCE_HOOKS, ENTRY_POINT),
    "#!/usr/bin/env bash\nexit 0\n"
  );
  fs.mkdirSync(path.join(root, SKILL_DIR), { recursive: true });
  fs.writeFileSync(path.join(root, SKILL_DIR, "SKILL.md"), skillText);
  return root;
}

/**
 * The violation kinds the audit records against the two added files.
 * @param skillText - The skill's markdown
 * @returns Kinds for the support module and for the entry point
 */
function kindsWhenASkillSays(skillText: string): {
  module: string[];
  entryPoint: string[];
} {
  const { violations } = auditHookRegistration(treeWhereASkillSays(skillText));
  return {
    module: violations.filter(v => v.hook === MODULE).map(v => v.kind),
    entryPoint: violations.filter(v => v.hook === ENTRY_POINT).map(v => v.kind),
  };
}

describe("a skill that runs a hook script", () => {
  it.each([
    [
      "an inline command",
      "Run `node hooks/skill-named.mjs` and `bash hooks/skill-named.sh`.\n",
    ],
    [
      "a fenced command",
      "Run:\n\n```bash\nnode hooks/skill-named.mjs\nbash hooks/skill-named.sh\n```\n",
    ],
    [
      "a tilde-fenced command",
      "Run:\n\n~~~\nnode hooks/skill-named.mjs\nbash hooks/skill-named.sh\n~~~\n",
    ],
  ])("counts %s as running the file", (_label, skillText) => {
    expect(kindsWhenASkillSays(skillText)).toEqual({
      module: [],
      entryPoint: [],
    });
  });
});

describe("a skill that only mentions a hook script", () => {
  it.each([
    [
      "names the file in prose",
      "Do not run skill-named.mjs or skill-named.sh.\n",
    ],
    [
      "writes its path in prose",
      "Do not run hooks/skill-named.mjs or hooks/skill-named.sh.\n",
    ],
    [
      "names the bare file as code",
      "Do not run `skill-named.mjs` or `skill-named.sh`.\n",
    ],
    [
      "runs a different file whose name starts the same",
      "Run `node hooks/skill-named.mjs.bak` and `bash hooks/skill-named.sh.bak`.\n",
    ],
    [
      "writes its path after a fenced block has closed",
      "```bash\necho hello\n```\n\nDo not run hooks/skill-named.mjs or hooks/skill-named.sh.\n",
    ],
  ])(NOT_COUNTED, (_label, skillText) => {
    expect(kindsWhenASkillSays(skillText)).toEqual({
      module: [MODULE_UNUSED],
      entryPoint: ["unregistered-entry-point"],
    });
  });
});

describe("a skill that forbids running a hook script", () => {
  it.each([
    [
      "says do not run",
      "Do not run `node hooks/skill-named.mjs` or `bash hooks/skill-named.sh`.\n",
    ],
    [
      "says never invoke",
      "Never invoke `hooks/skill-named.mjs` directly, and never invoke `hooks/skill-named.sh`.\n",
    ],
    [
      "says must not be run by hand, one file per sentence",
      "You must not run `hooks/skill-named.mjs` by hand. You should not call `hooks/skill-named.sh` either.\n",
    ],
    [
      "puts a bare never in front of the path",
      "Use the wrapper, never `hooks/skill-named.mjs`, and never `hooks/skill-named.sh`.\n",
    ],
    [
      "forbids it in a comment inside a fenced block",
      "```bash\n# do not run hooks/skill-named.mjs here\n# never run hooks/skill-named.sh here\n```\n",
    ],
  ])(NOT_COUNTED, (_label, skillText) => {
    expect(kindsWhenASkillSays(skillText)).toEqual({
      module: [MODULE_UNUSED],
      entryPoint: ["unregistered-entry-point"],
    });
  });

  it.each([
    [
      "a clause break",
      "Do not run `hooks/skill-named.mjs`; run `bash hooks/skill-named.sh` instead.\n",
    ],
    [
      "a comma and a new verb",
      "Do not run `hooks/skill-named.mjs`, run `bash hooks/skill-named.sh` instead.\n",
    ],
    [
      "a sentence break",
      "Never invoke `hooks/skill-named.mjs`. Run `bash hooks/skill-named.sh`.\n",
    ],
    [
      "a fenced comment after the command",
      "```bash\nbash hooks/skill-named.sh # never run hooks/skill-named.mjs\n```\n",
    ],
  ])(
    "counts only the file that is used when a line forbids one and uses the other across %s",
    (_label, skillText) => {
      expect(kindsWhenASkillSays(skillText)).toEqual({
        module: [MODULE_UNUSED],
        entryPoint: [],
      });
    }
  );

  it.each([
    [
      "a negation that comes after the command",
      "Run `node hooks/skill-named.mjs` and `bash hooks/skill-named.sh`; they never fail.\n",
    ],
    [
      "a negation about something else",
      "If the tree is not clean, run `node hooks/skill-named.mjs` and `bash hooks/skill-named.sh`.\n",
    ],
    [
      "a reminder not to forget it",
      "Do not forget to run `node hooks/skill-named.mjs` and `bash hooks/skill-named.sh`.\n",
    ],
    [
      "a reminder never to skip it",
      "Never skip running `node hooks/skill-named.mjs` and `bash hooks/skill-named.sh`.\n",
    ],
    [
      "a fenced command that prints a prohibition about something else first",
      "```bash\nprintf '%s\\n' 'Do not run the old wrapper' && node hooks/skill-named.mjs && bash hooks/skill-named.sh\n```\n",
    ],
    [
      "a prohibition in the previous sentence",
      "Do not skip this step. Run `node hooks/skill-named.mjs` and `bash hooks/skill-named.sh`.\n",
    ],
  ])("still counts a command with %s", (_label, skillText) => {
    expect(kindsWhenASkillSays(skillText)).toEqual({
      module: [],
      entryPoint: [],
    });
  });
});
