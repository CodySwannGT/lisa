/**
 * `block-host-name-leak` must not refuse a command that writes nothing.
 *
 * The guard exists to stop a host name being published in a tracker write. A
 * read publishes nothing, and a guard that refuses reads is one agents learn
 * to work around. The first case here is the command that was actually
 * refused (#5229); the rest pin the line between a read and a write so that
 * loosening one does not loosen the other.
 *
 * Fixtures use the suite's invented name, never a real host identity.
 * @module tests/unit/hooks/block-host-name-leak-reads
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { boundedSpawnSync } from "../../helpers/io-latency-budget.js";
import {
  SCRIPT_PATH,
  EXIT_BLOCKED,
  EXIT_ALLOWED,
  FIXTURE_NAME,
  PROJECT_DIR,
  fixtureEnv,
  runHook,
} from "../../support/host-name-guard-fixture.js";

/**
 * The command that was refused as a "tracker write" although it writes nothing
 * (#5229): a loop that reads issues and looks up each parent with a GraphQL
 * query. Kept in the shape it was typed, pipes and all.
 */
const OBSERVED_READ_LOOP = [
  `for n in 5215 5219; do echo "=== #$n";`,
  `gh issue view $n --repo CodySwannGT/lisa --json title,labels,body,state | jq -r '.title' | head -120;`,
  `gh api graphql -f query='query($n:Int!){repository(owner:"CodySwannGT",name:"lisa"){issue(number:$n){parent{number title state}}}}' -F n=$n --jq '.data.repository.issue.parent';`,
  `done; echo "--- open epics";`,
  `gh issue list --repo CodySwannGT/lisa --label type:Epic --state open --json number,title | jq -r '.[] | .title'`,
].join(" ");

/** A query that only reads, with a visible field that names the fixture. */
const READ_QUERY_NAMING_THE_TERM = `gh api graphql -f query='query($n:Int!){repository(owner:"CodySwannGT",name:"lisa"){issue(number:$n){title}}}' -f title=${FIXTURE_NAME}`;
/** What a refusal adds when quoting a variable is all that is needed. */
const QUOTING_HINT = "QUOTE THE VARIABLE";

/**
 * Run the Antigravity adapter against one command.
 * @param command - The command the agent is about to run.
 * @returns The adapter's allow/deny decision.
 */
const runAgyAdapter = (
  command: string
): { decision: string; reason?: string } => {
  const result = boundedSpawnSync({
    label: "host-name guard agy adapter",
    command: "/bin/bash",
    args: [path.join(path.dirname(SCRIPT_PATH), "block-host-name-leak.agy.sh")],
    cwd: PROJECT_DIR,
    input: JSON.stringify({
      toolCall: { name: "run_command", args: { CommandLine: command } },
    }),
    env: {
      ...fixtureEnv(),
      GH_TOKEN: "local-fixture-no-network-token",
      GH_PROMPT_DISABLED: "1",
      CLAUDE_PROJECT_DIR: PROJECT_DIR,
      LISA_DOWNSTREAM_NAMES: FIXTURE_NAME,
    },
  });
  return JSON.parse(String(result.stdout).trim()) as {
    decision: string;
    reason?: string;
  };
};

