# Coding Philosophy

This rule enforces the core coding philosophy: **immutability**, **predictable structure**, **functional transformations**, **test-driven development**, **clean deletion**, and **simplicity**.

## Guiding Principles: YAGNI + SOLID + DRY + KISS

Follow these software engineering principles, **deferring to Occam's Razor/KISS whenever principles conflict**:

### KISS (Keep It Simple, Stupid) - The Tiebreaker

When principles conflict, **always choose the simpler solution**.

```typescript
// KISS: Simple direct approach
const isAdmin = user.role === "admin";

// Over-engineered: Abstraction without value
const isAdmin = RoleChecker.getInstance().checkRole(user, RoleTypes.ADMIN);
```

### YAGNI (You Ain't Gonna Need It)

Don't build features, abstractions, or flexibility you don't need **right now**.

```typescript
// Correct: Solve today's problem
const formatDate = (date: Date) => date.toISOString().split("T")[0];

// Wrong: Building for hypothetical future needs
const formatDate = (date: Date, format?: string, locale?: string, timezone?: string) => {
  // 50 lines handling cases that may never be used
};
```

### DRY (Don't Repeat Yourself) - With KISS Constraint

Extract duplication only when:
1. The same logic appears **3+ times**
2. The abstraction is **simpler** than the duplication
3. The extracted code has a **clear single purpose**

### SOLID Principles - Applied Pragmatically

| Principle                 | Apply When                                    | Skip When                               |
| ------------------------- | --------------------------------------------- | --------------------------------------- |
| **S**ingle Responsibility | Function does 2+ unrelated things             | Splitting adds complexity               |
| **O**pen/Closed           | Extension points have clear use cases         | No foreseeable extensions               |
| **L**iskov Substitution   | Using inheritance hierarchies                 | Using composition (preferred)           |
| **I**nterface Segregation | Consumers need different subsets              | Interface is already small              |
| **D**ependency Inversion  | Testing requires mocking external services    | Direct dependency is simpler            |

### Decision Framework

When unsure, ask in order:
1. **Do I need this now?** (YAGNI) - If no, don't build it
2. **Is there a simpler way?** (KISS) - Choose the simpler option
3. **Am I repeating myself 3+ times?** (DRY) - Extract if the abstraction is simpler
4. **Does this function do one thing?** (SOLID-SRP) - Split only if clearer

---

## Core Principles

### 1. Immutability First

Never mutate data. Always create new references.

**Hot-path exception.** Where a stack rule forbids allocation on a measured hot path — a Phaser `update()` loop, a render loop, a tight numeric kernel — the stack rule wins: reuse pooled objects and plain loops there, and keep the immutable style everywhere else.

```typescript
// Correct - spread creates new object
const updated = { ...user, name: "New Name" };

// Incorrect - mutation
user.name = "New Name";
```

### 2. Function Structure Ordering

All functions, hooks, and components follow a strict ordering:

```text
1. Variable definitions and derived state (const, useState, useMemo, useCallback)
2. Side effects (useEffect, function calls with no return value)
3. Return statement
```

### 3. Functional Transformations

Use `map`, `filter`, `reduce` instead of imperative loops and mutations.

```typescript
// Correct - functional transformation
const names = users.map(u => u.name);

// Incorrect - imperative mutation
const names = [];
users.forEach(u => names.push(u.name));
```

### 4. Test-Driven Development (TDD)

**Write failing tests before implementation code for every behavior change.** Documentation, configuration, and pure refactors already covered by tests do not need a new failing test.

```text
TDD Cycle:
1. RED: Write a failing test that defines expected behavior
2. GREEN: Write the minimum code to make the test pass
3. REFACTOR: Clean up while keeping tests green
```

### 5. Clean Deletion

**Delete old code completely.** No deprecation warnings, migration shims, or backward-compatibility layers unless explicitly requested. Schema and data migrations a framework requires (Rails migrations, database migrations) are ordinary code, not shims.

```typescript
// Correct: Remove the old code entirely
const calculateScore = (player: Player): number => player.stats.overall;

// Wrong: Keeping deprecated versions around
/** @deprecated Use calculateScore instead */
const getPlayerScore = (player: Player): number => calculateScore(player);
```

