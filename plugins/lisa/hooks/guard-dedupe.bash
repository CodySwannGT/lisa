# This file is managed by Lisa and IS replaced on each `lisa` run.
# Do not edit directly — durable changes belong upstream in Lisa.

# shellcheck shell=bash
# Tell the repository dispatcher which guards the plugin is running.
#
# Sourced — never executed — by every guard that Lisa registers on BOTH of its
# enforcement channels: the repository dispatcher
# (`scripts/lisa-enforcement-fallback.sh`, which sweeps the guard roster in one
# process) and the plugin manifest, which registers the same guards
# individually. Where both are live the harness would run each guard twice for
# one tool call, so the dispatcher skips a guard the plugin is running
# (CodySwannGT/lisa#5231).
#
# It may only do that on proof, and the proof cannot come from disk:
# `installed_plugins.json` answers "was this plugin ever installed", which is
# project-blind, enablement-blind and session-blind. A stand-down keyed on that
# record once switched enforcement off in sessions where the plugin's hooks
# were not loaded. What IS observable is EXECUTION, and this file records it: a
# guard that anything but the dispatcher started writes a heartbeat into the
# session's private state directory, and the dispatcher skips that one guard
# only while the tally its heartbeat recorded is no more than two behind the
# dispatcher's own. That admits a guard that last ran up to two calls ago.
#
# The state directory is checked before anything is written to it: this user
# owns it and its session child, nobody else can write to either, and no
# ancestor lets another account swap them out. A directory that fails any of
# that is not used, so the guard writes no heartbeat and the dispatcher runs
# the guard itself.
#
# Cost on a plugin guard's path: shell builtins, one `pwd -P` and one `stat`.
# A guard the dispatcher started pays for none of it.
#
# The file name and the `lisa-guard-memo-` directory name are historical. This
# file used to carry a memo that let a second, byte-identical copy of a guard
# replay the first copy's verdict (CodySwannGT/lisa#3814). The two copies are
# almost never the same version, so it almost never hit, and computing its key
# cost each guard more than 100 ms per tool call. It was removed in
# CodySwannGT/lisa#5238. The names stay because the dispatcher of every
# released version looks for them.

# Session state directory, set by lisa_guard_state_session on success.
lisa_guard_state_dir=""

# Owner and permission bits of each directory named, one line per directory,
# from a single `stat`. Sets lisa_guard_state_facts.
#
# BSD and GNU `stat` reject each other's format flag, so the platform picks
# which spelling is tried first. Each is captured separately because a spelling
# that fails can still print: GNU reads `-f` as `--file-system` and writes a
# filesystem block for the operands that do exist on its way out.
lisa_guard_state_stat() {
  lisa_guard_state_facts=""
  case "${OSTYPE-}" in
    darwin* | *bsd*)
      lisa_guard_state_facts="$(stat -f '%u %p' "$@" 2>/dev/null)" ||
        lisa_guard_state_facts="$(stat -c '%u %a' "$@" 2>/dev/null)" ||
        return 1
      ;;
    *)
      lisa_guard_state_facts="$(stat -c '%u %a' "$@" 2>/dev/null)" ||
        lisa_guard_state_facts="$(stat -f '%u %p' "$@" 2>/dev/null)" ||
        return 1
      ;;
  esac
}

