# Decision: Ratchet Policy — Absolute Floors, No Generic Creep

Date: 2026-08-12

Status: Accepted

Covers decisions **D2** and **D5** of `plans/improvement-notes-implementation.md`
(work units H, G part 2, and the closure of improvement-note item 14).

## Context

A working-session note proposed: *"Do not build ratchets. Fix all problems and prevent
re-occurrence with lint rules and other deterministic checks."*

This conflicts with shipped Lisa behavior. Lisa ships several ratchet families:

- BDD `coverageFloor` plus a `coverageFloorBaseline` approval path (a floor may only
  be lowered with a record naming platform/from/to/reason/ticket/approvedBy/runUrl
  **and** a maintainer-applied `bdd-floor-baseline` PR label).

  *Amended 2026-08-22 (PR_PLACEHOLDER):* the label requirement is removed; the
  complete record is the whole authorization. The label attested that a second
  person clicked, not that the behavior was gone, and it blocked the case it was
  most needed for — an agent retiring coverage for a feature the product genuinely
  no longer has, with no human in the loop to apply it. Record completeness is
  still enforced and still refused when partial.
- The `coverage` family in `threshold-ratchet-families.mjs` (`vitest`/`jest`
  thresholds, direction `min`).
- Stryker `thresholds.break` and the mutate-list.
- The `check-threshold-ratchet.mjs` mechanism itself — "thresholds may tighten, never
  weaken" — enforced across three layers (pre-commit, the push gate, CI vs
  merge-base), with lowering permitted only via a `thresholdRatchet.allow` entry
  merged from the baseline side. *Amended 2026-11-29 (#5227):* a fourth,
  agent-time layer (a PostToolUse hook, exit 2) ran after every edit and shell
  command and was removed under the proportion principle (#5219); a loosened
  threshold is caught at commit, at push and in CI.

  *Amended 2026-08-13 (#2531):* "from the baseline side" deadlocked the promotion lane.
  On a `dev` → `staging` promotion the baseline is the branch that is behind, so an
  exemption already approved upstream reads as newly added — and the remedy (record it
  in `thresholdRatchet.allow`) is itself the Tier 3 change being blocked. The allow list
  is now read from the head for a promotion between branches named in `deploy.branches`,
  where the head is upstream of the base and fully contains it. The discriminator is
  branch identity, not ancestry: a strict up-to-date branch-protection rule makes "the
  head contains the base" true of every ordinary PR, so ancestry alone would have
  retired Tier 3 entirely.

  *Amended 2026-09-06 (#3856):* an allow entry can now END. The list could only ever
  get longer — no expiry, no review, no removal, and nothing read the `reason` — so an
  exemption granted for a temporary condition outlived the condition and kept applying
  forever, and the set of gates actually enforced shrank monotonically while every
  individual decision that shrank it was correct at the time. An entry now carries
  `until: "YYYY-MM-DD"`, the day it is live through; past that day it stops exempting
  and the weakening it permitted is refused again, naming the entry, its scope, its
  reason and the remedy. The shape is `_thresholdsDivergence`'s, not a second
  mechanism: record the condition in an evaluable form, make the reason say what
  resolves it, and report staleness with the remedy rather than lapsing into
  "allowed". An entry naming no evaluable condition still exempts — refusing those
  would red-wall every project mid-migration — but is reported on every ratchet run
  until somebody gives it a condition or deletes it. `key: "*"` is reported as
  file-wide, because an exemption covering one key and one covering all of them are
  different risks wearing the same shape.

  *Amended 2026-11-20 (#5099):* the change that records an exception can now land.
  The ratchet refused every change that added an allow entry, in all three layers,
  and told the reader to land the entry "in its own human-approved change first",
  which was the change it had just refused. The only way through was to skip the
  local check and merge over the failing pull-request check, which no agent may do
  and which the check could not tell from a person doing it. Since #4687 the default
  policy is that an agent records a risk acceptance and a person can reverse it, so
  under `humanGate.mode: "access-only"` a change whose only ratchet findings are
  added entries is accepted in every layer, with a notice, when each entry has a
  reason and an `until` day that has not passed. The fence is unchanged and does
  not depend on that refusal: an entry exempts nothing until it is merged, and an
  entry that arrives with any other ratchet finding is refused. "Merged" means the
  same thing in every layer. The pull-request check reads the allow list from the
  base. The commit and edit checks baseline against HEAD, which is whatever the
  branch last committed, so there an entry counts only when a protected branch (the
  remote's default branch or a `deploy.branches` branch, as last fetched) also
  holds the identical entry; otherwise commit one could record an exception and
  commit two could use it. Which branches are protected is read from the remote's
  default branch, never from the branch's own config. A clone that has never fetched
  from `origin` has no merge to wait for and honours HEAD as before; one that has
  fetched but cannot name the remote's default branch honours no entry and names the
  command that fixes it. Only the remote named `origin` is consulted. This
  local rule can be argued with by whoever owns `.git` (the tracking refs are local
  files); the pull-request check is the layer that cannot. The mode is read from the baseline too, so a
  change cannot relax it for itself. Under `strict` an added entry is refused as
  before, and a change that makes the root config stop being `strict` is now
  reported as a loosening, because once merged it would let the next change record
  an exception with no person involved. It is reported only when the baseline
  literally declares `strict`, so a misspelt or unreadable mode can be corrected,
  and a promotion carries it once it has landed upstream. It is an ordinary
  loosening, so a merged allow entry for `.lisa.config.json` covers it, including a
  file-wide one. A route for `strict` needs proof that a
  person approved, which no layer of the check can see, and is not designed yet.

Brownfield onboarding depends on ratchets: a red project adopts incrementally instead
of being blocked until fully remediated.

The 2026-08-12 fleet audit supplied evidence on both sides.

**Against generic creep.** The creeping ratchets generate real churn with little
signal: acmeorga moved `maxLinesPerFunction` from 700 to 672 across **14 separate
PRs**, including a duplicate-work collision where two PRs both did "686 to 684";
acmeorgd has 128 commits touching budgets/ratchets in a breach → raise-to-unblock →
ratify-with-measurement → correct-the-stale-note cycle; acmeorgb has ~12
commits that only move a debt counter, one re-baseline committed twice.

**For deterministic replacement.** acmeorga `44891559` already executed the note's
philosophy unprompted: it retired a locally-built ratchet and generated seal-ledger
and re-homed the invariants into a local ESLint plugin plus an ast-grep rule, leaving
hand-maintained allowlists that "may shrink to zero." That is the pattern working in
the field.

**Against naive removal.** No downstream adopter has any `coverageFloor` at all — the
BDD floor and its baseline ratchet exist only in Lisa's template today, because the
fleet runs a pre-ratchet gate. So "remove the ratchet" is not the live question for
BDD; *first-time floor adoption* is.

## Decision

**Absolute floors stay. Generic "creep the number upward" machinery is removed only
where a named deterministic non-regression invariant replaces it, family by family,
with a brownfield migration defined first.**

Concretely:

1. **Keep as gates:** coverage minimums, the Stryker mutation break threshold, and any
   other absolute floor that answers "is this below the bar right now."
2. **Remove, per family, only with a replacement.** Deleting a ratchet also deletes
   the non-regression property it was providing. A family may lose its ratchet only
   when a deterministic invariant covers that property — for BDD, that an accepted
   mapping cannot disappear unless its scenario is validly retired, and that every new
   frontend behavior is mapped or waived.
3. **Sequence is load-bearing.** Replacement invariant lands → `thresholdRatchet.allow`
   entry merged → mechanism changed. Never the reverse. The threshold-ratchet checker
   is a Chesterton's fence guarding against agents granting themselves exceptions in
   the same change that weakens a gate; it is not to be relaxed casually.
4. **Prefer promotion over accumulation.** The acmeorga precedent is the preferred
   end-state: an invariant expressed as a lint or ast-grep rule with a shrink-to-zero
   allowlist beats a number that a PR nudges every week.
5. **Brownfield migration is part of the decision, not a follow-up.** For every family
   that changes, define what a mid-adoption project's floor and burndown become. For
   BDD specifically this means defining *first-time* floor adoption through the fleet
   gate resync, since no adopter has a floor today.

### D5: mutation and property testing stay as-is

No new implement/verify checkpoint. Current behavior is correct and stays:

- `fast-check` is **forced** on governed TypeScript projects (`package.lisa.json`
  `force.devDependencies`) — the library is always present.
- The mutation gate (Stryker via `mutation.gate.json`, Rails `mutation.gate.yml`) is
  **opt-in and configurable**, with a health check flagging "disabled without a
  justification."
- The `mutation-testing` skill is **on-demand**, AI-guided over changed files.

Making property tests or mutation runs mandatory on every ticket would be a new
requirement with a real time cost and no evidence of a gap it closes. Revisit only if
verify outcomes show one.

One related practice **is** adopted, from acmeorgd's backend rules, because it is cheap
and catches a real failure mode: **a guard must be mutation-proven** — introduce the
exact regression the guard exists to prevent, verify exactly one test fails, revert.
It was born from a guard that pinned one field and let the regression through with all
50 tests green. This lands as an eager rule or guard-authoring step (work unit B/N),
not as a gate.

## Alternatives Considered

- **Kill all ratchets now.** Rejected: it silently removes non-regression protection
  from families that have no replacement, and it would make previously gained coverage
  free to lose. The note's intent (stop managing debt by nudging numbers) is honored by
  the replacement requirement, not by deletion.
- **Keep everything, treat the note as host-project policy only.** Rejected: the fleet
  churn evidence is strong enough that generic creep should not be Lisa's default
  posture. Doing nothing upstream leaves every project re-deriving acmeorga's fix.
- **Freeze each floor at its current value.** Rejected as a general answer: for BDD it
  permits later loss of accepted coverage, and a fixed 100% floor instead requires full
  behavior backfill before the first frontend change. Neither is acceptable as a blanket
  rule, which is why the replacement invariant is required per family.

## Consequences

- Work unit H proceeds as: inventory families → ship replacement invariant → allow
  entry → remove the creep mechanism → update health checks, bootstrap docs, and
  tests.
- Work unit G part 2 (promoting obligation coverage from a `lisa-verify` flow
  obligation into the gate's enforced defect set) is decided by whether H's BDD
  replacement invariant needs it; if not, the plan records that it stays a flow
  obligation.
- No coverage family may become easier to regress accidentally because its ratchet was
  deleted. That is the acceptance test for H.
- Improvement-note item 14 is closed with no Lisa change beyond the mutation-proven-guard
  practice.