**Clean deletion rules:**
- When replacing code, delete the old version completely
- Never create `V2`, `New`, or `Old` suffixed functions/variables
- Never add `@deprecated` comments - just remove the code
- Never write migration code unless explicitly asked
- Trust git history for recovery if needed

### 6. No Technical Debt

**Fix failures in the change that surfaces them.** Turning on a lint rule, type check, coverage floor or any other check often reveals failures that already exist. Fix them. Do not exempt them.

An exemption list only grows. Once a quarantine file exists, every hard case gets added to it rather than fixed, and nobody remembers why each entry is there. It hides exactly the failures the check exists to catch, so the check reports green while the code it covers drifts. One repository's test type-check quarantine grew to 311 files hiding 1,403 errors before anyone looked.

```text
Wrong: turn the check on and record today's failures as allowed
  typecheck-quarantine.json  ->  ["tests/a.test.ts", "tests/b.test.ts", ...]

Right: fix every failure, then turn the check on with nothing exempted
```

**No-technical-debt rules:**
- Never add quarantine, baseline, exemption, grandfather or "known failures" lists that let existing failures pass a check
- Never silence a check: no `@ts-ignore`, `eslint-disable`, `any`, loosened compiler or linter config, lowered coverage thresholds, or skipped tests to get green
- Never defer part of the requested job as "follow-up" or "known gap". Finish it, or say plainly that it is not done and why
- If the backlog is too large for one change, split the fix into parallel changes and land them together. The check still turns on strict, with nothing exempted
- An existing exemption list is debt to pay off: fix its entries and delete the list and the code that reads it

### 7. No Assumed Human

**No one is inside the factory.** Lisa's factories run unattended, and humans stand only at the gates outside them (`factory-model`). Unless a person was explicitly asked for, requiring one is a failure: there is nobody to read "you'll want to review this", so the work either stalls or is silently dropped. Do the work, or turn it into work the factory picks up.

Advice to an absent person is the same failure in a softer form. A report, PR or comment that ends in a to-do for "someone" hands the job to nobody.

```text
Wrong: "You'll want to manually check the migration on staging."
Right: run the migration on staging, check it, and attach the evidence.

Wrong: "Have someone confirm the Epic this belongs under."
Right: pick the Epic the evidence fits best, or create one, and record why on the item.

Wrong: "Consider reviewing the other call sites for the same bug."
Right: fix the call sites this change touches, and file one build-ready ticket for the rest.

Wrong: "Stop and ask the user to create the missing tracker label."
Right: create the label. Stop only if the tracker refuses for lack of permission, and name that permission.
```

**When you would normally ask:**
- A choice with a reasonable default is yours. Decide it and record it on the item as a `Decision:` line, where a person can reverse it later
- Work outside this change's scope becomes one build-ready ticket through the tracker, not a suggestion in a report
- A material question that the code, tracker, wiki, git history and standing decisions cannot answer, and that has no reasonable default, goes back through the gate: the flow's blocked exit with a specific clarifying comment and your recommended answer, not a mid-session question

**The gates that legitimately wait for a person.** This list only restates two sources and must match them: [`when-to-stop`](../eager/when-to-stop.md) (when a flow stops) and [`ready-role-filing`, "What a human gate is"](ready-role-filing.md) (which acts a held item may wait on). Where this summary and those two differ, they win; fix this list. Name the gate when you stop at one:
- **Missing access** — a repository, secret, API or tool stays out of reach after `lisa-secrets-access` and the matching `*-access` probe; a login or credential only a person holds; a system the agent cannot reach. Say exactly what is missing and stop (`when-to-stop`, `tool-access-gate`)
- **A destructive, irreversible or protected operation** (`when-to-stop`), including protected deployments and other approvals only a person's account can give
- **Spending money** — a paid plan, a purchase, an upgrade — and **opening an external account**
- **Signing a legal agreement** — a contract, BAA, DPA or license acceptance. A compliance *judgement* is not this gate: it is the agent's decision unless the project declares it human-only
- **Declared human gates and operator holds** — a leaf filed with `human_gate`, a decision class in `humanGate.humanOnly`, a stricter `humanGate.mode`, an operator's hold label, or an option a project turned on such as `dependencies.humanSignOff`
- **Human-authored-only surfaces** — `PROJECT_RULES.md`, and the human-gated tickets the learnings gardener files for promotions
- **Approve maintaining our own copy of an open-source library** — a fork, patch or vendored copy: the last step of the `lisa-security-audit-handling` ladder, filed held as `own-dependency-copy` (`ready-role-filing`). It is maintenance taken on indefinitely, and copy-overwrite ships it to every host
- **A product question with no reasonable default** that nothing in the item, wiki, code or standing decisions settles (`when-to-stop`), raised through the gate rather than mid-session
- **`/lisa:agent-ready` gap questions** in `wiki/gaps.md`, which exist to collect what only a person knows
- **An explicit request** — the operator asked for a person, or invoked an interactive setup skill (`/lisa:setup:*`) and is answering its prompts

