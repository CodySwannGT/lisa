# Ready-Role Filing

> Demoted from the always-on eager tier by CodySwannGT/lisa#3992. The
> section below is the former eager head, preserved verbatim; the full
> contract follows it. Reachable on demand via [the rule index](../eager/00-rule-index.md).

## Ready-Role Filing (load-bearing)

Filing a work item without the ready role is an **incomplete handoff** — build-intake scans the ready lane and nothing else, so the item is never picked up. A correct write plus a missing role still loses the work.

## Value precedes readiness

Apply `do-it-now`'s **Worth doing** guidance before deciding to file. A declined observation produces no ticket and needs no `human_gate`; it is not an incomplete handoff. Build-ready means both worthwhile and complete enough to build. Do not invent work merely to satisfy this filing contract.

## Omitted means NOT ready — on every tracker

**An omitted `build_ready` is NOT build-ready on JIRA, GitHub, and Linear alike.** Ready is an explicit claim, never an accident of which tracker a project configured. This is a **breaking change** for GitHub and Linear callers, which previously treated omission as ready; `lisa-github-validate-issue` F4's compensating omitted → `true` normalization is removed with it.

## Every filing declares one of three things

- **`build_ready: true`** — complete enough to build; enters the ready lane for auto-pickup. Required for an accepted worthwhile defect found during other work, so it is claimable next cycle with no human flipping status.
- **`human_gate: "<the act a person must perform>"`** — deliberately held outside the queue because the item needs an **act an agent cannot perform** (see "What a human gate is" below). The writer checks the reason first, refuses one that names only a topic, then stamps a visible line naming the act plus `<!-- [lisa-human-gate] reason=<short-slug> -->` so the hold is auditable.
- **The container declaration** — `None — container: state rolls up from children`, the canonical line `derived-branch-plan` defines and every writer stamps in place of a Target Backend Environment. A container is never build-ready (`leaf-only-lifecycle`) and needs no gate, so it declares the third thing instead. Deliberately **not** keyed on `--label type:Epic`: a declared type is a claim that costs a leaf nothing and leaves it looking buildable, where the container line costs the item the environment and Branch Plan a leaf needs to be built. It is refused alongside a by-design leaf type (`type:Bug` / `type:Task` / `type:Sub-task` / `type:Improvement`) — an item cannot be a container and a leaf at once.

**A decision is not a gate.** A choice between options with a reasonable default — what to name a role, how to classify existing state, when to dispatch a follow-up, which policy to adopt — is the agent's to make. **Decide and record:** pick the default, write the decision on the item, and file it `build_ready: true`.

Filed, not ready, and no `human_gate` is the **incomplete handoff** case — writers reject it and name both ways to resolve it. `build_ready: false` with no reason is the same omission with a value attached. `build_ready` stays subordinate to `leaf-only-lifecycle`: a container is never build-ready and needs no gate.

## The named exception

`lisa-exploratory-qa` is the named human-gate exception **only under `humanGate.mode: "strict"`**. There it files findings not-ready by design, because a person judges their product significance, and it pairs `ready=false` with an explicit `human_gate` reason. Under the default `"access-only"` mode `ready` defaults to true: the agent judges significance itself, records that judgement on each finding in a `Decision:` line, and files a worthwhile, complete finding `build_ready: true`; a person can reverse it. An operator who passes `ready=false` is placing an explicit operator hold, filed with its own `human_gate` reason. The sibling `e2e-coverage-gaps` skills are the contrast (a missing test is not a product question, so they file build-ready).

`lisa-repair-intake` sweeps for open items that are neither in the ready role nor marked `[lisa-human-gate]`, and surfaces them rather than promoting them.

## Where this rule is enforced

The ticket-writing skills enforce it. `lisa-tracker-write` and the vendor writers (`lisa-github-write-issue`, `lisa-jira-write-ticket`, `lisa-linear-write-issue`) refuse a leaf that carries **none of the three declarations**, and `lisa-track` routes through them. File through them, not with a bare `gh issue create`, `gh api`, `linear`, `jira`, `acli` or `curl` call. There is no tool-call hook behind this rule any more: the one that existed was removed in CodySwannGT/lisa#5230 because it ran before every tool call and kept refusing work that filed nothing. `lisa-repair-intake` finds what slips past (see Recovery).

