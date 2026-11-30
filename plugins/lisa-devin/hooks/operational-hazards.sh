#!/usr/bin/env bash
# Hook wrapper for the short-lived operational-hazard ledger
# (CodySwannGT/lisa#3681).
#
# One event pair, one mode:
#   --session-start   SessionStart / SubagentStart — deliver every hazard that
#                     applies right now. This is the half a fan-out cannot
#                     reach: a session that starts after the warning still
#                     gets it.
#
# It does not run after tool calls (CodySwannGT/lisa#5226). A session already
# running reads the ledger with `operational-hazards.mjs --list`.
#
# Advisory by construction — ALWAYS exit 0. A session that cannot read the
# ledger must keep working; a broken hook that wedges a session start would be
# a far worse defect than the one this closes. Every infrastructure gap (no
# node, unreadable stdin) is also exit 0, and `bun run check:operational-hazards`
# is what guarantees the ledger itself still parses.
set -uo pipefail

# The hook payload is not used, but it is drained so the harness never blocks
# writing it.
cat >/dev/null 2>&1 || true

command -v node >/dev/null 2>&1 || exit 0

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

node "$script_dir/operational-hazards.mjs" "$@" </dev/null || true
exit 0
