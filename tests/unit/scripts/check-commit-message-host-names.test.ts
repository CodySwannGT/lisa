/**
 * A commit message that names a host project is refused when it is committed
 * (#5238), in this repository only.
 *
 * The check runs from `.husky/commit-msg`, above the managed guardrails block,
 * so it is never shipped to a host project. It uses the tracker-write guard's
 * matcher, so the fixture name is supplied the same way.
 *
 * Fixtures use the suite's invented name, never a real host identity.
 * @module tests/unit/scripts/check-commit-message-host-names
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { keptText } from "../../../scripts/check-commit-message-host-names.mjs";
import { boundedSpawnSync } from "../../helpers/io-latency-budget.js";
import {
  FIXTURE_NAME,
  fixtureEnv,
  scratch,
} from "../../support/host-name-guard-fixture.js";

const SCRIPT = path.resolve("scripts/check-commit-message-host-names.mjs");
const TRAILERS = [
  "Work-Item: CodySwannGT/lisa#5238",
  "Co-Authored-By: Claude <noreply@anthropic.com>",
].join("\n");
const SCISSORS = "# ------------------------ >8 ------------------------";

/**
 * Run the check on one commit message.
 * @param message - The message file's contents.
 * @param projectDir - Where the name list is looked for; this repository by default.
 * @returns Exit status and what was printed.
 */
const check = (
  message: string,
  projectDir?: string
): { status: number; output: string } => {
  const file = path.join(scratch(), "COMMIT_EDITMSG");
  writeFileSync(file, message, "utf8");
  const result = boundedSpawnSync({
    label: "check-commit-message-host-names",
    command: process.execPath,
    args: [SCRIPT, file, ...(projectDir === undefined ? [] : [projectDir])],
    cwd: scratch(),
    env: { ...fixtureEnv(), LISA_DOWNSTREAM_NAMES: FIXTURE_NAME },
  });
  return {
    status: result.status ?? -1,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
};

describe("check-commit-message-host-names (#5238)", () => {
  it("refuses a subject that names the term, saying where and what", () => {
    const result = check(`fix: match ${FIXTURE_NAME} paths\n\n${TRAILERS}\n`);
    expect(result.status).toBe(1);
    expect(result.output).toContain("Commit blocked");
    expect(result.output).toContain(`line 1: "${FIXTURE_NAME}"`);
  });

  it("refuses a body line that names the term, at its own line number", () => {
    const result = check(
      `fix: match nested paths\n\n# a comment\nSeen in ${FIXTURE_NAME}.\n\n${TRAILERS}\n`
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain(`line 4: "${FIXTURE_NAME}"`);
  });

  it("refuses a # line that names the term, because -m and -F commit it", () => {
    const result = check(
      `fix: match nested paths\n\n#12 was first seen in ${FIXTURE_NAME}\n\n${TRAILERS}\n`
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain(`line 3: "${FIXTURE_NAME}"`);
  });

  it("allows a message naming Lisa, its own work item and a vendor endpoint", () => {
    expect(
      check(
        `fix(hooks): check closing comments in Lisa\n\nCodySwannGT/lisa#5238 and https://github.com/CodySwannGT/lisa/pull/5237.\nThe access layer posts to https://api.linear.app/graphql today.\n\n${TRAILERS}\n`
      )
    ).toEqual({ status: 0, output: "" });
  });

  it("ignores the diff under the scissors line", () => {
    expect(
      check(
        `fix: match nested paths\n\n${TRAILERS}\n# On branch fix/plain\n${SCISSORS}\n-removed a mention of ${FIXTURE_NAME}\n`
      )
    ).toEqual({ status: 0, output: "" });
  });

  it("finds the scissors line under another core.commentChar", () => {
    expect(
      check(
        `fix: match nested paths\n\n${TRAILERS}\n${SCISSORS.replace("#", ";")}\n-removed a mention of ${FIXTURE_NAME}\n`
      )
    ).toEqual({ status: 0, output: "" });
  });

  it("keeps every line above the scissors line, comments included", () => {
    expect(keptText(`a\n# b\nc\n${SCISSORS}\nd\n`)).toBe("a\n# b\nc");
  });

  it("allows the commit and says so when the name list is not built", () => {
    const result = check(`fix: match ${FIXTURE_NAME} paths\n`, scratch());
    expect(result.status).toBe(0);
    expect(result.output).toContain("NOT being checked");
  });
});

describe("where the check is wired (#5238)", () => {
  const marker = "# BEGIN: AI GUARDRAILS";
  const call = "scripts/check-commit-message-host-names.mjs";

  it("runs from this repository's commit-msg hook, above the managed block", () => {
    const hook = readFileSync(".husky/commit-msg", "utf8");
    const at = hook.indexOf(call);
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(hook.indexOf(marker));
  });

  it("is not in the hook shipped to host projects", () => {
    expect(
      readFileSync("typescript/copy-contents/.husky/commit-msg", "utf8")
    ).not.toContain(call);
  });
});