**The role is the TARGET repository's, not the caller's.** A creation addressed at another repository — `--repo` / `-R`, or a `repos/<org>/<repo>/issues` endpoint — declares that repository's build-ready role: `hardening.upstreamReadyRole` (default `status:ready`) when the target is `hardening.upstreamRepo`, and the stock `status:ready` otherwise. A creation naming no repository, or naming the project's own `github.org`/`github.repo`, uses the project's own role. A declaration is required either way; only its vocabulary changes.

---

A work item that is filed but never given the ready role is an **incomplete handoff**. No other agent will ever pick it up: build-intake scans the ready lane and nothing else. The originating failure is small and entirely typical — an agent closed a ticket it could not reproduce, filed the real defect it found beside it, and left the new ticket sitting. The defect was correct, the write succeeded, and the work still died.

This rule makes the ready role an **explicit claim** at every filing site, and makes omission mean the same thing on every tracker.

## The one normalization

**An omitted `build_ready` means NOT build-ready — on JIRA, on GitHub, and on Linear alike.**

Before this rule the three writers disagreed, and the disagreement was invisible at the call site:

| Tracker | Omitted `build_ready` (before) | Omitted `build_ready` (now) |
|---|---|---|
| JIRA | project's default created status — **not ready** | unchanged — **not ready** |
| GitHub | `status:ready` applied — **ready** | **not ready** |
| Linear | created in the configured `ready` state — **ready** | **not ready** |

So the same vendor-neutral `lisa-tracker-write` call produced a different lifecycle outcome depending on which tracker a project had configured. That is a leak in the abstraction the shim exists to provide: switching trackers must not change behavior.

**This is a breaking change for GitHub and Linear callers.** Any caller that omitted `build_ready` and relied on implicit ready must now pass it explicitly. That is the point rather than a cost of it: the only paths affected are ones that were silently depending on a provider-specific default, which is exactly the class of bug this rule exists to eliminate. `lisa-github-validate-issue` F4's compensating normalization (omitted → `true`) is removed with it — a validator that re-introduces the old default would simply move the leak.

The safe direction is the implicit one. A ticket that reaches a build queue by accident is worse than one that waits, because the queue is what agents act on autonomously.

## Every filing declares one of two things — three, counting containers

A writer accepts a filing only when it carries **one** of:

- **`build_ready: true`** — the item is complete enough to build and enters the ready lane for auto-pickup. This is the correct answer for an accepted worthwhile defect found during other work.
- **`human_gate: "<the act a person must perform>"`** — the item is deliberately held outside the queue because it needs an act an agent cannot perform. The writer validates the reason (see "What a human gate is" below), then stamps a visible marker naming that act so the hold is auditable rather than indistinguishable from an accident:

  ```text
  Held for a person to <act>: <reason>.
  <!-- [lisa-human-gate] reason=<short-slug> -->
  ```

Filed, not ready, and no `human_gate` is the **incomplete handoff** case: the writer rejects it and names the two ways to resolve it. `build_ready: false` without a `human_gate` reason is the same failure spelled differently — it is not a gate, it is an omission with a value attached.

`build_ready` remains strictly subordinate to `leaf-only-lifecycle`: a container is never build-ready regardless of what a caller passes, and a container needs no `human_gate` because its state rolls up from its children rather than being claimed.

### The container declaration

A container is neither build-ready nor held. Asking it to declare one of those would mean writing something untrue, and both available lies corrupt data another control reads: a stamped role puts a container in the lane build-intake claims from, and a fabricated hold marker is a state change with no inverse.

So a container declares a **third** thing — the canonical container line the `derived-branch-plan` rule already defines and every writer already stamps in place of a Target Backend Environment:

```text
## Target Backend Environment

None — container: state rolls up from children
```