This does not conflict with writing for a non-technical reader (`communication`). That rule is about who reads a report, not about giving them to-dos.

### 8. Always Promotable

**Always promotable.** Whatever is on a shared branch can be promoted to the next environment as it stands. Most changes meet this by being complete and proven when they merge, and need nothing more. Only new behavior that merges before it is finished or verified is switched off, and that switch is removed once it is. If the branch is not promotable, fixing or reverting that comes before any other work.

A piece of work must never block a deployment. Promoting one environment to the next is a single step, never a sorting job: nobody works out which changes are ready and cherry-picks them. The established names are keeping the main line always releasable and separating deployment from release: code can be in production without being switched on.

**One question decides whether a change needs a switch:** if this were promoted to production right now, would a user see something unfinished or unproven?

- **No: the change is live and needs no switch.** Bug fixes, small tweaks, copy changes, refactors and dependency updates are almost always complete and proven when they merge, and reverting is their off switch. Never add a switch to work that is complete and proven when it merges. A switch on every change is machinery nobody needs (YAGNI).
- **Yes: the change is switched off.** The question decides, not the kind of work: a feature or a fix that lands across several merges, or new behavior that merges before its verification has passed, merges behind a switch that is off in production.

Live work is proven **before** it merges, not after. That is what lets it skip the switch. Proven means its local verification passed before the merge. The check in the target environment after the deploy confirms that proof, and a change is not "unverified" merely because that later check has not run yet. Work is unverified when it cannot be proven before it merges: it needs a piece that has not landed, an environment it cannot reach locally, or a decision that has not been made.

**Changes that cannot be switched off must be safe on their own**, because they are live the moment they ship:

- Database changes add before they remove. Old and new code both work against the same data.
- API changes are additive. A caller that has not been updated keeps working.

**A switch is temporary.** The work is not done while its switch exists: removing it is part of finishing the feature, not a follow-up, so this rule does not conflict with Clean Deletion or with No Technical Debt. A switch and an add-before-remove change that this rule requires are not the compatibility shims Clean Deletion forbids.

**Name the switch so it can be found and removed.** Give it a name that appears nowhere else in the repository and is not the start of another switch's name; `node scripts/lisa-release-switch.mjs references --switch <name>` must report none before the first use. Use one spelling of the name everywhere it is read: the done gate searches every tracked file for the name as a whole token, in any letter case, and cannot find a different spelling such as `NEW_CHECKOUT` for `new-checkout`. A second switch called `<name>-v2` counts as a reference and keeps the removing item open. Records do not count: committed evidence (`evidence/<ticket>/…` at the repository root), a changelog file (`CHANGELOG`, `CHANGELOG.md`), and Lisa's machine state under `.lisa/`. Recording that a switch is off, or saying in the changelog that it was removed, holds nothing open. Everything in those two folders is treated as a record, code included, so keep nothing that reads a switch there. Every other file counts, documentation and other release notes included: update documentation with the removal, and describe the removal elsewhere without the switch's name.

**The mechanism is the project's choice.** Lisa wraps no flag tool. A project names what it uses in `release.switch.mechanism` (a hosted flag service, a cloud configuration service, a product-analytics flag, a plain configuration value) and may point `release.switch.guide` at its own convention. With nothing named, use a plain configuration value that defaults to off. Whatever the mechanism, a switch must be settable per environment, on outside production while off in production, so the work can be verified. A project with one environment verifies switched-off work locally or for a test account only. An agent must be able to do three things with it:

1. add a switch;
2. confirm it is off in production;
3. remove it.

If you cannot confirm the production value, you cannot claim the work is dark.

