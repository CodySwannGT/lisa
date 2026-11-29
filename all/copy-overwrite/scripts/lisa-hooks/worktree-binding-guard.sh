#!/usr/bin/env bash
# This file is managed by Lisa and IS replaced on each `lisa` run.
# Do not edit directly — durable changes belong upstream in Lisa.

# Worktree-binding guard: refuse a `git commit` or `git push` while the
# worktree the session was told it is in disagrees with the one it is
# measurably in (CodySwannGT/lisa#3864). Registered on PreToolUse for Bash, on
# PostToolUse for EnterWorktree (records what the switch claimed) and on
# SessionStart (records where the session began).
#
# The check sits at commit time (CodySwannGT/lisa#5228): work in the wrong
# worktree becomes hard to undo when it is committed or pushed, and starting
# Node before every other shell command and file write cost every call for
# nothing. See WHAT REACHES THE CLASSIFIER below. A command that does reach it
# and is provably read-only is allowed with a warning (CodySwannGT/lisa#4816);
# that warning's PreToolUse JSON goes to stdout, which this wrapper passes
# through.
#
# The reconciliation lives in worktree-binding-guard.mjs beside this file. It
# needs per-session state, path resolution and git plumbing, and a bash
# reimplementation of any of that would be a second copy of the thing the guard
# exists to keep honest.
#
# This wrapper does four things and nothing else: decide whether the call can
# matter, probe its interpreter, pass the hook envelope through untouched, and
# return the classifier's exit code so a refusal is a refusal.
#
# FAILING OPEN, LOUDLY
#
# Claude Code treats exit 2 as a refusal and every OTHER non-zero exit as a
# non-blocking hook error, so a missing interpreter under `set -e` would exit
# 127 and permit exactly what this exists to stop. Degrading to "allow" is
# correct — a hook that cannot read its input cannot tell a displacement from a
# directory listing — but it must SAY so, because a guard that is silently
# absent reads exactly like a guard that is passing. Same reasoning as
# block-host-name-leak.sh.
#
# AGENT PARITY, AND WHY IT STOPS WHERE IT DOES
#
# `EnterWorktree` is a Claude Code tool, and the process-global session binding
# it rewrites is a Claude Code structure. Codex, Antigravity and OpenCode manage
# their own worktrees and have neither, so there is nothing on those harnesses
# for the reconciler to reconcile — no `.agy.sh` adapter is shipped for this
# guard, and its absence is a statement rather than an omission. The Codex
# variant carries the PreToolUse half because the displacement check is
# harness-agnostic: it only asks whether the directory a session is measurably
# in has changed since it last acted.
set -uo pipefail

input="$(cat)"

# WHAT REACHES THE CLASSIFIER
#
# Only these start Node; everything else exits here, in shell:
#   - no readable tool name: SessionStart, and any envelope this cannot read;
#   - EnterWorktree;
#   - a Bash command whose text mentions `commit` or `push`, or carries the
#     acknowledgement line a refusal asks for.
#
# The test is a substring on purpose. It cannot be fooled by where the word
# sits — `git -C dir commit`, `cd x && git commit`, `(git push)`,
# `env A=1 git commit` all contain it — and a command that merely mentions the
# word costs one classifier run and nothing else. Unsure always means run. It
# does not see a commit made inside a script, by an alias, or behind quoting
# that splits the word; the classifier never saw the first two either.
#
# Only the text after the tool name is searched, so a checkout whose path
# contains "push" does not send every call to Node. An envelope that puts the
# command before the tool name is searched whole.
lisa_wtb_tool_pattern='"tool_name"[[:space:]]*:[[:space:]]*"([^"]*)"'
if [[ "$input" =~ $lisa_wtb_tool_pattern ]]; then
  lisa_wtb_tool="${BASH_REMATCH[1]}"
  if [ "$lisa_wtb_tool" = "Bash" ]; then
    lisa_wtb_text="${input#*"${BASH_REMATCH[0]}"}"
    case "$lisa_wtb_text" in *'"command"'*) ;; *) lisa_wtb_text="$input" ;; esac
    case "$lisa_wtb_text" in
      *commit* | *push* | *lisa-worktree-binding*) ;;
      *) exit 0 ;;
    esac
  elif [ "$lisa_wtb_tool" != "EnterWorktree" ]; then
    exit 0
  fi
fi

# Evaluate once per tool call when this guard is registered on both channels.
#
# Lisa reaches an agent through the repository dispatcher AND the plugin
# manifest, and where both are live the harness runs this guard twice for one
# tool call. `guard-dedupe.bash` short-circuits the second run ONLY when a
# byte-identical copy already ALLOWED this exact payload on this exact tool
# call; a differing vintage, a refusal, and a host with one channel all
# evaluate exactly as before. Nothing is de-registered by it
# (CodySwannGT/lisa#3814).
#
# Absent library means no dedupe, which is the pre-existing behaviour, so an
# older channel copy that predates it is unaffected.
lisa_guard_hook_dir="${BASH_SOURCE[0]%/*}"
lisa_guard_dedupe_lib="$lisa_guard_hook_dir/guard-dedupe.bash"
if [ -r "$lisa_guard_dedupe_lib" ]; then
  # shellcheck source=guard-dedupe.bash
  . "$lisa_guard_dedupe_lib"
  trap 'lisa_guard_dedupe_record $?' EXIT
  lisa_guard_dedupe worktree-binding-guard "$input" \
    "$lisa_guard_hook_dir/worktree-binding-guard.mjs"
fi

if ! command -v node >/dev/null 2>&1; then
  printf 'worktree-binding-guard: node not found; worktree-binding enforcement is NOT active\n' >&2
  exit 0
fi

hook_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
classifier="$hook_dir/worktree-binding-guard.mjs"
if [ ! -r "$classifier" ]; then
  printf 'worktree-binding-guard: classifier missing at %s; worktree-binding enforcement is NOT active\n' \
    "$classifier" >&2
  exit 0
fi

status=0
printf '%s' "$input" | node "$classifier" || status=$?
exit "$status"
