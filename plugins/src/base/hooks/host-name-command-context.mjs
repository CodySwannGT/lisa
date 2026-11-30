/**
 * Bounded command/target resolution; submitted scripts are never executed.
 * One literal sh/bash -c script operand is parsed once. Dynamic scripts,
 * deeper launchers, other interpreters and other launcher options are outside
 * this recognition contract, not proof that an unrecognized command is safe.
 */
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import path from "node:path";

const VALUE_FLAGS = new Set([
  "--repo",
  "-R",
  "--body",
  "-b",
  "--title",
  "-t",
  "--message",
  "-m",
  "--body-file",
  "--input",
  "-f",
  "-F",
  "--field",
  "--raw-field",
  "-X",
  "--method",
  "-H",
  "--header",
  "--hostname",
  "-q",
  "--jq",
  "--template",
  "-p",
  "--preview",
  "--base",
  "--head",
  "--assignee",
  "--label",
  "--milestone",
  "--project",
  "--reviewer",
]);
const FIELD_FLAGS = new Set(["-f", "-F", "--field", "--raw-field"]);
const METHODS = new Set(["POST", "PATCH", "PUT"]);
const SHORT_VALUES = /^(-[RbBtTmMfFXHqp])(.+)$/u;
/** A field written `key=value`, the key spelled out. */
const KEYED_FIELD = /^[\w.[\]-]+=/u;
/** `gh issue` / `gh pr` sub-commands that publish text people read. */
const WRITE_VERBS = new Set([
  "create",
  "comment",
  "edit",
  "close",
  "reopen",
  "merge",
  "review",
]);
/**
 * Options that mean something else on one sub-command (gh 2.103 `--help`).
 *
 * `--comment`/`-c` carries the comment on `close` and `reopen` and is a switch on
 * `pr review` and `view`; `-m` is `--merge`, a switch, on `pr merge` and a
 * message elsewhere. Read with one table for every verb, the word after such a
 * switch — `--repo`, say — was swallowed as its value and the target was lost.
 */
const VERB_OPTIONS = new Map([
  [
    "close",
    {
      values: ["--comment", "-c", "--reason", "-r", "--duplicate-of"],
      switches: [],
    },
  ],
  ["reopen", { values: ["--comment", "-c"], switches: [] }],
  [
    "merge",
    {
      values: ["--subject", "--author-email", "-A", "--match-head-commit"],
      switches: ["-m"],
    },
  ],
]);
const NO_VERB_OPTIONS = { values: [], switches: [] };
/** Verbs whose issue or pull-request argument may be a URL naming the target. */
const URL_SELECTOR_VERBS = new Set([
  "comment",
  "edit",
  "close",
  "reopen",
  "merge",
  "review",
]);

/**
 * Read literal words and command separators, retaining expansion uncertainty.
 * @param {string} command Raw Bash command.
 * @returns {object[]} Literal words and separators.
 */