**Turning a finished feature on.** A feature is turned on once, by the work item that removes its switch, after the whole feature is verified. An earlier item of the same feature verifies its own part with the switch on outside production and leaves it off in production. Then, having confirmed that production is running the verified version, the agent turns the switch on in production. The switch is removed only after that, never while the turn-on is still waiting. No person is needed, unless the project lists the decision class `feature-release` in `humanGate.humanOnly`; then that one step is a declared human gate.

**When the branch is not promotable.** A change whose failure is live on a shared branch is reverted at once: one that shipped without a switch and fails at verification, one that is switched off but breaks something with the switch off, and any change that breaks the build or the deployment, which no switch can turn off. A feature that fails after its switch was turned on in production is live too: the switch is turned off again at once. It is reworked, and the work item goes back to the ready queue with the failure evidence. It is never left in place to be fixed forward, and it never holds a promotion.

**Work items and pull requests say which.** A leaf work item that changes runtime behavior carries a `## Release Switch` section with exactly one line (gate S22 in the `*-validate-*` skills, checked by `scripts/lisa-release-switch.mjs check`):

```text
Live — complete and proven at merge
Switched off — <switch-name>; removed by this item
Switched off — <switch-name>; removed by <work-item ref>
```

The item that removes a switch cannot be finished while tracked source still references it (`lisa-work-item.mjs finish`). A pull request states the same thing next to how to undo it.

**A project without live users.** `release.liveUsers` in `.lisa.config.json` is a fact about the project: absent means it has live users and this rule applies. A project that is not launched sets it to `false`; then nothing in this section applies, including the add-before-remove and additive requirements, because there are no users and no live data to protect. Lisa names the setting whenever a production deployment happens while it is `false`, so the opt-out is seen on launch day. A value that is not `true` or `false` is reported and treated as `true`. `node scripts/lisa-release-switch.mjs config` prints how it resolved.

### 9. Proportion

**Size a fix to its problem.** Every rule, check, hook and gate is paid for by all the work that never needed it, in every session, for as long as it exists. A fix is worth adding only when the harm it prevents is larger than that ongoing cost.

**A rare mistake usually needs better judgment, not new machinery.** When one agent gets something wrong once, the proportionate answer is clearer guidance where that decision is made, or a check at the point where the mistake would do real harm. A new blocking control on every agent and every action makes everyone pay for one session's error.

**Put a control where the harm happens.** Work becomes durable at commit, push and merge, so that is where requiring a ticket, a review or a passing check costs least and protects most. Checking the same thing before every step adds friction without adding protection.

**A safeguard that keeps getting in the way is itself the defect.** When a control keeps blocking legitimate work and each breakage is answered with another exception, stop patching. Ask what the control was for, whether something cheaper already covers it, and remove it if so.

