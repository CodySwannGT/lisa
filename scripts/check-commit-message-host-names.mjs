#!/usr/bin/env node
/**
 * Refuse a commit whose message names a host project.
 *
 * A commit message is published the moment it is pushed and cannot be edited
 * afterwards, so it is checked where it becomes durable: this repository's
 * `commit-msg` hook, once per commit. Parsing `git commit -m …` command lines
 * on every tool call would cost more, and would miss `-F`, editors and amends.
 *
 * It runs here and nowhere else. The call sits in `.husky/commit-msg` OUTSIDE
 * the managed guardrails block, so a template sync keeps it and no host project
 * receives it: a host writing its own name in its own history is normal.
 *
 * The matcher and its allowances are the tracker-write guard's
 * (`plugins/src/base/hooks/block-host-name-leak.mjs`), so there is one list.
 * Like that guard it reduces a rate and closes no class, and when the compiled
 * list is missing it allows the commit and says so.
 *
 * Usage: `check-commit-message-host-names.mjs <message-file> [project-dir]`
 * @module scripts/check-commit-message-host-names
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  findingsIn,
  loadDetector,
} from "../plugins/src/base/hooks/block-host-name-leak.mjs";
import { invokedAsScript } from "./lib/invoked-as-script.mjs";

/**
 * Everything from this line down is the diff `git commit -v` shows. It starts
 * with git's comment prefix, `#` unless `core.commentChar` says otherwise.
 */
const SCISSORS = /^\S{1,8} -{24} >8 -{24}$/u;

/**
 * The message without the diff `git commit -v` appends under the scissors line.
 *
 * `#` lines are kept on purpose. With `-m` or `-F` git commits them as written,
 * and the status comments of an editor commit name branches and files of this
 * repository, where a host name is worth seeing too.
 * @param {string} message The raw message file.
 * @returns {string} Every line above the scissors line, unchanged.
 */
export function keptText(message) {
  const lines = message.split("\n");
  const cut = lines.findIndex(line => SCISSORS.test(line));
  return (cut === -1 ? lines : lines.slice(0, cut)).join("\n");
}

/**
 * Check one commit message file.
 * @param {string} file Path to the message file git hands the hook.
 * @param {string} projectDir Where the compiled name list is looked for.
 * @returns {Promise<{code: number, output: string}>} Exit code and what to print.
 */
export async function checkMessage(file, projectDir) {
  const detector = await loadDetector(projectDir);
  if (detector === undefined) {
    return {
      code: 0,
      output:
        "check-commit-message-host-names: host-name list not built (no dist/); commit messages are NOT being checked",
    };
  }
  const findings = findingsIn(
    { origin: "commit message", text: keptText(readFileSync(file, "utf8")) },
    detector
  );
  if (findings.length === 0) return { code: 0, output: "" };
  const located = findings
    .map(hit => `  line ${hit.line}: "${hit.match}" (${hit.reason})`)
    .join("\n");
  return {
    code: 1,
    output: `❌ Commit blocked: the commit message names a host project.

${located}

This repository is public, and a pushed commit message cannot be edited.
Write the evidence, not the identity: "a caller repo in the portfolio",
"repo A" / "repo B", \`<ticket>\` for a real ticket id. Then commit again.`,
  };
}

if (invokedAsScript(import.meta.url)) {
  const [, , file, projectDir] = process.argv;
  if (file === undefined) {
    process.stderr.write(
      "usage: check-commit-message-host-names.mjs <message-file> [project-dir]\n"
    );
    process.exit(1);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const result = await checkMessage(file, projectDir ?? root);
  if (result.output !== "") process.stderr.write(`${result.output}\n`);
  process.exit(result.code);
}
