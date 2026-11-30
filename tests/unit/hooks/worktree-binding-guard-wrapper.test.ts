/**
 * The worktree-binding guard's shell wrapper, driven as a shell script.
 *
 * The mutation gate cannot instrument a `.sh` file in any configuration — no
 * mutant can be generated for one — so it is silent about this half by
 * construction and says so on every push. The only evidence a shell guard can
 * have is a driving test that feeds it a payload and asserts the verdict with
 * a control on BOTH sides: a suite that proved only the refusal would pass
 * equally against a wrapper that refuses everything, and one that proved only
 * the allow would pass against a wrapper that is a no-op.
 *
 * Kept apart from the classifier's own suite because it is a different subject
 * — what the wrapper contributes is the decision that a call can matter at all
 * (only a shell command that may commit or push does, CodySwannGT/lisa#5228),
 * exit-code passthrough, and the announced degradation when its interpreter or
 * its classifier is not there, none of which the `.mjs` can be asked about.
 * @module tests/unit/hooks/worktree-binding-guard-wrapper
 */
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { boundedSpawnSync } from "../../helpers/io-latency-budget.js";
import { cleanGitEnv, resolveGit } from "../../support/git-executable.js";

const WRAPPER_PATH = path.resolve(
  "plugins/src/base/hooks/worktree-binding-guard.sh"
);
const GIT_PATH = resolveGit();
/** The wrapper's basename: its spawn label, its suite name, and the name a
 * detached copy of it must keep for the sibling-resolution case to be real. */
const WRAPPER_NAME = "worktree-binding-guard.sh";
const SESSION = "wrapper-session";
const QUIET = "-q";

/** Claude's refusal code. Anything else lets the tool call through. */
const BLOCKED = 2;
const ALLOWED = 0;

let tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { force: true, recursive: true });
  }
  tempDirs = [];
});

/**
 * Run git in a fixture directory, failing loudly on a non-zero exit.
 * @param cwd - Directory to run in
 * @param args - Git arguments
 */
