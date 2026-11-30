/**
 * `block-host-name-leak` reads the text that closing, merging and reviewing
 * publish (#5238).
 *
 * A closing comment, a merge commit's subject and body, and a review body are
 * read by people exactly as an issue body is, and the guard looked at none of
 * them. These cases pin each flag spelling `gh` accepts, and the two options
 * that mean something else on these verbs: `-m` is `--merge` on `gh pr merge`
 * and `--comment` is a switch on `gh pr review`, so neither may swallow the
 * `--repo` that follows it.
 *
 * Fixtures use the suite's invented name, never a real host identity.
 * @module tests/unit/hooks/block-host-name-leak-verbs
 */
import { describe, expect, it } from "vitest";
import {
  EXIT_ALLOWED,
  EXIT_BLOCKED,
  FIXTURE_NAME,
  bodyFile,
  runHook,
} from "../../support/host-name-guard-fixture.js";

const LISA = "--repo CodySwannGT/lisa";
const TEXT = `seen in ${FIXTURE_NAME}`;
const ISSUE_CLOSE = "gh issue close";
const PR_CLOSE = "gh pr close";
const PR_MERGE = "gh pr merge";
const PR_REVIEW = "gh pr review";
const COMMENT = "--comment";
const BODY = "--body";

describe("it inspects closing, merging and reviewing text (#5238)", () => {
  it.each([
    [ISSUE_CLOSE, COMMENT, `--comment "${TEXT}"`],
    [ISSUE_CLOSE, COMMENT, `--comment="${TEXT}"`],
    [ISSUE_CLOSE, "-c", `-c "${TEXT}"`],
    [ISSUE_CLOSE, "-c", `-c"${TEXT}"`],
    [ISSUE_CLOSE, COMMENT, `--reason completed --comment "${TEXT}"`],
    [PR_CLOSE, COMMENT, `--comment "${TEXT}"`],
    [PR_CLOSE, "-c", `--delete-branch -c "${TEXT}"`],
    ["gh issue reopen", COMMENT, `--comment "${TEXT}"`],
    ["gh pr reopen", "-c", `-c "${TEXT}"`],
    [PR_MERGE, BODY, `--merge --body "${TEXT}"`],
    [PR_MERGE, "-b", `--squash -b "${TEXT}"`],
    [PR_MERGE, "--subject", `--merge --subject "${TEXT}"`],
    [PR_MERGE, "-t", `--merge -t "${TEXT}"`],
    [PR_MERGE, BODY, `-m --body "${TEXT}"`],
    [PR_REVIEW, BODY, `--approve --body "${TEXT}"`],
    [PR_REVIEW, "-b", `--request-changes -b "${TEXT}"`],
    [PR_REVIEW, BODY, `--comment --body "${TEXT}"`],
  ])("refuses %s naming the term in %s (%s)", (write, origin, options) => {
    const result = runHook(`${write} 7 ${LISA} ${options}`);
    expect(result.status).toBe(EXIT_BLOCKED);
    expect(result.output).toContain(
      `${write}: ${origin}:1 — "${FIXTURE_NAME}"`
    );
  });

  it.each([
    [PR_MERGE, "--merge --body-file"],
    [PR_MERGE, "--merge -F"],
    [PR_REVIEW, "--comment --body-file"],
    [PR_REVIEW, "--approve -F"],
  ])("refuses %s naming the term in the file after %s", (write, flag) => {
    const file = bodyFile(`First line.\n${TEXT}\n`);
    const result = runHook(`${write} 7 ${LISA} ${flag} ${file}`);
    expect(result.status).toBe(EXIT_BLOCKED);
    expect(result.output).toContain(`${write}: ${file}:2`);
  });

  it.each([
    ["a close with a clean comment", `gh issue close 7 ${LISA} -c "done"`],
    ["a close with no comment", `gh pr close 7 ${LISA} --delete-branch`],
    ["a reopen with a clean comment", `gh pr reopen 7 ${LISA} -c "again"`],
    ["a merge with no text", `gh pr merge 7 ${LISA} --merge --auto`],
    ["a review with a clean body", `gh pr review 7 ${LISA} -a -b "thanks"`],
  ])("allows %s", (_label, command) => {
    expect(runHook(command)).toMatchObject({
      status: EXIT_ALLOWED,
      output: "",
    });
  });

  it.each([
    // `-m` is `--merge` here. Read as "message", it took `--repo` as its value
    // and the host target was lost.
    [
      "a merge in a host project after -m",
      `gh pr merge 7 -m --repo acme/widgets --body "${TEXT}"`,
    ],
    // `--comment` is a switch on review, a value on close.
    [
      "a review in a host project after --comment",
      `gh pr review 7 --comment --repo acme/widgets --body "${TEXT}"`,
    ],
    [
      "a close in a host project",
      `gh issue close 7 --repo acme/widgets --comment "${TEXT}"`,
    ],
    [
      "a close whose issue is a host project URL",
      `gh issue close https://github.com/acme/widgets/issues/7 --comment "${TEXT}"`,
    ],
    [
      "a merge whose pull request is a host project URL",
      `gh pr merge https://github.com/acme/widgets/pull/7 --merge --body "${TEXT}"`,
    ],
  ])("allows %s to name itself", (_label, command) => {
    expect(runHook(command).status).toBe(EXIT_ALLOWED);
  });

  it("refuses a merge whose pull request URL is this repository, whatever --repo says", () => {
    const result = runHook(
      `gh pr merge https://github.com/CodySwannGT/lisa/pull/7 --repo acme/widgets --merge --body "${TEXT}"`
    );
    expect(result.status).toBe(EXIT_BLOCKED);
    expect(result.output).toContain(`gh pr merge: --body:1`);
  });
});