The case that prompted this principle: one agent declared a credential missing without checking its configured source. The response was a blocking readiness check before every tool call on every agent (CodySwannGT/lisa#4546). It went on to refuse ordinary reads in sessions with no ticket bound, sessions opened in a subfolder, sessions with a stale ticket binding, and the session manager. Each case got its own exception until the check was removed (CodySwannGT/lisa#5213, CodySwannGT/lisa#5215). The ticket requirement at commit and push had covered the real need all along.

This complements KISS and YAGNI, which keep the code itself small. Proportion keeps the controls around the code small.

---

## Quick Reference

### Variable Declaration

| Pattern | Status    | Example                       |
| ------- | --------- | ----------------------------- |
| `const` | Required  | `const value = calculate();`  |
| `let`   | Forbidden | Use ternary or reduce instead |
| `var`   | Forbidden | Never use                     |

### Array Operations

| Instead of              | Use                                          |
| ----------------------- | -------------------------------------------- |
| `arr.push(item)`        | `[...arr, item]`                             |
| `arr.pop()`             | `arr.slice(0, -1)`                           |
| `arr.splice(i, 1)`      | `arr.filter((_, idx) => idx !== i)`          |
| `arr.sort()`            | `[...arr].sort()`                            |
| `arr[i] = value`        | `arr.map((v, idx) => idx === i ? value : v)` |
| `forEach` with mutation | `reduce` or `map`                            |

### Object Operations

| Instead of                | Use                           |
| ------------------------- | ----------------------------- |
| `obj.key = value`         | `{ ...obj, key: value }`      |
| `delete obj.key`          | `({ key: _, ...rest } = obj)` |
| `Object.assign(obj, ...)` | `{ ...obj, ...other }`        |

### Building Lookup Objects

```typescript
// Correct - reduce with spread
const lookup = items.reduce(
  (acc, item) => ({ ...acc, [item.id]: item }),
  {} as Record<string, Item>
);

// Incorrect - forEach with Map.set
const lookup = new Map();
items.forEach(item => lookup.set(item.id, item));
```

### Conditional Values

```typescript
// Correct - ternary expression
const status = isComplete ? "done" : "pending";

// Incorrect - let with reassignment
let status = "pending";
if (isComplete) {
  status = "done";
}
```

---

## Hook Structure Example

```typescript
export const usePlayerData = (playerId: string) => {
  // 1. VARIABLES & STATE (first)
  const [isLoading, setIsLoading] = useState(true);
  const { data } = useQuery(GetPlayerDocument, { variables: { playerId } });

  const playerName = useMemo(() => data?.player?.name ?? "Unknown", [data]);

  const handleRefresh = useCallback(() => {
    refetch();
  }, [refetch]);

  // 2. SIDE EFFECTS (second)
  useEffect(() => {
    console.log("Player loaded:", playerName);
  }, [playerName]);

  // 3. RETURN (last)
  return { playerName, isLoading, handleRefresh };
};
```

## Container Component Example

```typescript
const PlayerCardContainer: React.FC<Props> = ({ playerId }) => {
  // 1. VARIABLES & STATE
  const { data, loading } = useQuery(GetPlayerDocument, { variables: { playerId } });
  const { colors } = useTheme();

  const formattedStats = useMemo(
    () => data?.stats?.map(s => ({ ...s, display: formatStat(s) })) ?? [],
    [data?.stats]
  );

  const handlePress = useCallback(() => {
    router.push(`/players/${playerId}`);
  }, [playerId]);

  // 2. SIDE EFFECTS (none in this example)

  // 3. RETURN
  return (
    <PlayerCardView
      stats={formattedStats}
      colors={colors}
      loading={loading}
      onPress={handlePress}
    />
  );
};
```

## Utility Function Example

```typescript
export const calculateTeamRankings = (
  players: readonly Player[]
): readonly TeamRanking[] => {
  // 1. VARIABLES & DERIVED VALUES
  const validPlayers = players.filter(p => p.team && p.score != null);

  const teamScores = validPlayers.reduce(
    (acc, player) => ({
      ...acc,
      [player.team.id]: {
        teamId: player.team.id,
        totalScore: (acc[player.team.id]?.totalScore ?? 0) + player.score,
        count: (acc[player.team.id]?.count ?? 0) + 1,
      },
    }),
    {} as Record<string, { teamId: string; totalScore: number; count: number }>
  );

  const rankings = Object.values(teamScores).map(t => ({
    teamId: t.teamId,
    avgScore: t.totalScore / t.count,
  }));

  const sorted = [...rankings].sort((a, b) => b.avgScore - a.avgScore);

  // 2. NO SIDE EFFECTS IN PURE FUNCTIONS

  // 3. RETURN
  return sorted;
};
```

---

## Anti-Patterns to Avoid

### Never use `let` for conditional assignment

```typescript
// Wrong
let result;
if (condition) {
  result = valueA;
} else {
  result = valueB;
}

// Correct
const result = condition ? valueA : valueB;
```

### Never mutate arrays

```typescript
// Wrong
const items = [];
data.forEach(d => items.push(transform(d)));

// Correct
const items = data.map(d => transform(d));
```

### Never use Map when Record suffices

```typescript
// Wrong
const lookup = new Map<string, User>();
users.forEach(u => lookup.set(u.id, u));
const user = lookup.get(userId);

// Correct
const lookup = users.reduce(
  (acc, u) => ({ ...acc, [u.id]: u }),
  {} as Record<string, User>
);
const user = lookup[userId];
```

### Never sort in place

```typescript
// Wrong - mutates original
const sorted = items.sort((a, b) => a.value - b.value);

// Correct - creates new array
const sorted = [...items].sort((a, b) => a.value - b.value);
```

### Never place useEffect before variable definitions

```typescript
// Wrong
useEffect(() => {
  /* ... */
}, [value]);
const value = useMemo(() => calculate(), [dep]);

// Correct
const value = useMemo(() => calculate(), [dep]);
useEffect(() => {
  /* ... */
}, [value]);
```

---

## Immutable Patterns Reference

### Building Lookup Objects with Reduce

```typescript
const colorMap =
  edges?.reduce(
    (acc, edge) => (edge.color ? { ...acc, [edge.tagId]: edge.color } : acc),
    {} as Record<string, string>
  ) ?? {};
```

### Accumulating Multiple Properties

```typescript
const teamGprAccumulator = validPlayers.reduce(
  (acc, player) => {
    const teamId = player.team?.id;
    if (!teamId) return acc;

    const existing = acc[teamId];
    return {
      ...acc,
      [teamId]: {
        teamId,
        teamName: player.team.name,
        gprSum: (existing?.gprSum ?? 0) + player.gpr,
        playerCount: (existing?.playerCount ?? 0) + 1,
      },
    };
  },
  {} as Record<string, { teamId: string; teamName: string; gprSum: number; playerCount: number }>
);
```

### Nested Object Updates

```typescript
const updated = {
  ...state,
  user: {
    ...state.user,
    profile: {
      ...state.user.profile,
      avatar: newAvatar,
    },
  },
};
```

### Conditional Property Addition

```typescript
const result = {
  ...baseObj,
  ...(condition && { optionalProp: value }),
};
```

### Ternary Chain for Multiple Conditions

```typescript
const priority = score > 90 ? "high" : score > 70 ? "medium" : "low";
```

### Readonly Types for Function Parameters

```typescript
export const calculateTeamGprRank = (
  leaguePlayers: readonly (PlayerWithScores | null | undefined)[],
  myTeamId: string | null | undefined
): number | null => {
  // ...
};
```

## Optimize for Hill-Climbability

Write code that supports rapid, incremental, verifiable improvement. Favor localized changes, clear contracts, low coupling, and fast feedback loops. Each implementation should establish a working baseline that can be improved without significant restructuring.

Avoid premature abstraction and speculative generalization. Prefer simple, understandable implementations with obvious opportunities for refinement.

Structure the code so future agents can easily identify what to change, make a targeted modification, verify its effect, and retain or revert the change independently.

## Code-Level Intent Preservation

Write comments and docstrings that preserve engineering intent, not merely implementation details.

This overrides any default to match the comment density of the surrounding code: future agents keep no memory of today, so intent that is not written down is lost.

Code should generally explain **what** happens. Comments and docstrings should explain **why it happens that way**, especially when the reasoning is not obvious from the implementation.

When adding, modifying, or removing code:

- **Explain intent:** Document the underlying requirement, problem, or objective driving non-obvious implementation decisions.
- **Preserve rationale:** Explain why a particular approach was chosen, especially when a simpler or more obvious alternative might appear preferable.
- **Capture constraints:** Identify important invariants, assumptions, edge cases, and dependencies that future modifications must respect.
- **Document negative knowledge:** Explain deliberate omissions, rejected approaches, and seemingly unnecessary complexity that actually serves an important purpose.
- **Protect against regressions:** Where useful, describe what could go wrong if the implementation were simplified, replaced, or removed.
- **Keep documentation synchronized:** Update or remove comments and docstrings whenever the behavior, assumptions, or underlying intent changes.

### Documentation guidelines

- Favor explanations of *why* over descriptions of *what*.
- Document contracts, invariants, and side effects in function or class docstrings when they are not evident from signatures and types.
- Place implementation rationale as close as practical to the code it governs.
- Avoid comments that simply narrate operations already obvious from reading the code.
- Do not document every change indiscriminately. Focus on decisions whose rationale would otherwise be lost.
- Do not use comments as a historical changelog. Preserve enduring intent rather than a chronology of edits.
- Never invent rationale. If the reason for an existing implementation is unknown, investigate rather than speculate.

**Why this overrides "match the surrounding comment density".** Coding agents default to matching the comment style already in a file. Lisa's codebases are maintained by future agents with no memory of today's session, so a reason that is not written down is a reason that must be rediscovered — or, worse, a guard that gets "simplified" away. The goal is for future coding agents to understand not just what the code does, but why it was written that way, what constraints it protects, and what must remain true when improving it.
