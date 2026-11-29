#!/usr/bin/env bash
# Hook wrapper for the withdrawn-rulings ledger (CodySwannGT/lisa#3752).
#
# One event pair, one mode:
#   --session-start   SessionStart / SubagentStart — replay the recent
#                     withdrawals to a session or subagent as it starts.
#
# It does not run after tool calls (CodySwannGT/lisa#5226). A session already
# running reads the ledger with `withdrawn-rulings.mjs --list`.
#
# Advisory by construction — ALWAYS exit 0. A session that cannot read the
# ledger must keep working; a broken hook that wedges a session start would be a
# far worse defect than the one this closes. Every infrastructure gap (no node,
# unreadable stdin) is also exit 0, and `bun run check:withdrawn-rulings` is
# what guarantees the ledger itself still parses.
set -uo pipefail

# The hook payload is not used, but it is drained so the harness never blocks
# writing it.
cat >/dev/null 2>&1 || true

command -v node >/dev/null 2>&1 || exit 0

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

node "$script_dir/withdrawn-rulings.mjs" "$@" </dev/null || true
exit 0