# Check the facts lisa_guard_state_stat gathered against what each directory
# is allowed to be.
#
# The first `$1` lines are the state directories themselves: owned by this
# user and writable by nobody else. Ownership alone is not enough, because
# another local account could plant a session or a heartbeat in an owned but
# group- or world-writable directory. The remaining lines are their ancestors:
# owned by this user or root, and writable by others only with the sticky bit,
# as a shared temp directory is.
#
# $1 - how many leading lines are state directories
# $2 - how many lines there must be in all
lisa_guard_state_facts_trusted() {
  local private="$1"
  local expected="$2"
  local seen=0
  local owner=""
  local mode=""
  while read -r owner mode; do
    case "$owner:$mode" in *[!0-9:]* | :* | *:) return 1 ;; esac
    case "$mode" in *[!0-7]*) return 1 ;; esac
    mode=$((8#$mode & 8#7777))
    if [ "$seen" -lt "$private" ]; then
      [ "$owner" = "$EUID" ] || return 1
      [ $((mode & 8#0022)) -eq 0 ] || return 1
    else
      [ "$owner" = 0 ] || [ "$owner" = "$EUID" ] || return 1
      if [ $((mode & 8#0022)) -ne 0 ] && [ $((mode & 8#1000)) -eq 0 ]; then
        return 1
      fi
    fi
    seen=$((seen + 1))
  done <<<"$lisa_guard_state_facts"
  [ "$seen" -eq "$expected" ]
}

# Remove session state older than a day.
#
# Files first, then the emptied session directories, both with `find -delete`.
# Never a recursive forced delete: this runs unattended inside a guard, and the
# blast radius of a mis-resolved base directory has to stay bounded to entries
# this scheme itself created.
#
# $1 - state base directory
lisa_guard_state_sweep() {
  find "$1" -mindepth 2 -maxdepth 2 -type f -mmin +1440 \
    -delete 2>/dev/null || true
  find "$1" -mindepth 1 -maxdepth 1 -type d -empty \
    -mmin +1440 -delete 2>/dev/null || true
}

# Find, create if missing, and check this session's state directory.
#
# The base is `lisa-guard-memo-<uid>` under the temp directory, which is where
# the dispatcher reads from. It is resolved physically and every ancestor is
# checked, because a plugin guard has no parent that did so for it. Returns
# non-zero, having written nothing more, when any directory cannot be trusted.
#
# $1 - session id, already known to be a plain path component
lisa_guard_state_session() {
  lisa_guard_state_dir=""
  local base="${TMPDIR:-/tmp}"
  base="${base%/}/lisa-guard-memo-$EUID"
  if [ ! -e "$base" ] && [ ! -L "$base" ]; then
    (umask 077 && mkdir -p "$base") 2>/dev/null || true
  fi
  [ -d "$base" ] || return 1
  [ ! -L "$base" ] || return 1

  local physical=""
  physical="$(cd "$base" 2>/dev/null && pwd -P)" || return 1
  case "$physical" in /*) ;; *) return 1 ;; esac

  # The base, then each ancestor up to the root.
  local -a chain=("$physical")
  local current="$physical"
  while [ "$current" != / ]; do
    current="${current%/*}"
    [ -n "$current" ] || current=/
    chain+=("$current")
  done

  local session_dir="$physical/$1"
  if [ -d "$session_dir" ]; then
    # Every later call of the session: one `stat` covers all of it.
    [ ! -L "$session_dir" ] || return 1
    lisa_guard_state_stat "$session_dir" "${chain[@]}" || return 1
    lisa_guard_state_facts_trusted 2 "$((${#chain[@]} + 1))" || return 1
  else
    # First call of the session. Nothing is created inside the base until the
    # base has been checked, and the new directory is checked like any other.
    lisa_guard_state_stat "${chain[@]}" || return 1
    lisa_guard_state_facts_trusted 1 "${#chain[@]}" || return 1
    (umask 077 && mkdir "$session_dir") 2>/dev/null || return 1
    [ -d "$session_dir" ] || return 1
    [ ! -L "$session_dir" ] || return 1
    lisa_guard_state_stat "$session_dir" || return 1
    lisa_guard_state_facts_trusted 1 1 || return 1
    # Swept once, by the process that created the session directory, so a
    # long-lived machine does not accumulate state.
    lisa_guard_state_sweep "$physical"
  fi
  lisa_guard_state_dir="$session_dir"
}

# Record that this guard ran for this tool, unless the dispatcher started it.
#
# The heartbeat holds how many calls the dispatcher's tally held when this
# guard looked, and the directory this guard ran from, so the dispatcher can
# refuse evidence from its own trees. The dispatcher accepts a recorded tally
# from two behind its own through its own, so a heartbeat that stops being
# rewritten is refused by the third call after it. It speaks for THIS guard
# only.
#
# A guard the dispatcher started carries its marker and returns at once: it
# writes nothing, so the fallback cannot vouch for itself, and it pays for no
# directory check. The dispatcher makes the session directory itself.
#
# Always returns 0, so a caller running under `set -e` is unaffected by it.
#
# $1 - guard name, as the dispatcher's roster spells it
# $2 - the raw tool payload this guard was handed on stdin
lisa_guard_heartbeat() {
  local guard_name="${1:-}"
  local payload="${2:-}"
  [ -z "${LISA_GUARD_DISPATCHED:-}" ] || return 0
  [ -n "$guard_name" ] || return 0
  [ -n "$payload" ] || return 0

  # The session scopes the state. No session id means the payload came from a
  # surface this cannot reason about — an adapter's synthesised envelope, a
  # test harness — and there is nothing to record.
  local session_id=""
  local session_pattern="\"session_id\"[[:space:]]*:[[:space:]]*\"([^\"]+)\""
  if [[ "$payload" =~ $session_pattern ]]; then
    session_id="${BASH_REMATCH[1]}"
  fi
  [ -n "$session_id" ] || return 0
  # It is used as a path component, so anything that could escape the state
  # directory disqualifies it outright.
  case "$session_id" in *[!A-Za-z0-9._-]* | .*) return 0 ;; esac

  lisa_guard_state_session "$session_id" || return 0
  local session_dir="$lisa_guard_state_dir"

  local live_tool=""
  local live_tool_pattern="\"tool_name\"[[:space:]]*:[[:space:]]*\"([^\"]+)\""
  if [[ "$payload" =~ $live_tool_pattern ]]; then
    live_tool="${BASH_REMATCH[1]}"
  fi
  case "$live_tool" in *[!A-Za-z0-9_-]*) return 0 ;; esac
  case "$guard_name" in *[!A-Za-z0-9_-]*) return 0 ;; esac
  [ -n "$live_tool" ] || return 0

  # The directory this copy of the guard was served from. This file sits beside
  # the guard, so its own directory is the guard's.
  local self_dir="${BASH_SOURCE[0]%/*}"
  case "$self_dir" in /*) ;; *) return 0 ;; esac

  local live_heartbeat="$session_dir/plugin-live.$live_tool.$guard_name"
  [ ! -L "$live_heartbeat" ] || return 0
  # The tally is one mark per dispatcher call; its length is the count.
  local live_marks=""
  if [ -f "$session_dir/dispatcher-calls.$live_tool" ]; then
    IFS= read -r live_marks <"$session_dir/dispatcher-calls.$live_tool" \
      2>/dev/null || true
  fi
  case "$live_marks" in *[!x]*) live_marks="" ;; esac
  { printf '%s\t%s\n' "${#live_marks}" "$self_dir" >"$live_heartbeat"; } \
    2>/dev/null || true
  return 0
}

# Entry points of the removed memo, kept for one case only.
#
# `lisa refresh-hooks` replaces this file in a host's `scripts/lisa-hooks/`
# while leaving older guards beside it. Those guards call both names, and one
# of them from an EXIT trap: under `set -e` a trap that names a missing
# function turns an allowed call into exit 127. Guards of this version call
# neither.
lisa_guard_dedupe() {
  lisa_guard_heartbeat "${1:-}" "${2:-}"
}

lisa_guard_dedupe_record() {
  return 0
}
