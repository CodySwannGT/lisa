/**
 * Clearing a finished ticket's binding also clears its context
 * (CodySwannGT/lisa#5199).
 *
 * Before this, `clear` left `.lisa/work-item-context.md` behind for the next
 * ticket to trip over. A context whose legacy requirements header names a
 * different ticket is kept, because nothing says that work is finished.
 * @module tests/unit/secrets/work-item-clear-context
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { boundedSpawnSync } from "../../helpers/io-latency-budget.js";
import { cleanGitEnv } from "../../helpers/test-utils.js";

const cleanup: string[] = [];
const CONTEXT = ".lisa/work-item-context.md";
const TICKET_A = "fixture/project#1";
const TICKET_B = "fixture/project#2";
const WORK_ITEM = path.resolve("scripts/lisa-work-item.mjs");

afterEach(() => {
  for (const dir of cleanup.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/**
 * A context file as earlier releases wrote it: a header naming the ticket.
 * @param ref Ticket the header names.
 * @returns The context text.
 */
function legacyContext(ref: string): string {
  return `<!-- lisa-required-access:v1\n${JSON.stringify({ work_item_ref: ref })}\n-->\n# ${ref}\nIts full body.\n`;
}

/**
 * A git project with a context naming ticket A, and a driver for the
 * work-item CLI.
 * @returns The project root, its context path and the driver.
 */
function project() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "clear-ctx-")));
  const env = cleanGitEnv({ ...process.env });
  const context = path.join(root, CONTEXT);
  const workItem = (...args: string[]) =>
    boundedSpawnSync({
      label: `work-item ${args[0]}`,
      command: process.execPath,
      args: [WORK_ITEM, ...args],
      cwd: root,
      env,
    });
  const init = boundedSpawnSync({
    label: "git init",
    command: "git",
    args: ["init", "-q"],
    cwd: root,
    env,
  });
  cleanup.push(root);
  if (init.status !== 0) throw new Error("git init failed");
  writeFileSync(
    path.join(root, ".lisa.config.json"),
    JSON.stringify({
      tracker: "github",
      github: { org: "fixture", repo: "project" },
    })
  );
  mkdirSync(path.join(root, ".lisa"));
  writeFileSync(context, legacyContext(TICKET_A));
  return { context, workItem };
}

describe("clear", () => {
  it("removes the cleared ticket's context", () => {
    const { workItem, context } = project();
    const linked = workItem("link", TICKET_A);
    expect(linked.status, linked.stderr).toBe(0);
    const cleared = workItem("clear");
    expect(cleared.status).toBe(0);
    expect(cleared.stdout).toContain(`removed ${CONTEXT} (${TICKET_A})`);
    expect(existsSync(context)).toBe(false);
    expect(workItem("current").status).not.toBe(0);
  });

  it("keeps a context that names another ticket, and says why", () => {
    const { workItem, context } = project();
    writeFileSync(context, legacyContext(TICKET_B));
    expect(workItem("link", TICKET_A).status).toBe(0);
    const cleared = workItem("clear");
    expect(cleared.status).toBe(0);
    expect(cleared.stdout).toContain(
      `kept ${CONTEXT}, which holds the context of ${TICKET_B}, not of ${TICKET_A}`
    );
    expect(readFileSync(context, "utf8")).toContain(
      `"work_item_ref":"${TICKET_B}"`
    );
  });

  it("removes a context with no requirements header", () => {
    const { workItem, context } = project();
    expect(workItem("link", TICKET_A).status).toBe(0);
    writeFileSync(context, "Notes with no header.\n");
    expect(workItem("clear").stdout).toContain(`removed ${CONTEXT}`);
    expect(existsSync(context)).toBe(false);
  });
});
