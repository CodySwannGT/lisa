/**
 * Integration test for `classify` over a ledger that is mostly history
 * (CodySwannGT/lisa#5246).
 *
 * `claude agents --json --all` still lists sessions that finished days ago, so
 * every DONE/FAILED ledger item matched an agent and paid for a `claude logs`
 * subprocess and a ledger rewrite each cycle. At 300 items one cycle took 35
 * minutes. A finished item with no pending question classifies `finished`
 * whatever its logs say, so neither read nor write may happen for it.
 * @module tests/unit/session-manager/cli-classify-finished
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  makeSandbox,
  removeSandboxes,
  runCli,
  writeJson,
} from "./support/cli-harness.js";
import {
  activeAgent,
  callsOf,
  finishedAgent,
  readLedgerFile,
} from "./support/cli-fixtures.js";

afterEach(removeSandboxes);

const FINISHED_COUNT = 24;
const LIVE_REF = "DEMO-LIVE";
const LIVE_WORKER = "wk-DEMO-LIVE-1203-0900";

/**
 * One ledger item.
 * @param worker - Worker session name
 * @param status - Ledger status
 * @returns Item
 */
function item(worker: string, status: string) {
  return {
    repo: null,
    worker,
    sessionId: null,
    status,
    startedAt: "2026-12-01T00:00:00.000Z",
    lastProgressAt: null,
    logsHash: null,
    pendingQuestion: null,
    attempts: 1,
    history: [],
  };
}

/**
 * Refs and worker names for the finished items, alternating DONE and FAILED.
 * @returns Finished items
 */
function finishedItems() {
  return Array.from({ length: FINISHED_COUNT }, (_, index) => ({
    ref: `DEMO-${index + 1}`,
    worker: `wk-DEMO-${index + 1}-1201-0800`,
    status: index % 2 === 0 ? "DONE" : "FAILED",
  }));
}

describe("classify over a ledger of finished items", () => {
  it("reads logs only for the live item and leaves finished items untouched", () => {
    const sandbox = makeSandbox();
    const dir = path.join(sandbox.root, ".lisa/session-manager");
    mkdirSync(dir, { recursive: true });
    const finished = finishedItems();
    const items = Object.fromEntries([
      ...finished.map(row => [row.ref, item(row.worker, row.status)]),
      [LIVE_REF, item(LIVE_WORKER, "running")],
    ]);
    writeJson(path.join(dir, "ledger.json"), { version: 1, items });

    const result = runCli(sandbox, ["classify"], {
      agents: [
        ...finished.map(row => finishedAgent(row.worker)),
        activeAgent(LIVE_WORKER),
      ],
    });

    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    const logs = callsOf(result.calls, "claude", "logs");
    expect(logs.map(call => call.argv[1])).toEqual([LIVE_WORKER]);
    const rows = result.json as { ref: string; classification: string }[];
    expect(rows).toHaveLength(FINISHED_COUNT + 1);
    for (const row of finished) {
      expect(rows).toContainEqual(
        expect.objectContaining({ ref: row.ref, classification: "finished" })
      );
    }
    const ledger = readLedgerFile(sandbox);
    for (const row of finished) {
      expect(ledger.items[row.ref]).toEqual(items[row.ref]);
    }
    expect(ledger.items[LIVE_REF].logsHash).toEqual(expect.any(String));
  });

  it("still classifies one named finished item without reading its logs", () => {
    const sandbox = makeSandbox();
    const dir = path.join(sandbox.root, ".lisa/session-manager");
    mkdirSync(dir, { recursive: true });
    const worker = "wk-DEMO-7-1201-0800";
    writeJson(path.join(dir, "ledger.json"), {
      version: 1,
      items: { "DEMO-7": item(worker, "DONE") },
    });

    const result = runCli(sandbox, ["classify", "DEMO-7"], {
      agents: [finishedAgent(worker)],
    });

    expect(result.status).toBe(0);
    expect(result.json).toEqual([
      expect.objectContaining({ ref: "DEMO-7", classification: "finished" }),
    ]);
    expect(callsOf(result.calls, "claude", "logs")).toEqual([]);
  });
});