**Not `--label type:Epic`.** A declared type is a claim, and one that costs a leaf nothing: the item it produces still looks buildable. The container line is self-limiting instead: writing it costs the item the Target Backend Environment and Branch Plan a leaf needs to be built at all, so it is only useful to something that actually is a container.

Do not put the declaration beside a **by-design leaf type** (`type:Bug` / `type:Task` / `type:Sub-task` / `type:Improvement`, or the `--type` spelling on a state-based tracker) — an item cannot be a container and a leaf at once. Story and Spike are deliberately not in that set: `leaf-only-lifecycle`'s childless-parent exception makes them leaf-or-container depending on child work, and a decomposition legitimately files a parent Story before the children that make it one.

One string, defined in one rule, stamped by the writers and read by `lisa-repair-intake`.

## What a human gate is

A human gate is for an **act an agent cannot perform**. It is not for "a pending product call": almost any open choice can be read as one, and reading it that way held plain decisions for a person whose answer was nearly always "you decide" — nine in one week in one portfolio repository, every one overruled, and three more filed hours after the operator's standing direction was recorded (CodySwannGT/lisa#4658). Each false gate costs an operator interruption and stalls the work until someone notices.

The acts that qualify are the ones an agent **lacks access to** perform. Each gate's text must name that access:

| Act id | Act the agent lacks access to | Examples |
|---|---|---|
| `credential` | Complete a login or supply a credential only a person holds | an interactive SSO, OAuth or MFA login; an API key created in a vendor console; a password or private key only a person holds; a secret store the agent cannot write |
| `spend` | Spend money | a paid plan, a purchase, a paid-account upgrade |
| `external-account` | Open an external account | a vendor or provider account in a person's or the company's name |
| `legal-signoff` | Sign a legal agreement on the company's behalf | a contract, BAA or DPA, license acceptance |
| `person-only-account` | Act from an account only a person holds | a protected-deployment required reviewer, a ruleset approval that must come from a person |
| `unreachable-system` | Act in a system the agent cannot reach | granting the agent an access it lacks, admin rights, an on-site or hardware step |
| `operator-hold` | Honour a hold the operator explicitly asked for | the operator said to hold this item, or passed `ready=false` to a filing skill |
| `human-authored-surface` | Edit a file the project says only people write (the authorship rule, not missing access; held in both modes) | a promotion, demotion or retirement that lands in a host's `.agents/rules/`, `PROJECT_RULES.md` or `AGENTS.md` |
| `own-dependency-copy` | Approve maintaining our own copy of an open-source library (not missing access; held in both modes) | a fork, a patch carried through patch-package, Bun or pnpm `patchedDependencies` or `yarn patch`, or a vendored copy: step 7, the last, of the `lisa-security-audit-handling` ladder, reached only when refreshing, upgrading, overriding, excluding an unreachable advisory, replacing the dependency and fixing upstream cannot resolve it. A copy is maintenance taken on indefinitely, and copy-overwrite ships it to every host |
| `project-policy` | A decision class this project declared human-only | `humanGate.humanOnly` in `.lisa.config.json` |

**Everything else is a decision.** That includes acts older wording reserved for a person: a product, scoping or design call; accepting a risk; a compliance judgement; naming an accountable owner from the evidence available; promoting or demoting a learning; a harness intervention; retiring an automation; judging an exploratory-QA finding's significance; picking an epic or parent; ratifying a dependency; and a threshold-ratchet exception. (Ratifying a dependency is a decision; maintaining our own fork, patch or vendored copy of one is the `own-dependency-copy` gate above.) The agent decides and records: it picks the reasonable default, writes the decision on the item (a `Decision:` line saying what was chosen and why), and files it `build_ready: true`. A person who disagrees reverses it on the item; nobody had to be interrupted first.

**The reason must name the act.** `human_gate: "role-split-triage"` names a topic and is refused; `human_gate: "the production payment-provider secret key only the founder holds"` names an act and is accepted. The check is executable, and every writer runs it before stamping a hold:

