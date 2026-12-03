/**
 * Executes the committed "Read the two latest decisive suite runs" script of
 * the reusable nightly E2E tracking workflow (CodySwannGT/lisa#5240).
 *
 * The script once passed `response => response.data.workflows` to
 * `github.paginate`. Octokit's paginate normalizes a namespaced list response
 * before calling the map function, so `response.data` is already the
 * workflows array and that map returned `undefined` on every page. paginate
 * concatenated it into `[undefined]` and the next `.filter` threw, failing the
 * plan job in every consumer on every run.
 */
import {
  globSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const WORKFLOW = ".github/workflows/nightly-e2e-tracking.yml";
const SHIPPED_POLICY = "expo/create-only/.github/nightly-e2e-policy.json";
const STEP = "Read the two latest decisive suite runs";
const PLAYWRIGHT = "🎭 Playwright Web E2E";
const MAESTRO = "📱 Maestro Native E2E";

/** One octokit response, as paginate hands it to a map function. */
interface Response {
  data: unknown;
}

/** The bindings `actions/github-script` passes the script by name. */
interface Bindings {
  readonly github: unknown;
  readonly context: unknown;
  readonly core: unknown;
  readonly require: (id: string) => unknown;
}

/**
 * Read the committed step script, never a copy of it.
 * @returns The step's `with.script`
 */
function committedScript(): string {
  const parsed = yaml.load(
    readFileSync(path.join(REPO_ROOT, WORKFLOW), "utf8")
  ) as {
    jobs: Record<
      string,
      { steps?: { name?: string; with?: { script?: string } }[] }
    >;
  };
  const script = Object.values(parsed.jobs)
    .flatMap(job => job.steps ?? [])
    .find(step => step.name === STEP)?.with?.script;
  if (!script) throw new Error(`${WORKFLOW} has no "${STEP}" script`);
  return script;
}

/**
 * Load a script the way github-script runs it: the body of a sloppy-mode
 * async function whose parameters are the named bindings.
 * @param script - Inline workflow script
 * @returns The script as a callable
 */
function load(script: string): (bindings: Bindings) => Promise<unknown> {
  const directory = mkdtempSync(path.join(tmpdir(), "lisa-5240-"));
  const file = path.join(directory, "script.cjs");
  writeFileSync(
    file,
    `module.exports = async ({ github, context, core, require }) => {\n${script}\n};\n`,
    { mode: 0o600 }
  );
  try {
    return createRequire(import.meta.url)(file) as (
      bindings: Bindings
    ) => Promise<unknown>;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * `@octokit/plugin-paginate-rest`'s contract: a namespaced list response
 * (`{ total_count, workflows: [...] }`) is normalized so `response.data` is
 * the array BEFORE the map function runs, and each page's map result is
 * concatenated — so a map that returns `undefined` yields `[undefined]`.
 * @param pages - Raw API pages, as GitHub returns them
 * @returns A paginate with the plugin's observable behaviour
 */
function paginate(pages: readonly Record<string, unknown>[]) {
  return async (
    _route: unknown,
    _params: unknown,
    map?: (response: Response, done: () => void) => unknown
  ): Promise<unknown[]> => {
    const results: unknown[] = [];
    for (const raw of pages) {
      const { total_count: _total, ...rest } = raw;
      const [namespace] = Object.keys(rest);
      const response: Response = { data: rest[namespace as string] };
      const page = map ? map(response, () => undefined) : response.data;
      results.push(...([] as unknown[]).concat(page));
    }
    return results;
  };
}

/**
 * Run the committed script against a repository listing both suites.
 * @param pages - Workflow listing pages
 * @returns The run calls made and the script's result
 */
async function run(pages: readonly Record<string, unknown>[]) {
  const runCalls: number[] = [];
  const now = new Date().toISOString();
  const github = {
    paginate: paginate(pages),
    rest: {
      actions: {
        listRepoWorkflows: () => undefined,
        listWorkflowRuns: async ({ workflow_id }: { workflow_id: number }) => {
          runCalls.push(workflow_id);
          return {
            data: {
              workflow_runs: [
                {
                  updated_at: now,
                  conclusion: workflow_id === 11 ? "success" : "failure",
                  html_url: `https://github.com/example/project/actions/runs/${workflow_id}`,
                },
              ],
            },
          };
        },
      },
    },
  };
  const policy = readFileSync(path.join(REPO_ROOT, SHIPPED_POLICY), "utf8");
  const result = await load(committedScript())({
    github,
    context: {
      repo: { owner: "example", repo: "project" },
      payload: { repository: { default_branch: "main" } },
    },
    core: {},
    require: id => {
      if (id !== "node:fs") throw new Error(`unexpected require ${id}`);
      return { readFileSync: () => policy };
    },
  });
  return { runCalls, result };
}

const workflow = (id: number, name: string) => ({ id, name });

/**
 * Cut every `.paginate(` call out of a workflow, up to its closing `);`.
 * @param text - Workflow source
 * @returns The text of each paginate call
 */
function paginateCalls(text: string): string[] {
  return text
    .split(".paginate(")
    .slice(1)
    .map(rest => {
      const end = rest.indexOf(");");
      return end === -1 ? rest : rest.slice(0, end);
    });
}

describe("nightly-e2e-tracking findings script (#5240)", () => {
  it("lists repository workflows and finds exactly one per suite label", async () => {
    const { runCalls, result } = await run([
      {
        total_count: 3,
        workflows: [
          workflow(11, PLAYWRIGHT),
          workflow(12, "CI"),
          workflow(13, MAESTRO),
        ],
      },
    ]);

    expect(runCalls).toEqual([11, 13]);
    const findings = JSON.parse(String(result)) as {
      label: string;
      state: string;
    }[];
    expect(findings.map(f => [f.label, f.state])).toEqual([
      [PLAYWRIGHT, "pass"],
      [MAESTRO, "fail"],
    ]);
  });

  it("collects suites listed on different pages", async () => {
    const { runCalls } = await run([
      { total_count: 2, workflows: [workflow(11, PLAYWRIGHT)] },
      { total_count: 2, workflows: [workflow(13, MAESTRO)] },
    ]);

    expect(runCalls).toEqual([11, 13]);
  });

  it("no workflow maps a paginate page through response.data.<key>", () => {
    // Lisa's own workflows, and each stack template's (`expo/create-only/…`).
    const files = globSync(
      [".github/workflows/*.{yml,yaml}", "*/*/.github/workflows/*.{yml,yaml}"],
      { cwd: REPO_ROOT }
    );
    const offenders = files.filter(file =>
      paginateCalls(readFileSync(path.join(REPO_ROOT, file), "utf8")).some(
        call => /=>\s*\w+\.data\.\w/u.test(call)
      )
    );

    expect(files).toContain(WORKFLOW);
    expect(offenders).toEqual([]);
  });
});
