/**
 * Lisa-managed OpenCode plugin (tool.execute.before).
 *
 * Blocks commands that bypass git's verification hooks — `--no-verify` and any
 * prefix abbreviation git accepts for it, the short `git commit -n` (bare or
 * bundled into a cluster such as `-nm "msg"`), `HUSKY=0` / `HUSKY_SKIP_HOOKS=`,
 * and every spelling of `core.hooksPath` that points hooks somewhere that
 * disables them.
 *
 * ## Why a plugin rather than more deny globs
 *
 * OpenCode's `permission.bash` map matches SPELLINGS. Lisa's emit shipped
 * `"*--no-verify*"` and two `git commit -n` prefixes, and that is a filter on
 * how the bypass was typed, not on what git will do with it: `git commit
 * --no-veri` is an unambiguous abbreviation git resolves to `--no-verify` and
 * matched no glob at all. Adding `*--no-veri*` would close that one spelling
 * and leave the class open, because the set of abbreviations git accepts is a
 * property of git's own parser. It also cannot be closed by widening: a glob
 * broad enough to catch `-n` late on a line refuses `grep -n`.
 *
 * The distinction the globs cannot draw is between a token that IS an option
 * and a token that merely CONTAINS the text of one, and drawing it requires
 * tokenizing the command. OpenCode fires `tool.execute.before` for the `bash`
 * tool before the command runs, and a throw from it cancels the call — so the
 * capability was there; the emit was not using it.
 *
 * ## Why it shells out
 *
 * Policy stays single-sourced in `block-no-verify.sh`, the canonical guard
 * Claude, Codex, Cursor and Copilot already run, copied beside this module by
 * the installer like every other canonical support file. A second implementation
 * of git's option grammar in TypeScript would be a second thing to harden, and
 * the two would diverge at the first vector closed in only one of them. This
 * adapter converts OpenCode's `bash` tool input into Lisa's canonical Claude
 * Bash-hook envelope, runs the script, and surfaces its refusal.
 *
 * The `permission.bash` deny globs stay in the emit as a FLOOR, not as the
 * guard: if this plugin fails to load, the literal spellings are still refused.
 * A coarse guard that is present beats a precise one that is absent.
 *
 * NOTE: Lisa copies this template verbatim into `.opencode/plugin/`. It runs
 * under OpenCode's Bun runtime and is excluded from this repository's tsconfig.
 */
export const LisaBlockNoVerify = async () => ({
  "tool.execute.before": async (
    input: { tool: string },
    output: { args?: { command?: string } }
  ) => {
    if (input.tool !== "bash") return;
    const command = String(output.args?.command ?? "");
    if (!command) return;

    const hookPath = `${import.meta.dir}/block-no-verify.sh`;
    // A guard that cannot even be launched found nothing, so the command runs,
    // exactly as when it starts and then fails (see the status check below).
    const launch = () => {
      try {
        return Bun.spawn(["/bin/bash", hookPath], {
          env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() },
          stdin: "pipe",
          stdout: "ignore",
          stderr: "pipe",
          timeout: 2_000,
          killSignal: "SIGKILL",
        });
      } catch (error) {
        console.error(
          `block-no-verify: guard could not start at ${hookPath}; allowing the command: ${String(error)}`
        );
        return undefined;
      }
    };
    const processHandle = launch();
    if (!processHandle) return;
    // A guard that exits before reading its input closes the pipe, and on
    // Linux the write then fails with EPIPE. That is the guard's own failure,
    // which its exit status below reports; letting the write error escape
    // instead published "EPIPE: broken pipe" as the verdict.
    try {
      await processHandle.stdin.write(
        JSON.stringify({ tool_name: "Bash", tool_input: { command } })
      );
      await processHandle.stdin.end();
    } catch {
      // Judged by the exit status below.
    }

    const [status, reason] = await Promise.all([
      processHandle.exited,
      new Response(processHandle.stderr).text(),
    ]);
    // Only exit 2 is a refusal: the guard FOUND a bypass, and its stderr says
    // what and where. Exit 0 is allow, including the canonical script's
    // degraded path when jq or python3 is missing. Any other status — a guard
    // that crashed, was killed at the timeout, or could not start — found
    // nothing, so the command runs: refusing there accused an ordinary command
    // of a bypass nobody saw. The `permission.bash` deny globs remain the floor
    // for the literal spellings. The pre-commit and pre-push hooks and CI are
    // separate checks that run only when a commit, push or pull request
    // reaches them.
    if (status !== 2) {
      if (status !== 0) {
        console.error(
          `block-no-verify: guard did not finish (status ${status}) at ${hookPath}; allowing the command` +
            (reason.trim() ? `: ${reason.trim()}` : "")
        );
      }
      return;
    }
    throw new Error(
      reason.trim() ||
        "block-no-verify: this command bypasses git's verification hooks. " +
          "Fix the underlying failure instead of skipping the check."
    );
  },
});