```bash
node "${CLAUDE_PLUGIN_ROOT:-node_modules/@codyswann/lisa/plugins/lisa}/scripts/human-gate-act.mjs" check --reason "<the human_gate reason>"
```

It prints a JSON verdict and exits `0` (a legitimate gate: use its `label` in the visible line), `1` (refused: its `remedy` names the decide-and-record path, so do not file the item held), or `2` (usage or config error: stop and report). The vocabulary is closed on purpose. A list of acts can be audited; a list of "topics that feel important" is the reading that produced the false gates.

### A project can widen the gate

A project that wants a decision class to stay human-only declares it, rather than every project inheriting the widest reading:

```json
{ "humanGate": { "humanOnly": ["pricing", "hiring"] } }
```

A reason naming a declared class (as a whole word) is accepted, in either mode. `.lisa.config.local.json` replaces the list when it sets one. Nothing widens the gate implicitly.

### A project can choose the stricter gate

`humanGate.mode` sets how wide the gate is. `"access-only"` (the default) is the table above. A project that wants a person in more decisions sets `{ "humanGate": { "mode": "strict" } }`, which restores the older gate:

- three more acts count as human gates again: `compliance-signoff` (a HIPAA, GDPR or SOC 2 approval), `accountable-person` (naming an accountable person), and `lisa-policy` (a call Lisa's own policy used to reserve for a person: exploratory-QA findings, learnings promotion and demotion, harness interventions, automation retirement);
- `dependencies.humanSignOff` defaults to `"default"` (a person ratifies) instead of `"none"`, and `learnings.lowConfidence` defaults to `"human-triage"` instead of `"auto-merge"`.

A key the project sets explicitly always wins over the mode. The effective values are printed in the session's `lisa-resolved-config` block.

### Existing invalid holds are lifted, with no person involved

Holds filed under the old wording keep stalling items, and an operator should never have to comment to release one. The intake and repair sweeps re-evaluate every open `[lisa-human-gate]` hold against this definition with `planHumanGateLift` (`scripts/human-gate-lift.mjs`). The sweep lifts a hold only when it is sure. Its reason slug must name only a topic, no hold-related line (any marker line, any "Held for …" line, or the line beside one) may name an act, and no secret or act token (a credential, password, MFA code, API key, token, secret, signature, BAA or contract, admin rights, access, spend, budget, payment or money, legal or compliance) may appear anywhere in that text, judged as one set. Any doubt keeps the hold: a wrongly kept hold costs one interruption, while a wrongly lifted credential hold dispatches work that cannot succeed. For a hold that passes, the sweep:

- posts a visible `[lisa-human-gate-lifted] reason=<slug>` comment explaining why;
- removes the `human_needed` marker label;
- moves the item to the build-ready role (unless it has since moved to another lifecycle lane).

This is not a forged human release. A release records a person's answer, so it must come from a trusted human. A lift records that the hold was invalid under this contract, so there is nothing for a person to authorize. Its authority comes from re-classifying the hold rather than from who wrote the comment: a lift comment naming a valid hold discharges nothing. Valid holds (a credential, spend, a signature) are untouched and still wait for their act. A label-only hold (an access block, a blocked verdict) declares no reason to judge and is never lifted.

Every reader of the hold verdict passes the project's `humanGateMode` (`humanGate.mode`) and `humanOnly` classes (`humanGate.humanOnly`) alongside `comments` and `trustedHumanActorIds` (`classifyReadyCandidate`, `classifyPreWorkCandidate`, `planHumanGateReconciliation`, `planHumanGateRelease`, `planLabelNormalization`, `planHumanGateLift`). A reader that omits either judges a hold that setting makes valid as invalid, so a lift comment naming that hold would discharge it there. `node scripts/human-gate-act.mjs policy` prints the effective `{ "mode", "humanOnly" }`; an invalid mode fails safe to `"strict"` and is reported on stderr.

## Complete defects found during other work are filed build-ready

Any defect discovered while doing something else, which is complete enough to build, is filed through `lisa-track` / `lisa-tracker-write` with **explicit `build_ready: true`**. It must be claimable by build-intake on the next cycle with no human flipping status. "Complete enough to build" is the `work-item-definition-of-ready` bar — reproduction, observed-versus-expected, and Gherkin acceptance criteria — not a placeholder to be fleshed out later.

The same explicitness applies in the other direction. A filing that genuinely needs an act an agent cannot perform declares `human_gate`; it does not simply omit the flag and hope the tracker default is the merciful one.

## Mid-build filings are a planning signal

A ticket a worker has to file **while building** a dispatched item, because that item was mis-scoped, mis-split, or depends on work nobody filed, is filed exactly as above. It is also evidence that planning let a gap through, and it is routed as such: the filer sends one `planning-miss` candidate through `lisa-persist-learning`, with the item being built (never the new ticket) as `triggering_issue` and the check planning should have run as the rule. `lisa-implement` owns the step and its exclusions (outages, credentials, tool access, flaky tools, and decisions planning flagged as human gates); the judge decides whether it really was a miss. The signal never delays or changes the filing.

## The named exception: `lisa-exploratory-qa` (strict mode)

Under `humanGate.mode: "strict"`, `lisa-exploratory-qa` files its findings **not** build-ready, and that is **correct** — it is the named human-gate exception under this rule, not drift to be repaired. Exploratory QA is a first-time-user experience pass, and in strict mode a person judges each finding's product significance. Its `ready=false` is therefore paired with an explicit `human_gate` reason and stamped with `[lisa-human-gate]` — an explicit human-gate marker, never a bare omission.

Under the default `"access-only"` mode the agent makes that significance call itself. It records its judgement on each finding in a `Decision:` line (why it matters, or why it was dropped), files a worthwhile, complete finding `build_ready: true`, and a person can reverse it. An operator-passed `ready=false` is an `operator-hold`, not this exception.

The sibling `e2e-coverage-gaps` skills are the contrast: a missing automated test is not a product question, so they file `build_ready: true` by default.

Other legitimate human-gate filings follow the same shape. In either mode: provisioning tickets for access the agent lacks (a credential, a login, an access grant), and a promotion ticket whose change lands on a surface declared human-authored (a host's `.agents/rules/`, `PROJECT_RULES.md` or `AGENTS.md`), which no agent writes — an authorship rule, not an access gate. Under `strict` only: `lisa-learnings-audit` promotion/demotion tickets, `lisa-improve-harness` intervention proposals and automation-retirement proposals. Each declares its `human_gate` reason rather than relying on a default.

## How this rule is enforced

Two controls carry it, and neither runs on every tool call.

- **At filing: the writers.** `lisa-tracker-write` and the vendor writers refuse a leaf that is neither build-ready nor held with a reason, and name both ways to resolve it. Every Lisa flow that files a ticket goes through them, by way of `lisa-track`.
- **After filing: the sweep.** `lisa-repair-intake` reports any recent open item whose readiness nobody declared (see Recovery), so a ticket filed around the writers is found rather than lost.

### Why there is no tool-call hook

There used to be one. A conformance audit of the ~13 issues filed during the session that shipped this rule found **13 of 13 bypassed it**, with zero `lisa-track` / `lisa-tracker-write` invocations, so a `PreToolUse` guard was added that refused a direct tracker-creation command carrying no declaration.

It was removed in CodySwannGT/lisa#5230 under the Proportion principle. To see a creation on every substrate it had to start before every tool call of any kind, on every agent. It grew to about 2,700 lines of shell, 40 of its first 45 commits were fixes to it, and it kept refusing commands that filed nothing: a script whose working directory it could not determine, a document about filing that was only being read, a local task tool, a comment tool. The harm it prevented is recoverable (the ticket exists and the sweep finds it); the work it blocked was not getting done at all.

The lesson that prose alone did not bind still stands. What changed is where the control sits: in the skill that does the filing and in the sweep that audits the result, not in front of every command.

### Which repository's vocabulary answers

A filing declares a build-ready role. Whose role that is depends on **where the item lands**, not on whose config file is nearest. Filing upstream is routine: `lisa-persist-learning` step 6 files a redacted hardening ticket at `hardening.upstreamRepo` on a cron, and that repository runs *its own* build queue off *its own* ready role.

- **No target named, or the project's own `github.org`/`github.repo`** — the project's own role.
- **The configured `hardening.upstreamRepo`** — `hardening.upstreamReadyRole`, defaulting to `status:ready`.
- **Any other repository** — the stock `status:ready`. Lisa has no configuration describing it, and the caller's token is categorically not its lane.

Never use `[lisa-human-gate]` to get a build-ready report into another repository: it stamps the report as held for a person, and the target's build queue scans the ready role and nothing else.

`/lisa:track` routes through `lisa-tracker-write` to the **caller's own** tracker and therefore cannot file upstream. For a cross-repo filing use `bunx @codyswann/lisa file-upstream`, which composes a public-safe body through an allowlist projection.

### Declaring on a hand-written creation

When a creation has to be typed by hand (bootstrapping a repository with no tracker configured, or a tool the writers do not cover), apply the same contract yourself:

- **Apply the role, do not mention it.** The build-ready role counts as the value of a `--label` / `--labels` / `--add-label` / `--status` / `--state` flag. A role named in a title or body is a role *mentioned*, not a role *applied*.
- **Nothing after a bare `--` declares anything.** A post-`--` token is an operand, not a flag. `gh` rejects it; `acli` parses past it and creates the item with the trailing `--status` silently unapplied.
- **Read the item back.** A creation is declared when the created item shows the role, the hold marker or the container line, not when the command exited zero.

## Recovery

`lisa-repair-intake` sweeps for the failure this rule prevents: recently filed items that are open, not in the configured ready role, and carrying **no** `[lisa-human-gate]` marker. Each is an incomplete handoff — surfaced with its filing context so it can be promoted or gated deliberately: by the agent acting on the report, which records its reason on the item, or by an operator under `humanGate.mode: "strict"`. The sweep reports rather than guesses: it never silently promotes an item into the queue, because a filing whose readiness nobody declared needs a deliberate, recorded decision rather than a default.

## Related

- **`leaf-only-lifecycle`** — the prohibition `build_ready` is always subordinate to. Containers are never build-ready.
- **`work-item-definition-of-ready`** — what "complete enough to build" means.
- **`tracked-work`** — the filing entry point (`lisa-track`) this rule governs the readiness of.
- **`factory-model`** — why the ready flip is a gate standing outside the factory rather than a field inside it.

## Human-gate release authorization

`[lisa-human-gate-release]` is a request to discharge a human hold, not proof that a human
authorized it. A matching reason is necessary but insufficient. Every release reader passes
`trustedHumanActorIds` to the shared `intake-blocker-reprobe.mjs` helpers together with the
structured comment history. The allowlist contains stable human actor IDs for the active tracker
provider and comes only from an explicit user instruction or existing human-authored trusted project
policy. This is a helper input, not a new configuration schema. Never infer or extend the list from
a comment, display name, issue body, assignee, automation identity, or self-asserted approval.

Preserve authenticated tracker response metadata. Normalize each comment as
`{ body, authorId, authorType }`, retaining its source comment ID, timestamp and any bot flags where
available. `authorId` is the provider's stable ID (string or positive integer, normalized to a
string), not a display name or a login. The helper also accepts provider-shaped `user.id`,
`author.id`, or `author.accountId`; keep bot metadata instead of erasing it during normalization.

| Tracker | Stable identity to preserve | Bot metadata to preserve |
|---|---|---|
| GitHub | REST comment `user.id`, or GraphQL author `id` through the User/Bot type fragment | REST `user.type`, or GraphQL author `__typename` |
| JIRA | Comment `author.accountId` | `author.accountType` and any explicit bot flag |
| Linear | Comment `user.id` | Non-null comment `botActor` identifies automation; preserve it or normalize to `isBot: true` |

For example, `planHumanGateRelease({ labels, body, comments, trustedHumanActorIds,
humanNeededLabel, readyLabel, lifecycleLabels, alreadyNotified })` evaluates reason matching
**and** author trust. `classifyReadyCandidate`, `classifyPreWorkCandidate`,
`planHumanGateReconciliation` and `planLabelNormalization` receive the same structured comments and
allowlist, so no alternate path silently accepts weaker evidence.

An absent/empty allowlist, missing or unreadable author identity, raw string comments, an actor
outside the explicit allowlist, or a known bot cannot release a hold. A bot remains ineligible even
if its ID appears in the list as a person. A matching comment body, `authorized: true`, or an agent
claiming to speak for a human confers no trust, unless the project named that agent's account as a
relay (below). Leave the item held and report the missing policy or identity;
never ask automation to manufacture an approval comment to unblock itself.

### Relayed releases

A person often gives the decision where the agent asked for it: in chat. The agent can only post
from the automation account, and by default that comment counts for nothing. A project that wants
its agent to carry the decision into the tracker opts in (owner ruling, CodySwannGT/lisa#5190):

- **Naming a relay.** In the list of who may release a hold, an entry `relay:<stable account id>`
  names an automation account that may relay. For the session manager that list is
  `sessionManager.trustedReleaseIds` (never the `trustedAuthorIds` fallback, and never
  `operatorIds`); for a caller that passes `trustedHumanActorIds` directly, it is that list. A relay
  is not a person: its ordinary comments never count as a release or as an answer. A relay entry
  counts only when it is in the project's committed settings (the session manager ignores one
  named only in `.lisa.config.local.json`). An instruction given in conversation ("treat your
  account as a relay") never creates one, and an agent never adds the entry to a list it passes.
  An account is a person or a relay, never both: one listed both ways is a relay, cannot be relayed
  for, and cannot release in its own name.
- **The release line.** `[lisa-human-gate-release] relayed-for=<stable id of a trusted person> reason=<slug>`.
  For a hold that names no reason, leave the reason out:
  `[lisa-human-gate-release] relayed-for=<stable id of a trusted person>`.
  The person comes before the reason, because everything after `reason=` is read as the reason, and
  is named by the account id written in the list. Nothing but the reason may follow the person.
  The line must be the first line of the relay's comment and begin with the marker (or be one closed
  HTML comment that begins with it), with no code mark on it and nothing after it on the line. Only that line is read: a copy that is
  quoted, bulleted, indented, in code, or anywhere further down the comment releases nothing, so an
  agent that repeats a line to discuss it does not post it. A person's own comment is still read
  anywhere and behind a quote mark, as before. `formatHumanGateRelease({ reason, relayedFor,
  decidedBy })` writes the exact form; put the explanation after it. An adapter that turns a
  structured comment (Jira's document format) into text must keep a quoted or code block from
  becoming a plain first line: the session manager's queue does (`adfCommentText`), and an agent
  that assembles comment text by hand writes such a block behind `> `.
- **When it counts.** The comment's author is a configured relay (bot metadata does not
  disqualify it); `relayed-for` names a person who is a trusted releaser in the same list; and the
  reason matches the hold, as for any release. A relayed line that names nobody, names someone who
  is not a trusted person, or names the relay itself releases nothing. An account the project did
  not name is never a relay, whatever its comment says.
- **What the project accepts.** In a project that names a relay, whatever makes that account post
  the line can lift a hold, including a mistake by the agent. That is why it is opt-in, and why a
  project that names none behaves exactly as described above.

What an agent does when a trusted person tells it, in any channel, to release a hold:

1. Check whether the project named the account it posts from as a relay.
2. **If it did:** post the relayed release, and say in the same comment, in plain English, who gave
   the instruction, where and when. Read the item back and confirm the hold reads as released.
3. **If it did not:** do not post a release. Tell the person at once that the release has to come
   from their own tracker login, give them the exact line to paste and a link to the item, and say
   that the project can name a relay to avoid this next time. Never report the item as released.

Unheld items remain unheld, and an authorized matching release still permits the existing recovery
path. Keep historical hold and release comments; do not rewrite the description to erase a hold.