function words(command) {
  const result = [];
  let value = "",
    quote = "",
    literal = true,
    // An expansion outside double quotes, which the shell may split into
    // several words. Quoting it makes it one word.
    loose = false,
    // `$@` / `${list[@]}`: one word per element, quoted or not.
    list = false,
    started = false;
  const flush = () => {
    if (started) result.push({ value, literal, loose, list });
    value = "";
    literal = true;
    loose = false;
    list = false;
    started = false;
  };
  for (let i = 0; i < command.length; i += 1) {
    const char = command[i];
    if (quote !== "'" && char === "@" && /[$[{]/u.test(command[i - 1]))
      list = true;
    if (char === "\\" && quote !== "'") {
      const next = command[++i];
      if (next === undefined) literal = false;
      else if (next !== "\n") {
        if (quote === '"' && !/[$`"\\]/u.test(next)) value += "\\";
        value += next;
      }
      if (next !== "\n") started = true;
    } else if (quote !== "") {
      if (char === quote) quote = "";
      else {
        value += char;
        if (quote === '"' && /[$`]/u.test(char)) literal = false;
      }
      started = true;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/[;&|\n()<>]/u.test(char)) {
      flush();
      const operator =
        char === command[i + 1] && /[&|]/u.test(char)
          ? char + command[++i]
          : char;
      result.push({ operator });
    } else if (/\s/u.test(char)) flush();
    else {
      value += char;
      started = true;
      if (/[$`*?[\]~]/u.test(char)) {
        literal = false;
        loose = true;
      }
    }
  }
  if (quote !== "") literal = false;
  flush();
  return result;
}

/**
 * Whether a `gh api graphql` call is a read: every `query` document is written
 * literally on the command line and none is a mutation.
 *
 * gh sends GraphQL as a POST with fields, which is the shape of a write, so a
 * lookup such as `-f query='query($n:Int!){…}' -F n=$n` was refused as a
 * "tracker write" (#5229). A read publishes nothing. A document the guard
 * cannot see — `query=@file`, a shell expansion, `--input` — stays a write, as
 * does one that mentions `mutation` anywhere. Variables beside the document
 * (`-F n=$n`) do not change what the document does.
 *
 * The only expansion allowed is the value of a field whose key is literal, and
 * only when it is quoted so the shell keeps it one word: `-F n="$n"`,
 * `-F "n=$n"`, `-F n="$(cmd)"`. Unquoted, `-F n=$n` can split into further
 * words — `--input f`, a second `query=` — exactly like any other unresolved
 * word (`$EXTRA`, `-f $FIELD`), so the call stays a write and its visible
 * fields are still inspected. It is refused only if they name a host project.
 * `"$@"` and `"${list[@]}"` split even inside quotes, so they never keep a call
 * a read, and no amount of quoting would.
 * @param {object[]} input Every argument word of the call.
 * @param {object[]} positional Positional words; the endpoint is the second.
 * @param {Map<string, object>} flags Parsed option values.
 * @param {Array<[string, object]>} fieldOccurrences Every field, in order.
 * @param {boolean} ifQuoted Answer as though every unquoted value were quoted.
 * @returns {boolean} True only for a visible, mutation-free query.
 */
function graphqlRead(input, positional, flags, fieldOccurrences, ifQuoted) {
  const endpoint = positional[1];
  if (endpoint?.literal !== true || endpoint.value !== "graphql") return false;
  if (flags.has("--input")) return false;
  const fields = fieldOccurrences.map(([, item]) => item);
  const keyedExpansions = fields.filter(
    item =>
      !item.literal &&
      !item.list &&
      (ifQuoted || !item.loose) &&
      KEYED_FIELD.test(item.value)
  );
  if (input.filter(word => !word.literal).length !== keyedExpansions.length)
    return false;
  const documents = fields.filter(item => item.value.startsWith("query="));
  return (
    documents.length > 0 &&
    documents.every(
      item =>
        item.literal &&
        !item.value.startsWith("query=@") &&
        !/\bmutation\b/iu.test(item.value)
    )
  );
}

/**
 * The options one `gh issue` / `gh pr` sub-command reads its own way.
 *
 * Known only once the noun and verb have been read, so an option written
 * before the verb is read with the common table.
 * @param {object[]} positional Positional words read so far.
 * @returns {{values: string[], switches: string[]}} That verb's own options.
 */
function verbOptions(positional) {
  const [noun, verb] = positional;
  return noun?.literal && verb?.literal && ["issue", "pr"].includes(noun.value)
    ? (VERB_OPTIONS.get(verb.value) ?? NO_VERB_OPTIONS)
    : NO_VERB_OPTIONS;
}

/**
 * Split option values without treating body text as a second option/endpoint.
 * @param {object[]} input Active gh arguments only.
 * @returns {object} Parsed flags, positional words and normalized tokens.
 */
function argumentsOf(input) {
  const flags = new Map(),
    fieldOccurrences = [],
    positional = [],
    tokens = [];
  // Any expansion can add/replace routing arguments after shell word splitting.
  // Never evaluate it or certify a target from the remaining literal words.
  let certain = input.every(word => word.literal);
  for (let i = 0; i < input.length; i += 1) {
    const word = input[i];
    if (word.value === "--") {
      positional.push(...input.slice(i + 1));
      tokens.push(...input.slice(i).map(item => item.value));
      break;
    }
    const equals = word.value.indexOf("=");
    const directFlag = equals > 0 ? word.value.slice(0, equals) : word.value;
    const own = verbOptions(positional);
    const takesValue = name =>
      !own.switches.includes(name) &&
      (VALUE_FLAGS.has(name) || own.values.includes(name));
    // `-ctext`: a verb's own short option with its value attached.
    const short = own.values.find(
      name => name.length === 2 && word.value.startsWith(name)
    );
    const attached = takesValue(directFlag)
      ? null
      : (SHORT_VALUES.exec(word.value) ??
        (short ? [word.value, short, word.value.slice(2)] : null));
    const flag =
      attached?.[1] ??
      (equals > 0 && word.value.startsWith("-") ? directFlag : word.value);
    tokens.push(flag);
    if (takesValue(flag)) {
      const value = attached
        ? { ...word, value: attached[2] }
        : equals > 0
          ? { ...word, value: word.value.slice(equals + 1) }
          : input[++i];
      if (value === undefined) {
        certain = false;
        continue;
      }
      // Alias spellings share one Cobra option; the last occurrence wins.
      flags.set(
        flag === "-R" ? "--repo" : flag === "-X" ? "--method" : flag,
        value
      );
      // API fields are additive even though routing options use last values.
      if (FIELD_FLAGS.has(flag)) fieldOccurrences.push([flag, value]);
      tokens.push(value.value);
    } else if (!word.value.startsWith("-")) positional.push(word);
    else if (!word.literal) certain = false;
  }
  const nounWord = positional[0],
    verbWord = positional[1];
  const noun = nounWord?.literal ? nounWord.value : undefined,
    verb = verbWord?.value;
  // Command-name expansions can supply several argv words. A following
  // read-looking literal does not prove that the expanded command is a read.
  const uncertainName =
    nounWord?.literal === false ||
    (["issue", "pr"].includes(noun) && verbWord?.literal === false);
  const method = flags.get("--method");
  const query = [input, positional, flags, fieldOccurrences];
  const writes =
    uncertainName ||
    (noun === "api"
      ? method
        ? !method.literal || METHODS.has(method.value.toUpperCase())
        : !graphqlRead(...query, false) &&
          ([...FIELD_FLAGS].some(flag => flags.has(flag)) ||
            Boolean(flags.get("--input")?.value))
      : ["issue", "pr"].includes(noun) && WRITE_VERBS.has(verb));
  return {
    flags,
    fieldOccurrences,
    positional,
    tokens: ["gh", ...tokens],
    noun,
    writes,
    // A read-only query that is checked as a write only because a field value
    // is unquoted. A refusal of it says that quoting the value is enough.
    quotable:
      writes && noun === "api" && !method && graphqlRead(...query, true),
    certain,
  };
}

/**
 * Normalize only repository shapes gh/git actually accept; unresolved syntax is unknown.
 * @param {string} spec Repository argument, URL or Git remote.
 * @returns {string|undefined} Lowercased owner/repository, or unknown.
 */
export function repositoryFromSpec(spec) {
  if (typeof spec !== "string" || /[\s${}`*?#[\]]/u.test(spec))
    return undefined;
  const normalized = spec
    .trim()
    .replace(/\.git\/?$/u, "")
    .replace(/\/$/u, "");
  const matched =
    /^(?:(?:https?:\/\/|ssh:\/\/git@)[^/]+\/|git@[^:]+:|[^/:]+\/)?([\w.-]+)\/([\w.-]+)$/u.exec(
      normalized
    );
  return matched ? `${matched[1]}/${matched[2]}`.toLowerCase() : undefined;
}

/**
 * Resolve literal cd and leading environment assignments across simple command lists.
 * Pipelines, conditionals and other shell syntax never earn a target exemption.
 * @param {string} command Raw Bash command.
 * @param {string} initialCwd The actual hook process cwd, separate from detector root.
 * @param {object} env The actual inherited environment.
 * @returns {object[]} Active gh calls with their bounded command contexts.
 */
export function ghCommands(command, initialCwd, env = process.env) {
  return commandContexts(command, initialCwd, env, true, false);
}

/**
 * Parse a command list, permitting at most one literal executable script slot.
 * @param {string} command Command text, never evaluated.
 * @param {string|undefined} initialCwd Inherited literal directory, if known.
 * @param {object} env Inherited environment.
 * @param {boolean} launcherAllowed Whether one launcher remains in scope.
 * @param {boolean} initialUncertain Whether the parent context is unresolved.
 * @returns {object[]} Active gh calls and their isolated command contexts.
 */
function commandContexts(
  command,
  initialCwd,
  env,
  launcherAllowed,
  initialUncertain
) {
  const calls = [];
  const inherited = { ...env };
  let cwd = initialCwd,
    segment = [],
    uncertain = initialUncertain;
  const consume = () => {
    if (segment.length === 0) return;
    const local = { ...inherited };
    let index = segment[0].value === "env" ? 1 : 0;
    while (/^[A-Za-z_][A-Za-z_0-9]*=/u.test(segment[index]?.value ?? "")) {
      const item = segment[index++],
        split = item.value.indexOf("=");
      local[item.value.slice(0, split)] = item.literal
        ? item.value.slice(split + 1)
        : undefined;
      if (!item.literal) uncertain = true;
    }
    const executable = segment[index]?.value;
    if (executable === "cd") {
      const args = segment.slice(index + 1).filter(item => item.value !== "--");
      const directory =
        args.length === 1 && args[0].literal && !args[0].value.startsWith("-")
          ? args[0].value
          : undefined;
      try {
        const resolved =
          directory === undefined ||
          (!path.isAbsolute(directory) &&
            !/^\.\.?(?:\/|$)/u.test(directory) &&
            (uncertain || local.CDPATH))
            ? undefined
            : path.isAbsolute(directory)
              ? directory
              : cwd === undefined
                ? undefined
                : path.resolve(cwd, directory);
        cwd =
          resolved !== undefined && statSync(resolved).isDirectory()
            ? resolved
            : undefined;
      } catch {
        cwd = undefined;
      }
    } else if (executable === "export") {
      for (const item of segment.slice(index + 1)) {
        const split = item.value.indexOf("=");
        if (split < 1 || !item.literal) {
          uncertain = true;
          continue;
        }
        inherited[item.value.slice(0, split)] = item.value.slice(split + 1);
      }
    } else if (executable !== undefined && path.basename(executable) === "gh") {
      calls.push({
        ...argumentsOf(segment.slice(index + 1)),
        cwd,
        env: local,
        certainContext: !uncertain,
      });
    } else if (
      launcherAllowed &&
      segment[index]?.literal &&
      ["sh", "bash"].includes(path.basename(executable ?? "")) &&
      segment[index + 1]?.literal &&
      segment[index + 1].value === "-c" &&
      segment[index + 2]?.literal
    ) {
      // Only this operand is executable text. Later argv words are $0/$1/etc,
      // not scripts. Child cd/export changes cannot mutate the outer shell.
      calls.push(
        ...commandContexts(
          segment[index + 2].value,
          cwd,
          local,
          false,
          uncertain
        )
      );
    } else {
      // A function/source/pushd or unsupported launcher may change the shell
      // context. Do not grant later writes an exemption based on the old cwd.
      uncertain = true;
      cwd = undefined;
      const nested = segment.findIndex(item => item.value === "gh");
      if (nested !== -1)
        calls.push({
          ...argumentsOf(segment.slice(nested + 1)),
          cwd,
          env: local,
          certainContext: false,
        });
    }
    segment = [];
  };
  for (const word of words(command)) {
    if (word.operator === undefined) segment.push(word);
    else {
      consume();
      if (!["&&", ";", "\n"].includes(word.operator)) {
        uncertain = true;
        cwd = undefined;
      }
    }
  }
  consume();
  return calls;
}

/**
 * Read gh's local selected default, falling back only to one unambiguous remote.
 * All reads share a five-second ceiling and execute no shell or network query.
 * @param {object} context One gh command context.
 * @returns {string|undefined} Verified repository, or unknown.
 */
function localRepository(context) {
  if (!context.certainContext) return undefined;
  if (context.env.GH_REPO) return repositoryFromSpec(context.env.GH_REPO);
  if (context.cwd === undefined) return undefined;
  const deadline = Date.now() + 5000;
  const read = (command, args) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("Repository lookup deadline expired");
    return execFileSync(command, args, {
      cwd: context.cwd,
      env: { ...context.env, GH_PROMPT_DISABLED: "1" },
      timeout: remaining,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  };
  try {
    const selected = read("gh", ["repo", "set-default", "--view"]);
    if (selected !== "") return repositoryFromSpec(selected);
    const remotes = read("git", ["remote"]).split("\n").filter(Boolean);
    if (remotes.length !== 1) return undefined;
    return repositoryFromSpec(read("git", ["remote", "get-url", remotes[0]]));
  } catch {
    // probe-direction: fail-closed — failed lookup grants no host exemption;
    // the caller retains its inspection path for an undetermined target.
    return undefined;
  }
}

/**
 * Resolve only active command arguments; prose cannot masquerade as routing.
 * @param {object} context One parsed gh call.
 * @returns {string|undefined} Verified owner/repository, or unknown.
 */
export function commandRepository(context) {
  if (!context.certain || !context.certainContext) return undefined;
  if (context.noun !== "api") {
    // gh 2.88.1 issue comment/edit/close and PR finder resolve a URL selector
    // before BaseRepo (--repo/GH_REPO/local default). Body option values are
    // not here.
    const selectors = context.positional.slice(2);
    const batch =
      context.noun === "issue" && context.positional[1]?.value === "edit";
    if (
      (batch && selectors.length > 1) ||
      (URL_SELECTOR_VERBS.has(context.positional[1]?.value) &&
        selectors.some(item => /^https?:\/\//u.test(item.value)))
    ) {
      if (!batch && selectors.length !== 1) return undefined;
      let repository, identity;
      for (const item of selectors) {
        // ParseIssuesFromArgs lets numeric selectors inherit the common URL repo.
        if (batch && /^#?[+-]?\d+$/u.test(item.value)) {
          const number = BigInt(item.value.replace(/^#/u, ""));
          if (BigInt.asIntN(64, number) !== number) return undefined;
          continue;
        }
        const selected =
          /^https?:\/\/[^/]+\/([\w.-]+)\/([\w.-]+)\/(issues|pull)\/\d+(?:[/?#].*)?$/u.exec(
            item.value
          );
        if (!selected || (context.noun === "pr" && selected[3] !== "pull"))
          return undefined;
        try {
          const host = new URL(item.value).hostname
            .replace(/^www\./u, "")
            .toLowerCase();
          const repo = batch
            ? `${selected[1]}/${selected[2]}`.toLowerCase()
            : repositoryFromSpec(`${selected[1]}/${selected[2]}`);
          const current = `${host}/${repo}`;
          if (
            !host ||
            !repo ||
            (identity !== undefined && identity !== current)
          )
            return undefined;
          identity = current;
          repository = repo;
        } catch {
          // probe-direction: fail-closed — invalid URL grants no host exemption;
          // the caller retains its inspection path for an undetermined target.
          return undefined;
        }
      }
      if (repository !== undefined) return repository;
    }
    const explicit = context.flags.get("--repo") ?? context.flags.get("-R");
    return explicit
      ? explicit.literal
        ? repositoryFromSpec(explicit.value)
        : undefined
      : localRepository(context);
  }
  const endpoint = context.positional[1];
  if (!endpoint?.literal) return undefined;
  let value = endpoint.value;
  if (/\{(?:owner|repo)\}/u.test(value)) {
    const repository = localRepository(context);
    if (repository === undefined) return undefined;
    const [owner, repo] = repository.split("/");
    value = value.replaceAll("{owner}", owner).replaceAll("{repo}", repo);
  }
  const found =
    /^(?:https?:\/\/[^/]+\/)?\/?repos\/([\w.-]+)\/([\w.-]+)(?:\/|$)/u.exec(
      value
    );
  return found ? repositoryFromSpec(`${found[1]}/${found[2]}`) : undefined;
}