describe("it does not treat a read as a write (#5229)", () => {
  it("allows the read-only loop that was refused as a tracker write", () => {
    expect(runHook(OBSERVED_READ_LOOP)).toMatchObject({
      status: EXIT_ALLOWED,
      output: "",
    });
  });

  it("allows the same loop through the Antigravity adapter", () => {
    expect(runAgyAdapter(OBSERVED_READ_LOOP).decision).toBe("allow");
  });

  it.each([
    [
      "a chain of tracker reads",
      `gh issue view 1 --repo CodySwannGT/lisa --json title && gh pr view 2 --json title; gh pr checks 2; gh pr diff 2; gh pr list; gh run list --limit 3; gh run view 4; gh run watch 4`,
    ],
    [
      "a loop of issue reads",
      `for n in 1 2 3; do gh issue view $n --repo CodySwannGT/lisa --json title; done`,
    ],
    [
      "gh api GET naming the term in a field",
      `gh api -X GET search/issues -f q="${FIXTURE_NAME} in:body"`,
    ],
    [
      "a GraphQL search whose variable is called title",
      `gh api graphql -f query='query($title:String!){search(query:$title,type:ISSUE,first:5){issueCount}}' -f title="${FIXTURE_NAME}"`,
    ],
    [
      "git reads naming the term",
      `git log --oneline --grep ${FIXTURE_NAME} && git status; git show HEAD; git diff`,
    ],
    [
      "a looped gh api write whose -F field is a plain value",
      `for n in 1 2; do gh api repos/CodySwannGT/lisa/issues/$n/labels -F n=$n; done`,
    ],
    [
      "a read-only query whose variable is quoted",
      `${READ_QUERY_NAMING_THE_TERM} -F n="$n"`,
    ],
    [
      "a read-only query whose whole field is quoted",
      `${READ_QUERY_NAMING_THE_TERM} -F "n=$n"`,
    ],
    [
      "a read-only query whose variable is a quoted command substitution",
      `${READ_QUERY_NAMING_THE_TERM} -F n="$(git rev-list --count HEAD)" -F m="\`date +%s\`"`,
    ],
    [
      "a read-only query whose unquoted variable sits beside no host name",
      `gh api graphql -f query='query($n:Int!){viewer{login}}' -f title="plain words" -F n=$n`,
    ],
  ])("allows %s", (_label, command) => {
    expect(runHook(command).status).toBe(EXIT_ALLOWED);
  });

  it.each([
    [
      "a comment chained after a read",
      `gh issue view 1 --repo CodySwannGT/lisa; gh issue comment 1 --repo CodySwannGT/lisa --body "seen in ${FIXTURE_NAME}"`,
    ],
    [
      "a comment inside a loop of reads",
      `for n in 1 2; do gh issue view $n --repo CodySwannGT/lisa; gh issue comment $n --repo CodySwannGT/lisa --body "seen in ${FIXTURE_NAME}"; done`,
    ],
  ])("still refuses %s, naming the write and the text", (_label, command) => {
    const result = runHook(command);
    expect(result.status).toBe(EXIT_BLOCKED);
    expect(result.output).toContain(
      `gh issue comment: --body:1 — "${FIXTURE_NAME}"`
    );
    expect(runAgyAdapter(command)).toMatchObject({
      decision: "deny",
      reason: expect.stringContaining("gh issue comment: --body:1"),
    });
  });

  it.each([
    [
      "a GraphQL mutation",
      `gh api graphql -f query='mutation($b:String!){addComment(input:{subjectId:"x",body:$b}){clientMutationId}}' -f body="${FIXTURE_NAME}"`,
    ],
    [
      "a GraphQL document the guard cannot see",
      `gh api graphql -F query=@doc.graphql -f body="${FIXTURE_NAME}"`,
    ],
    [
      "a GraphQL document built from an expansion",
      `gh api graphql -f query="$DOCUMENT" -f body="${FIXTURE_NAME}"`,
    ],
    [
      "a write whose verb is an expansion",
      `gh issue $verb 1 --repo CodySwannGT/lisa --body "${FIXTURE_NAME}"`,
    ],
    [
      // The word may expand to `--input=<file>` or any other option.
      "a GraphQL call with an unresolved option word beside a literal query",
      `gh api graphql $EXTRA -f query='{viewer{login}}' -f body=${FIXTURE_NAME}`,
    ],
    [
      // The whole field may expand to a second `query=` document.
      "a GraphQL call with an unresolved field beside a literal query",
      `gh api graphql -f query='{viewer{login}}' -f $FIELD -f body=${FIXTURE_NAME}`,
    ],
  ])("still inspects %s", (_label, command) => {
    const result = runHook(command);
    expect(result.status).toBe(EXIT_BLOCKED);
    // Quoting would not make any of these a read, so none is told to quote.
    expect(result.output).not.toContain(QUOTING_HINT);
  });

  it("inspects a read-only query beside an unquoted variable, and says to quote it", () => {
    // Unquoted, `$n` may split into `--input f` or a second `query=`.
    const command = `${READ_QUERY_NAMING_THE_TERM} -F n=$n`;
    const result = runHook(command);
    expect(result.status).toBe(EXIT_BLOCKED);
    expect(result.output).toContain(
      `gh api graphql: title:1 — "${FIXTURE_NAME}"`
    );
    expect(result.output).toContain(QUOTING_HINT);
    expect(result.output).toContain(`-F n="$n"`);
    expect(runAgyAdapter(command)).toMatchObject({
      decision: "deny",
      reason: expect.stringContaining(QUOTING_HINT),
    });
  });

  it.each([
    // An argument list is one word per argument, quoted or not, so quoting
    // changes nothing and the refusal must not suggest it.
    ["a quoted argument list", `-F "n=$@"`],
    ["an unquoted argument list", `-F n=$@`],
    ["a quoted array", `-F "n=\${ids[@]}"`],
  ])(
    "inspects a read-only query beside %s, without saying to quote it",
    (_label, field) => {
      const result = runHook(`${READ_QUERY_NAMING_THE_TERM} ${field}`);
      expect(result.status).toBe(EXIT_BLOCKED);
      expect(result.output).toContain(
        `gh api graphql: title:1 — "${FIXTURE_NAME}"`
      );
      expect(result.output).not.toContain(QUOTING_HINT);
    }
  );

  it("still refuses a looped write whose body file it cannot read, naming both", () => {
    const result = runHook(
      `for n in 1 2; do gh issue comment $n --repo CodySwannGT/lisa --body-file rel.md; done`
    );
    expect(result.status).toBe(EXIT_BLOCKED);
    expect(result.output).toContain("BLOCKED: the working directory");
    expect(result.output).toContain(`gh issue comment: cannot read "rel.md"`);
  });
});