function git(cwd: string, args: readonly string[]): void {
  const result = boundedSpawnSync({
    label: `git ${args[0]}`,
    command: GIT_PATH,
    args: [...args],
    cwd,
    env: cleanGitEnv(),
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
}

/** A repository with two linked worktrees and a private guard state home. */
interface Fixture {
  /** The main checkout, also used as a scratch directory. */
  readonly main: string;
  /** The worktree the session binds to first. */
  readonly a: string;
  /** A second worktree, standing in for a displacement. */
  readonly b: string;
  /** Where the guard keeps its per-session binding. */
  readonly state: string;
}

/**
 * Build the repository the wrapper is driven against.
 * @returns Absolute paths of the fixture pieces
 */
function buildFixture(): Fixture {
  const root = mkdtempSync(path.join(tmpdir(), "lisa-wtbw-"));
  const main = path.join(root, "main");
  const state = path.join(root, "state");
  const a = path.join(root, "wt-a");
  const b = path.join(root, "wt-b");

  tempDirs.push(root);
  git(root, ["init", QUIET, "main"]);
  git(main, ["config", "user.email", "t@example.invalid"]);
  git(main, ["config", "user.name", "Test"]);
  writeFileSync(path.join(main, "seed.txt"), "seed\n");
  git(main, ["add", "seed.txt"]);
  git(main, ["commit", QUIET, "-m", "seed"]);
  git(main, ["worktree", "add", QUIET, "-b", "branch-a", a]);
  git(main, ["worktree", "add", QUIET, "-b", "branch-b", b]);

  return { main, a, b, state };
}

/** A command the wrapper hands to the classifier: it may commit. */
const COMMIT = "git commit -m change";

/** What one wrapper run is told about the call. */
interface WrapperCall {
  /** Wrapper to execute. */
  readonly script?: string;
  /** Directory the session is acting from. */
  readonly cwd: string;
  /** Guard state home. */
  readonly state: string;
  /** Tool being called; Bash unless stated. */
  readonly tool?: string;
  /** The tool's input; a commit unless stated. */
  readonly input?: Readonly<Record<string, unknown>>;
  /** Extra environment, e.g. a PATH without node. */
  readonly env?: Readonly<Record<string, string>>;
}

/**
 * Run the wrapper the way a hook runs it.
 * @param call - The tool call and where it is made from
 * @returns The completed spawn result
 */
function runWrapper(call: WrapperCall) {
  return boundedSpawnSync({
    label: WRAPPER_NAME,
    command: "/bin/bash",
    args: [call.script ?? WRAPPER_PATH],
    cwd: call.cwd,
    env: { ...cleanGitEnv(), LISA_STATE_HOME: call.state, ...call.env },
    input: JSON.stringify({
      session_id: SESSION,
      cwd: call.cwd,
      hook_event_name: "PreToolUse",
      tool_name: call.tool ?? "Bash",
      tool_input: call.input ?? { command: COMMIT },
    }),
  });
}

/**
 * Bind the session to worktree A with a commit-time call from it.
 * @param fixture - Repository under test
 */
function bindToA(fixture: Fixture): void {
  expect(runWrapper({ cwd: fixture.a, state: fixture.state }).status).toBe(
    ALLOWED
  );
}

/**
 * A PATH holding the wrapper's own tools and no `node`. Without the classifier
 * the wrapper prints "node not found", so silence here proves it never tried.
 * @returns Directory to use as the whole PATH
 */
function pathWithoutNode(): string {
  const bin = mkdtempSync(path.join(tmpdir(), "lisa-wtbw-bin-"));
  tempDirs.push(bin);
  writeFileSync(path.join(bin, "cat"), '#!/bin/sh\nexec /bin/cat "$@"\n', {
    mode: 0o755,
  });
  return bin;
}

describe(WRAPPER_NAME, () => {
  it("allows the bound worktree and refuses the displaced one", () => {
    const fixture = buildFixture();
    bindToA(fixture);
    const result = runWrapper({ cwd: fixture.b, state: fixture.state });
    expect(result.status).toBe(BLOCKED);
    expect(result.stderr).toContain("wt-b");
  });

  it("fails open and announces itself when the classifier is missing", () => {
    const fixture = buildFixture();
    const orphan = path.join(fixture.main, WRAPPER_NAME);
    copyFileSync(WRAPPER_PATH, orphan);
    bindToA(fixture);
    const result = runWrapper({
      script: orphan,
      cwd: fixture.b,
      state: fixture.state,
    });
    expect(result.status).toBe(ALLOWED);
    expect(result.stderr).toContain("NOT active");
  });
});

describe(`${WRAPPER_NAME} at commit time (CodySwannGT/lisa#5228)`, () => {
  it.each([
    ["git commit", "git commit -m change"],
    ["git push", "git push origin HEAD"],
    ["git -C <dir> commit", "git -C . commit -m change"],
    ["a commit after &&", "cd . && git commit -m change"],
    ["a commit after ;", "true; git commit -m change"],
    ["a push in a subshell", "(git push)"],
    ["a commit behind env", "env GIT_AUTHOR_NAME=x git commit -m change"],
    ["a commit behind an assignment", "HUSKY=1 git commit -m change"],
  ])("still refuses %s in a mismatched worktree", (_label, command) => {
    const fixture = buildFixture();
    bindToA(fixture);
    const result = runWrapper({
      cwd: fixture.b,
      state: fixture.state,
      input: { command },
    });
    expect(result.status).toBe(BLOCKED);
    expect(result.stderr).toContain("changed underneath it");
  });

  it.each([
    ["a listing", "ls -la"],
    ["a file write", "touch guarded-write.txt"],
    ["an install", "bun install"],
    ["another git command", "git status"],
  ])("lets %s through without starting the classifier", (_label, command) => {
    const fixture = buildFixture();
    bindToA(fixture);
    const result = runWrapper({
      cwd: fixture.b,
      state: fixture.state,
      input: { command },
      env: { PATH: pathWithoutNode() },
    });
    expect(result.status).toBe(ALLOWED);
    expect(result.stderr).toBe("");
  });

  it.each(["Write", "Edit", "MultiEdit"])(
    "lets a %s through without starting the classifier",
    tool => {
      const fixture = buildFixture();
      bindToA(fixture);
      const result = runWrapper({
        cwd: fixture.b,
        state: fixture.state,
        tool,
        // The content mentions a commit; only a shell command's text counts.
        input: { file_path: path.join(fixture.b, "x.txt"), content: COMMIT },
        env: { PATH: pathWithoutNode() },
      });
      expect(result.status).toBe(ALLOWED);
      expect(result.stderr).toBe("");
    }
  );

  it("reaches for the classifier on a commit, the control for the cases above", () => {
    const fixture = buildFixture();
    const result = runWrapper({
      cwd: fixture.b,
      state: fixture.state,
      env: { PATH: pathWithoutNode() },
    });
    expect(result.status).toBe(ALLOWED);
    expect(result.stderr).toContain("node not found");
  });

  it("does not send every call to the classifier from a path that says push", () => {
    const fixture = buildFixture();
    const pushy = path.join(fixture.main, "push-commit");
    mkdirSync(pushy);
    const result = runWrapper({
      cwd: pushy,
      state: fixture.state,
      input: { command: "ls" },
      env: { PATH: pathWithoutNode() },
    });
    expect(result.status).toBe(ALLOWED);
    expect(result.stderr).toBe("");
  });

  it("runs the classifier when it cannot read which tool is called", () => {
    const fixture = buildFixture();
    const result = boundedSpawnSync({
      label: WRAPPER_NAME,
      command: "/bin/bash",
      args: [WRAPPER_PATH],
      cwd: fixture.a,
      env: { ...cleanGitEnv(), PATH: pathWithoutNode() },
      input: JSON.stringify({ session_id: SESSION, cwd: fixture.a }),
    });
    expect(result.stderr).toContain("node not found");
  });

  it("passes the acknowledgement through, so a refusal can be cleared", () => {
    const fixture = buildFixture();
    bindToA(fixture);
    const refused = runWrapper({ cwd: fixture.b, state: fixture.state });
    expect(refused.status).toBe(BLOCKED);
    const line = /echo '(lisa-worktree-binding: accept [^']+)'/u.exec(
      refused.stderr
    );
    expect(line).not.toBeNull();
    expect(
      runWrapper({
        cwd: fixture.b,
        state: fixture.state,
        input: { command: `echo '${line?.[1]}'` },
      }).status
    ).toBe(ALLOWED);
    expect(runWrapper({ cwd: fixture.b, state: fixture.state }).status).toBe(
      ALLOWED
    );
  });

  it("records an EnterWorktree claim and refuses the commit after a false one", () => {
    const fixture = buildFixture();
    bindToA(fixture);
    expect(
      runWrapper({
        cwd: fixture.a,
        state: fixture.state,
        tool: "EnterWorktree",
        input: { path: fixture.b },
      }).status
    ).toBe(ALLOWED);
    const result = runWrapper({ cwd: fixture.a, state: fixture.state });
    expect(result.status).toBe(BLOCKED);
    expect(result.stderr).toContain("EnterWorktree reported success");
  });
});
