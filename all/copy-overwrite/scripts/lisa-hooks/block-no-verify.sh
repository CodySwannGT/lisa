#!/usr/bin/env bash
# This file is managed by Lisa and IS replaced on each `lisa` run.
# Do not edit directly — durable changes belong upstream in Lisa.

# PreToolUse hook for Bash: blocks commands that bypass git's verification hooks.
# Bypassing pre-commit/pre-push hooks (which exist for a reason) is blocked in
# all of its forms; the fix is to address the underlying issue, not silence the
# check. See feedback_never_no_verify in user memory.
#
# Blocked bypass vectors:
#   1. --no-verify, and any prefix abbreviation git would accept for it;
#   2. HUSKY=0 / HUSKY_SKIP_HOOKS=... — disables husky-managed git hooks;
#   3. core.hooksPath pointed anywhere but an allowlisted in-repo hooks dir;
#   4. --config-env=core.hooksPath=VAR, in both the one- and two-token spellings;
#   5. GIT_CONFIG_KEY_<n>=core.hooksPath env-var-style command-scope config;
#   6. GIT_CONFIG_PARAMETERS carrying core.hooksPath command-scope config;
#   7. the short `-n`, as a real argv token of a `git commit` — bare, or bundled
#      into a short-option cluster such as `-nm "msg"`;
#   8. a nested shell carrying any of the above as its `-c` command string,
#      including behind long shell options such as `bash --norc -c`;
#   9. any of the above inside the string `env --split-string` reparses, in
#      EVERY abbreviation GNU accepts (`--s` upward, with or without an
#      attached `=value`);
#  10. those forms behind a wrapper that does not change what runs —
#      `command`, `exec`, `builtin`, `nohup`, `setsid`, and nested `env`, and
#      wrappers with an operand of their own (`nice -n 5`, `timeout 5`, `sudo`);
#  11. any of the above inside a script the command EXECUTES — `bash nv.sh`,
#      `source`, `.`, `bash < nv.sh`, and an interpreter a `find -exec` or
#      `xargs` puts at a command position.
#
# ## It refuses what it FINDS, never what it cannot read
#
# Every refusal names a bypass this guard saw and where it saw it: in the
# command, in a command string the command hands to a shell, or in a script it
# could open. It does NOT refuse because a script path is held in a variable,
# the file does not exist, the working directory is unknown, a nesting or
# file-count cap was reached, an `env` option is unfamiliar, or its own
# analysis failed. Those all used to be refusals, and they were the defect:
# ordinary commands with no git and no bypass token were turned away with a
# message that read as if one had been found. The pre-commit and pre-push
# hooks and CI are separate checks, each of which runs only when a commit, a
# push or a pull request reaches it. None of them is promised to catch a bypass
# this guard could not read.
#
# NOT vector 11: `bash -n nv.sh`. `-n` is noexec — the shell reads and parses
# the file, then exits without running a line — so a syntax check is the one
# shape that puts a path at a command position while executing nothing. It used
# to be refused, which made `bash -n` unusable on this file, on every husky
# hook, and on most of this repository (#3781). The distinction is noexec, not
# the program: `bash nv.sh` still executes and is still refused.
#
# The line below is what lets `lisa apply` tell a downstream copy of this guard
# that is BEHIND from one that is AHEAD. Byte comparison cannot: both look like
# "differs from mine", and guessing "behind" is how a fork's stronger guard gets
# silently replaced by a weaker upstream one. Refresh compares the two declared
# sets, and refuses to overwrite a copy declaring anything this one does not.
#
# Add a name here in the same commit that closes a vector. A hardening that
# forgets to is invisible to refresh, and shows up as an unexplained diff at
# review time instead of a named capability.
# lisa-guard-capabilities: no-verify-abbrev, husky-env, hookspath-allowlist, config-env, env-split-string, git-config-key, git-config-parameters, git-config-parameters-append, git-config-parameters-expansion, heredoc-shell-word, herestring-aware, no-verify-short, nested-shell-no-verify, nested-shell-long-options, env-split-string-abbrev, command-wrapper-normalization, executed-script-reach, source-builtin-reach, stdin-redirect-reach, static-script-directory-reach, wrapper-positional-operand, dispatcher-exec-position, tilde-script-reach, shell-option-stdin-reach, eval-payload
#
# Shell-token matching avoids false positives from issue bodies, heredocs, and
# commit-message prose while still catching quoted real argv values such as
# `git -c "core.hooksPath=/dev/null"`.
#
# ## The long flag is scoped to a git argv, and that is a WEAKENING
#
# `--no-verify` used to match as a bare token anywhere on the line. Measured
# against that matcher: `echo --no-verify` BLOCK, `grep -rl -- "--no-verify"
# scripts/` BLOCK. Both are correct to ALLOW — neither runs git — and both are
# now allowed. They are listed here rather than left to be rediscovered, because
# giving up a refusal is exactly the change that deserves to be written down.
#
# It was given up because it had to be. Vector 11 above reads FILE CONTENTS, and
# this file, every husky hook, and much of this repository carry the literal
# token in prose and in refusal text. An unscoped matcher plus reach refuses
# `bash` on this guard's own source and on the repository's own operations, on
# the first command. Narrowing was the prerequisite, not a cleanup.
#
# Scoped to a git INVOCATION, not to `git commit`: `git push --no-verify` skips
# pre-push and `git am` / `git merge` skip their own hooks. Only the short `-n`
# needs the commit scope. See `git_argv_disables_verification`.
#
# `HUSKY=0` and `core.hooksPath=` stay unscoped, deliberately — they are
# assignments that configure whatever git runs next, so they legitimately sit
# before the invocation or on an earlier line. See `token_bypass`.
#
# The short `-n` form used to be excluded here, and the stated reason was that
# "grep cannot distinguish a real -n option from -n in commit-message prose or
# an unrelated piped command". That was true of the matcher it was written for.
# It is not true of this one: the command is TOKENIZED, not grepped, so `-m "fix
# the -n flag"` is one token holding the message and `grep -n` is a separate
# command — the two cases the comment called inseparable are separated by the
# same machinery `--config-env` and `GIT_CONFIG_KEY_<n>` already depend on.
#
# A rationale that outlives the implementation it describes is worse than none:
# it reads as a considered decision and stops the next reader from re-examining
# it. Measured against real git, `git commit -n`, `-nm msg`, and `-anm msg` all
# skip pre-commit exactly as completely as `--no-verify`, and `-nm` is the more
# likely spelling in practice because it reads as an ordinary message flag.
#
# What the old comment got right is the part about `-n` being common, and that
# concern is answered by SCOPE rather than by giving up: `-n` is `--dry-run` for
# `push`, `--no-stat` for `merge`, and a line count for head/tail/sort/grep, so
# the match is confined to the argv of a `git commit` invocation and nothing
# else. See `git_skips_verification` below.
set -euo pipefail

input="$(cat)"

# Tell the repository dispatcher that the plugin is running this guard.
#
# Lisa reaches an agent through the repository dispatcher AND the plugin
# manifest. A copy of this guard that the dispatcher did not start leaves a
# heartbeat in the session's private state directory, and the dispatcher skips
# this guard only while that heartbeat is fresh (CodySwannGT/lisa#5231).
# Nothing is de-registered by it.
#
# Absent library, or an older one that does not define the function, means no
# heartbeat, so the dispatcher runs this guard itself.
lisa_guard_hook_dir="${BASH_SOURCE[0]%/*}"
lisa_guard_dedupe_lib="$lisa_guard_hook_dir/guard-dedupe.bash"
if [ -r "$lisa_guard_dedupe_lib" ]; then
  # shellcheck source=guard-dedupe.bash
  . "$lisa_guard_dedupe_lib"
  if declare -F lisa_guard_heartbeat >/dev/null; then
    lisa_guard_heartbeat block-no-verify "$input"
  fi
fi

# Both interpreters must be probed BEFORE they are used, and a missing one must
# be announced rather than swallowed.
#
# `jq` used to be called unguarded here while `python3` two lines below was
# guarded. Under `set -e` an absent jq aborted the script with 127, and Claude
# Code treats any non-2 exit as a NON-BLOCKING hook error — so the hook that
# enforces "never --no-verify" silently permitted the very thing it exists to
# stop. It was not hypothetical: agent containers routinely ship no jq (that is
# why jq is now a pinned toolchain entry). The Codex variant of this script has
# always had the guard, so this was a parity gap rather than a design choice.
#
# Degrading to "allow" is still the right behaviour — a hook that cannot parse
# its input cannot tell a bypass from an ordinary command, and failing closed
# would block every Bash call on a machine missing an interpreter. What is NOT
# right is doing it quietly, so the operator gets one line on stderr saying the
# protection is off. A guard that is silently absent reads exactly like a guard
# that is passing.
for required in jq python3; do
  if ! command -v "$required" >/dev/null 2>&1; then
    printf 'block-no-verify: %s not found; --no-verify protection is NOT active\n' \
      "$required" >&2
    exit 0
  fi
done

tool_name="$(printf '%s' "$input" | jq -r '.tool_name // empty' 2>/dev/null || true)"
if [ "$tool_name" != "Bash" ]; then
  exit 0
fi

command_str="$(printf '%s' "$input" | jq -r '.tool_input.command // empty' 2>/dev/null || true)"
if [ -z "$command_str" ]; then
  exit 0
fi

analysis_status=0
BLOCK_NO_VERIFY_COMMAND="$command_str" python3 - <<'PY' || analysis_status=$?
import os
import io
import json
import re
import shlex
import sys

command = os.environ.get("BLOCK_NO_VERIFY_COMMAND", "")


def strip_heredocs(text: str) -> str:
    lines = text.splitlines()
    output = []
    pending = []
    marker_pattern = re.compile(
        r'''(?<!<)<<-?(?!<)\s*((?:'[^']*'|"(?:[^"\\]|\\.)*"|\\.|[^\s;&|<>()])+)'''
    )

    def marker_word(raw: str):
        try:
            words = shlex.split(raw, posix=True)
        except ValueError:
            return None
        # An explicitly quoted empty word is a valid heredoc delimiter. Bash
        # terminates that heredoc on the next empty line, so preserve "" as a
        # marker instead of treating it as a parse failure.
        return words[0] if len(words) == 1 else None

    index = 0
    while index < len(lines):
        line = lines[index]
        output.append(line)
        pending.extend(
            marker
            for match in marker_pattern.finditer(line)
            if (marker := marker_word(match.group(1))) is not None
        )
        index += 1
        while pending and index < len(lines):
            if lines[index].strip() == pending[0]:
                output.append(lines[index])
                pending.pop(0)
                index += 1
                break
            index += 1
    return "\n".join(output)


# The only relocations that keep a repo's own hooks in play. `.husky` is the
# husky convention this fleet runs; `.githooks` is the common hand-rolled one.
# Anything else — including "" and /dev/null, which are simply the two most
# obvious members of the blocked set rather than special cases — is refused.
PERMITTED_HOOKS_PATHS = {".husky", ".githooks"}


def is_permitted_hooks_path(value):
    """Whether a core.hooksPath value relocates hooks rather than disabling them.

    Args:
        value: The raw core.hooksPath value as it appeared on the command line.

    Returns:
        True if the path is an established in-repo hooks directory.
    """
    cleaned = value.strip().strip("'\"")
    if cleaned.startswith("./"):
        cleaned = cleaned[2:]
    return cleaned.rstrip("/") in PERMITTED_HOOKS_PATHS


# Git resolves any UNAMBIGUOUS abbreviation of a long option, so `--no-verify`
# is only the longest of the spellings that disable verification: `git commit
# --no-veri` skips hooks exactly as completely. An equality check therefore
# enforced the guard against the one spelling nobody in a hurry types.
#
# Matched as "a prefix of --no-verify" rather than by listing abbreviations,
# because the set of accepted abbreviations is a property of git's parser and
# changes with the surrounding options. `--no-verbose` is NOT caught, and must
# not be: it diverges from `--no-verify` at the character after `--no-ver`, so
# it fails the prefix test.
#
# The floor is `--no-v`. Shorter is refused anyway — bare `--no-` is not a flag
# — and blocking an abbreviation git would reject as ambiguous costs nothing,
# while missing one git accepts costs the whole guard.
NO_VERIFY = "--no-verify"
NO_VERIFY_MIN_PREFIX = len("--no-v")


def disables_verification(token):
    """Whether a token is `--no-verify` or an abbreviation git would accept.

    Args:
        token: A single shell token from the command line.

    Returns:
        True if git would read this token as --no-verify.
    """
    return (
        len(token) >= NO_VERIFY_MIN_PREFIX
        and len(token) <= len(NO_VERIFY)
        and NO_VERIFY.startswith(token)
    )


# `git commit -n` is the short spelling of --no-verify and skips pre-commit and
# commit-msg identically. Matching it needs one thing the `--no-verify` scan
# above does not: SCOPE. `-n` means --dry-run to `git push`, --no-stat to `git
# merge`, and a line count to head/tail/sort/grep, so a token-anywhere match
# would refuse ordinary commands all day. Only `git commit` reads it as a hook
# bypass, so only that invocation's argv is scanned.
#
# The tokenizer below is a SECOND pass, deliberately not shared with the one the
# checks above use. `shlex.split` leaves `|` and `;` glued to their neighbours,
# which those checks paper over by stripping the punctuation off each token —
# fine when the question is "does this token look like a bypass anywhere in the
# line", fatal when the question is "where does this command end", because
# `git commit -m x && grep -n foo` would then read as one long git invocation
# and refuse the grep. `punctuation_chars=True` emits the operators as their own
# tokens, so the invocation's boundary is a token the scan can stop at.
COMMAND_SEPARATORS = {
    ";", "|", "||", "&", "&&", "(", ")", "<", ">", ">>", "<<", "&|",
    # `|&` pipes stdout AND stderr into the next command, so it ends a command
    # exactly as `|` does. shlex emits it as one token, and before it was listed
    # here `echo hi |& git commit --no-verify` read as a single `echo` command
    # whose arguments happened to include git. The case terminators end a
    # command the same way.
    "|&", ";;", ";&", ";;&",
}
# shlex also GLUES adjacent punctuation into one token across distinct
# operators: `(echo hi)|&git ...` arrives as `)|&`, which no set membership
# test can recognise. An operator-only token is therefore re-split into the
# operators it is made of, longest first. Redirections are kept whole and are
# deliberately NOT separators, so `git commit 2>&1 -n` keeps its `-n` inside the
# commit's argv scope.
OPERATOR_ONLY = re.compile(r"^[();<>|&]+$")
SHELL_OPERATOR = re.compile("|".join(
    re.escape(operator) for operator in sorted(
        COMMAND_SEPARATORS | {">|", "&>", "&>>", ">&", "<&", "<>", "<<<"},
        key=lambda operator: (-len(operator), operator),
    )
))


def split_operators(token):
    """Split a glued operator-only token into the shell operators it holds.

    Args:
        token: One shlex token that was not read inside a quote or escape.

    Returns:
        The operators, longest first, or the token itself when it is not
        made only of shell punctuation.
    """
    if OPERATOR_ONLY.match(token):
        return SHELL_OPERATOR.findall(token)
    return [token]

SHELL_PROGRAMS = {"bash", "dash", "ksh", "sh", "zsh"}
MAX_SHELL_NESTING = 8

# GNU env's long options, listed in FULL so an abbreviation can be resolved
# against them. getopt_long accepts any prefix that names exactly one option,
# and no other env option begins with `s` — so `env --s`, `env --sp`, and
# `env --split` are `env --split-string` just as completely as the full
# spelling is. Matching only the full spelling is bypassed by deleting
# characters, which is why the set below exists instead of a literal list of
# the two spellings the guard used to know.
ENV_LONG_OPTIONS = {
    "--argv0", "--block-signals", "--chdir", "--debug", "--default-signal",
    "--help", "--ignore-environment", "--ignore-signal",
    "--list-signal-handling", "--null", "--split-string", "--unset",
    "--version",
}
# Of those, the ones whose value is a SEPARATE token, so the operand is never
# mistaken for the command (`env -u bash -c ...` consumes `bash` as the
# variable name). The signal options take an OPTIONAL value, which GNU reads
# only when it is attached with `=`, so they never consume a following token.
ENV_LONG_SEPARATE_VALUE = {"--argv0", "--chdir", "--split-string", "--unset"}

# env's single-letter options, by whether the rest of a cluster is more
# options or the option's value.
#
# BOTH PLATFORMS' SETS, not one. These began as GNU's, and an option that is
# in neither set falls through to `ambiguous`, which this guard treats as
# suspicious. That default is correct and stays — an unknown option genuinely
# could take a value and swallow the command name. What is wrong is a
# well-known option being unknown, and on a macOS fleet `env -P` is exactly
# that: BSD's "search altpath for the utility", refused on every ordinary
# command it prefixes.
#
# Measured, one option at a time, against the guard before this change. BSD's
# complete short set is `0 i v u C P S`, from the synopsis in env(1):
#
#     allowed   -0  -i  -v  -u NAME  -C DIR     already covered
#     BLOCKED   -P altpath                      the defect, and the ONLY one
#     BLOCKED   -S string                       then; now its payload is READ
#                                               and refused only when it shows
#                                               a bypass
#     BLOCKED   -Z  -Q                          then; an unknown option is no
#                                               longer a reason to refuse
#
# So the population is one letter, not a class. The two platforms' short
# options coincide everywhere else, which is why "detect the platform and
# choose a table" would be machinery for a single character — and would fail
# on a machine running GNU coreutils under a BSD userland, or the reverse.
# Recognising the union is both smaller and more robust.
#
# Adding a letter here is a WEAKENING, so it needs the same evidence as any
# other: ten bypass shapes routed through `-P` — long flag, attached value,
# short cluster, abbreviation, an assignment, `HUSKY=0`, a hooksPath disable,
# a nested `-c` shell, an executed script, and `-P` swallowing the command
# word — were all refused before this change and are all still refused after.
ENV_SHORT_NO_VALUE = frozenset("i0v")
ENV_SHORT_TAKES_VALUE = frozenset("uCaSP")

# Builtins and wrappers that run whatever FOLLOWS them without changing what
# it is: `command env -S ...` runs exactly the `env` that `env -S ...` runs,
# and `env -- env -S ...` runs exactly the inner `env`. Reading the wrapper as
# the command is how a payload hides from a guard that inspects only the first
# word of an invocation.
COMMAND_PREFIX_WRAPPERS = {"command", "exec", "builtin", "nohup", "setsid"}
# The only option of those that consumes a separate following token
# (`exec -a NAME env -S ...`).
COMMAND_PREFIX_SEPARATE_VALUE = {"-a"}

# Shell options whose following token is an operand, not another option. The
# generic recursive scanner must step over these before looking for `-c`.
SHELL_OPTIONS_SEPARATE_VALUE = {
    "-o", "+o", "-O", "+O", "--rcfile", "--init-file", "--emulate",
}
SHELL_OPTIONS_INLINE_VALUE = ("--rcfile=", "--init-file=", "--emulate=")

# Boolean long options of the recognized shells. Listed only for PRECISION:
# a long option is never the command-string flag either way, but naming the
# ordinary ones keeps `bash --norc script.sh` from being treated as a possible
# value-taking option whose operand must be scanned past. zsh and ksh accept a
# long option per shell setting, so this set is deliberately not exhaustive —
# the scanner stays correct on the ones it does not name.
SHELL_LONG_OPTIONS_NO_VALUE = {
    "--debugger", "--dump-po-strings", "--dump-strings", "--emacs",
    "--globalrcs", "--help", "--interactive", "--login", "--monitor",
    "--no-globalrcs", "--no-rcs", "--noediting", "--noprofile", "--norc",
    "--norcs", "--posix", "--pretty-print", "--privileged", "--protected",
    "--rcs", "--restricted", "--verbose", "--version", "--vi", "--wordexp",
    "--xtrace",
}

# git's own options that take a SEPARATE value token, which therefore must be
# skipped when looking for the subcommand: `git -c core.hooksPath=x commit` and
# `git -C /repo commit` both reach `commit`.
GIT_GLOBAL_SEPARATE_VALUE = {
    "-c", "-C", "--config-env", "--git-dir", "--work-tree",
    "--namespace", "--exec-path", "--super-prefix",
}

# `git commit` long options whose value can be a separate token. Listed so the
# VALUE is never mistaken for a flag — `git commit --author "A -n B" -m x`
# must stay allowed. Only genuinely value-taking options belong here: adding a
# boolean one by mistake would swallow the token after it, and `git commit
# --amend -n` would go unnoticed.
COMMIT_LONG_SEPARATE_VALUE = {
    "--message", "--file", "--author", "--date", "--template", "--cleanup",
    "--reuse-message", "--reedit-message", "--fixup", "--squash",
    "--pathspec-from-file", "--trailer",
}

# Short `git commit` options that REQUIRE a value: `-m`/`-F`/`-c`/`-C`/`-t`.
# In a cluster the value is whatever follows them in the same token, or the next
# token when nothing does — which is why `-mn` is the message "n" and not a
# bypass, and `-nm msg` IS one.
COMMIT_SHORT_REQUIRED_VALUE = set("mFcCt")

# Short options taking an OPTIONAL value, which git only ever reads attached:
# `-uno` is --untracked-files=no, `-Skeyid` is --gpg-sign=keyid. The cluster
# ends at them either way, so `-un` is untracked-files "n" rather than a bypass.
COMMIT_SHORT_OPTIONAL_VALUE = set("uS")


def line_boundaries_as_separators(text):
    """Turn newlines into command separators, keeping continuations intact.

    A newline ends a command exactly as `;` does, but shlex treats it as plain
    whitespace — so `git commit -m x` on one line and `grep -n foo` on the next
    read as ONE invocation and the grep gets refused. That is the same
    false-positive class the short-form match exists to avoid, arriving through
    the boundary rather than through the token.

    Backslash-newline is joined first, because there the newline is NOT a
    boundary: `git commit \\` + newline + `-nm x` is one command, and turning
    that newline into a separator would hide a real bypass.

    Args:
        text: The command line, heredoc payloads already stripped.

    Returns:
        The same command with line breaks spelled as separators.
    """
    joined = text.replace("\r\n", "\n").replace("\\\n", " ")
    return joined.replace("\n", " ; ")


def shell_tokens(text):
    """Tokenize a command with shell operators kept as their own tokens.

    Args:
        text: The command line, heredoc payloads already stripped.

    Returns:
        The token list, with `;`, `|`, `&&`, `(` and friends standing alone.
    """
    stream = OperatorStream(line_boundaries_as_separators(text))
    lexer = shlex.shlex(stream, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    # shlex treats `#` as a comment introducer by default and would silently
    # truncate the rest of the line; `shlex.split` disables it, and so must this.
    lexer.commenters = ""
    stream.lexer = lexer
    tokens = []
    while True:
        stream.literal_operator = False
        token = lexer.get_token()
        if token is None:
            return tokens
        # Quoted punctuation is an argument, never a boundary: it stays whole,
        # and a quoted separator is marked so no scan stops at it (a path or
        # branch can be named `|&`). Only real operator runs are split.
        if stream.literal_operator:
            tokens.append(
                chr(0) + token if token in COMMAND_SEPARATORS else token
            )
        else:
            tokens.extend(split_operators(token))


def cluster_skips_verification(cluster):
    """Read a short-option cluster the way git's own parser reads it.

    Args:
        cluster: A single token beginning with one `-`, e.g. `-nm` or `-mn`.

    Returns:
        A pair (bypasses, consumes_next_token). `bypasses` is True when a real
        `-n` option is present; `consumes_next_token` is True when the cluster
        ends in a value-taking option whose value is the following token.
    """
    body = cluster[1:]
    for offset, letter in enumerate(body):
        if letter == "n":
            return (True, False)
        if letter in COMMIT_SHORT_REQUIRED_VALUE:
            # Everything after this letter is the value. It is a separate token
            # only when nothing is attached.
            return (False, offset == len(body) - 1)
        if letter in COMMIT_SHORT_OPTIONAL_VALUE:
            return (False, False)
    return (False, False)


def commit_bypasses_verification(argv):
    """Whether a `git commit` invocation's argv carries a real short `-n`.

    Args:
        argv: Tokens following the `commit` subcommand, to the end of the line.

    Returns:
        True if git would read one of them as --no-verify.
    """
    index = 0
    while index < len(argv):
        token = argv[index]
        index += 1
        # `--` ends the options; everything after it is a pathspec, and a file
        # legitimately named `-n` is not a bypass.
        if token in COMMAND_SEPARATORS or token == "--":
            return False
        if token.startswith("--"):
            if token in COMMIT_LONG_SEPARATE_VALUE:
                index += 1
            elif disables_verification(token):
                return True
            continue
        # A bare `-` is git's stdin placeholder, not an option cluster.
        if not token.startswith("-") or token == "-":
            continue
        bypasses, consumes_next = cluster_skips_verification(token)
        if bypasses:
            return True
        if consumes_next:
            index += 1
    return False


def subcommand_after_git(tokens, start):
    """Find the subcommand a `git` token introduces, and its argv.

    Args:
        tokens: The full operator-aware token list.
        start: Index just past the `git` token.

    Returns:
        A pair (subcommand, argv), or None when the invocation names none.
    """
    index = start
    while index < len(tokens):
        token = tokens[index]
        if token in COMMAND_SEPARATORS:
            return None
        if not token.startswith("-"):
            return (token, tokens[index + 1:])
        index += 2 if token in GIT_GLOBAL_SEPARATE_VALUE else 1
    return None


def resolve_env_long_option(name):
    """Resolve one GNU env long option, abbreviations included.

    Args:
        name: A token beginning with `--`, with any `=value` already removed.

    Returns:
        The full option spelling; "" when the abbreviation names more than one
        option, which real env refuses; None when nothing matches at all.
    """
    if not name.startswith("--") or name == "--":
        return None
    if name in ENV_LONG_OPTIONS:
        return name
    matches = [option for option in ENV_LONG_OPTIONS if option.startswith(name)]
    if len(matches) == 1:
        return matches[0]
    return "" if matches else None


def env_option_kind(token):
    """Classify one token sitting in an `env` option position.

    Returns:
        "split-string" when env will reparse an argv value as shell words,
        "separate-value" when the NEXT token is this option's operand,
        "no-value" when the token stands alone, "ambiguous" when env accepts
        the token but this parser cannot say which option it is, or None when
        the token is not an option.
    """
    if not token.startswith("-") or token in {"-", "--"}:
        return None
    if token.startswith("--"):
        name = token.split("=", 1)[0]
        resolved = resolve_env_long_option(name)
        if not resolved:
            # Either unknown to this parser or an abbreviation naming several
            # options. Neither can be reasoned about, so say so; the caller
            # stops reading this invocation rather than guessing.
            return "ambiguous"
        if resolved == "--split-string":
            return "split-string"
        if "=" in token:
            return "no-value"
        return (
            "separate-value" if resolved in ENV_LONG_SEPARATE_VALUE else "no-value"
        )
    for position, letter in enumerate(token[1:], start=2):
        if letter == "S":
            return "split-string"
        if letter in ENV_SHORT_TAKES_VALUE:
            # The rest of this cluster is the option's value when there is
            # one; otherwise the value is the following token.
            return "no-value" if position <= len(token) - 1 else "separate-value"
        if letter not in ENV_SHORT_NO_VALUE:
            return "ambiguous"
    return "no-value"


def strip_command_prefix(prefix):
    """Drop the tokens that precede a command without changing what it is.

    Variable assignments, the `command`/`exec`/`builtin` builtins, and nested
    `env` wrappers all leave the following word in command position. Reading
    any of them as the command itself is what let `command env -S ...` and
    `env -- env -S ...` slip past the split-string check: the prefix failed
    the "assignments only" test, so the wrapped `env` was never classified.

    Args:
        prefix: The tokens between the last command separator and the
            candidate program.

    Returns:
        A pair (status, remainder). "ok" carries the tokens still standing
        between the separator and the candidate — empty means the candidate is
        in command position. "operand" means the candidate is a wrapper
        option's value rather than a command. "ambiguous" means a wrapper
        option could not be classified.
    """
    cursor = 0
    while cursor < len(prefix):
        token = prefix[cursor]
        if "=" in token and not token.startswith(("=", "-")):
            cursor += 1
            continue
        program = token.rsplit("/", 1)[-1]
        if program in COMMAND_PREFIX_WRAPPERS:
            cursor += 1
            while cursor < len(prefix) and prefix[cursor].startswith("-"):
                if prefix[cursor] == "--":
                    cursor += 1
                    break
                if prefix[cursor] in COMMAND_PREFIX_SEPARATE_VALUE:
                    if cursor + 1 >= len(prefix):
                        return ("operand", [])
                    cursor += 2
                    continue
                cursor += 1
            continue
        if program == "env":
            cursor += 1
            while cursor < len(prefix):
                option = prefix[cursor]
                if option == "--":
                    cursor += 1
                    break
                kind = env_option_kind(option)
                if kind is None:
                    break
                if kind == "ambiguous":
                    return ("ambiguous", [])
                if kind == "split-string":
                    # Everything after `-S` is env's own opaque payload, so the
                    # candidate is not a command at all.
                    return ("operand", [])
                if kind == "separate-value":
                    if cursor + 1 >= len(prefix):
                        return ("operand", [])
                    cursor += 2
                    continue
                cursor += 1
            continue
        break
    return ("ok", prefix[cursor:])


def shell_starts_command(tokens, index):
    """Whether a recognized shell token occupies command position."""
    start = index - 1
    while start >= 0 and tokens[start] not in COMMAND_SEPARATORS:
        start -= 1
    status, remainder = strip_command_prefix(tokens[start + 1:index])
    if status == "ambiguous":
        # A prefix option this parser cannot classify may still be launching
        # the shell, so its `-c` payload is still READ. Reading more is not
        # refusing: the payload is refused only if it shows a bypass.
        return True
    return status == "ok" and not remainder


def printed_argument(tokens, index):
    """Whether a token is data passed to an ordinary echo or printf command."""
    start = index - 1
    while start >= 0 and tokens[start] not in COMMAND_SEPARATORS:
        start -= 1
    program, _, opaque = command_word(tokens[start + 1:index])
    return not opaque and program in {"echo", "printf"}


def env_split_string_payload(tokens, index):
    """The text a command-position `env -S` will reparse as a command.

    `env -S` splits one argv value into words and runs the result, so the value
    is read rather than refused. The form itself is not a bypass, and an env
    option this parser cannot name is not one either: both are allowed unless
    what they run shows a bypass.

    env splits ONLY the `-S` operand, and only into words: it has no `;`, no
    `|` and no `&&`. Every argument after the operand is passed on unchanged.
    So the result is ONE argv, and it is rendered back as one quoted statement.
    Joining the raw text instead read `env -S 'printf %s' 'a ; git commit
    --no-verify'` as two statements and refused a `git` that never runs.

    Args:
        tokens: The full operator-aware token list.
        index: Index of the candidate env executable.

    Returns:
        The one statement env will run, or None when it cannot be read.
    """
    words = env_split_words(tokens, index)
    if words is None:
        return None
    argv = words[0] + words[1]
    argv = argv[:env_split_argument_start(argv)]
    return " ".join(shlex.quote(word) for word in argv) if argv else None


# Programs that run a command built from their own arguments, so a word after
# a `;` in their argv can still be a command (`find . -exec true ; -exec git
# ...`, `sh -c '"$@"' ';' git ...`).
RUNS_ITS_ARGUMENTS = SHELL_PROGRAMS | {"find", "xargs"}


def env_split_argument_start(argv):
    """Where the words `env -S` passes on as plain arguments begin.

    env has no `;`, `&&`, `||` or `|`. In the argv it runs, such a word is an
    argument of the one program, and so is everything after it: in `env -S true
    ';' git commit --no-verify` the last four words are arguments of `true` and
    no git runs. Reading them as a second command refused a command that
    commits nothing.

    The words stay in view when they can still matter: when the part before
    the separator names git (they are then git's own arguments, `--no-verify`
    included), runs a shell, `find` or `xargs`, cannot be resolved to a
    program at all, or holds a value the shell computes. `runner=bash; env -S
    "$runner -c" '"$@"' ';' git commit --no-verify` commits with the hooks
    off, and nothing here can tell what `$runner` will name.

    Args:
        argv: The words env will run, quoted separators unmarked.

    Returns:
        The index of the first word that is only an argument, or len(argv).
    """
    for position, word in enumerate(argv):
        if word not in COMMAND_SEPARATORS:
            continue
        head = argv[:position]
        if any(item == "git" or item.endswith("/git") for item in head):
            return len(argv)
        if any(COMPUTED_VALUE.search(item) for item in head):
            return len(argv)
        program, _, opaque = command_word(head)
        if opaque or program is None or program in RUNS_ITS_ARGUMENTS:
            return len(argv)
        return position
    return len(argv)


def env_split_argument(tokens, index):
    """Whether a token is a plain argument behind a command-position `env -S`.

    Args:
        tokens: The full operator-aware token list.
        index: Index of the token in question.

    Returns:
        True when env hands the token to its program as an argument that
        follows a separator-looking word (see `env_split_argument_start`).
    """
    if tokens[index] in COMMAND_SEPARATORS:
        return False
    start = index - 1
    while start >= 0 and tokens[start] not in COMMAND_SEPARATORS:
        start -= 1
    for position in range(start + 1, index):
        if tokens[position].rsplit("/", 1)[-1] != "env":
            continue
        words = env_split_words(tokens, position)
        if words is None:
            continue
        operand_words, rest, rest_index = words
        if index < rest_index:
            return False
        argument = len(operand_words) + index - rest_index
        return argument >= env_split_argument_start(operand_words + rest)
    return False


def env_split_words(tokens, index):
    """The words a command-position `env -S` will run, and where they sit.

    Args:
        tokens: The full operator-aware token list.
        index: Index of the candidate env executable.

    Returns:
        A triple (operand_words, rest, rest_index): the words split out of the
        `-S` operand, the tokens after it that env passes on unchanged, and the
        index of the first of those in `tokens`. None when it cannot be read.
    """
    start = index - 1
    while start >= 0 and tokens[start] not in COMMAND_SEPARATORS:
        start -= 1
    status, remainder = strip_command_prefix(tokens[start + 1:index])
    if status != "ok" or remainder:
        return None

    cursor = index + 1
    while cursor < len(tokens):
        token = tokens[cursor]
        if token in COMMAND_SEPARATORS or token == "--":
            return None
        kind = env_option_kind(token)
        if kind == "split-string":
            if token.startswith("--"):
                attached = token.split("=", 1)[1] if "=" in token else ""
            else:
                attached = token[token.index("S", 1) + 1:]
            rest = []
            for follow in tokens[cursor + 1:]:
                if follow in COMMAND_SEPARATORS:
                    break
                rest.append(follow.lstrip(chr(0)))
            rest_index = cursor + 1
            if attached:
                operand = attached
            else:
                operand = rest.pop(0) if rest else ""
                rest_index += 1
            try:
                return (shlex.split(operand, posix=True), rest, rest_index)
            except ValueError:
                return None
        if kind == "ambiguous":
            return None
        if kind is None:
            if "=" in token and not token.startswith(("=", "-")):
                cursor += 1
                continue
            return None
        cursor += 2 if kind == "separate-value" else 1
    return None


def nested_shell_payload(tokens, index):
    """Return a shell `-c` payload, or None when there is none to read."""
    cursor = index + 1
    opaque_option_seen = False
    while cursor < len(tokens):
        option = tokens[cursor]
        if option in COMMAND_SEPARATORS or option == "--":
            return None
        if not option.startswith(("-", "+")):
            # Ordinarily the script operand, which ends option parsing. After
            # a long option this parser cannot name it may instead be that
            # option's value (`zsh --emulate ksh -c ...`), so keep scanning
            # rather than concluding there is no command string.
            if not opaque_option_seen:
                return None
            cursor += 1
            continue
        if option in SHELL_OPTIONS_SEPARATE_VALUE:
            if cursor + 1 >= len(tokens) or tokens[cursor + 1] in COMMAND_SEPARATORS:
                return None
            cursor += 2
            continue
        if option.startswith(SHELL_OPTIONS_INLINE_VALUE):
            cursor += 1
            continue
        # A LONG option is never the command-string flag, and testing it for a
        # bare `c` was the bug: `--norc` and `--restricted` merely CONTAIN one,
        # so the real `-c` that followed was consumed as their payload and the
        # nested `git commit --no-verify` was never classified at all. The
        # command string lives only in a single-dash cluster (`-c`, `-lc`).
        if option.startswith("--"):
            if option not in SHELL_LONG_OPTIONS_NO_VALUE:
                opaque_option_seen = True
            cursor += 1
            continue
        if "c" in option[1:]:
            if cursor + 1 >= len(tokens) or tokens[cursor + 1] in COMMAND_SEPARATORS:
                return None
            return tokens[cursor + 1]
        cursor += 1
    return None


# ── Reach: the contents of a script this command EXECUTES ──────────────────
#
# The guard used to inspect argv and nothing else, so `bash nv.sh` showed it two
# tokens, `bash` and a path, while the script it was about to run carried
# `git commit --no-verify` and skipped pre-commit exactly as completely as the
# inline spelling. Measured before this change: inline BLOCK, the same line one
# file away ALLOW — on bash, sh, zsh, `source`, `.`, an absolute interpreter
# path, and behind every wrapper.
#
# THE RULE: a path is followed ONLY when the command EXECUTES it.
# `grep -n x nv.sh`, `git commit -F msg.txt` and `gh pr create --body-file
# body.md` name a file as DATA, and following those is a known-wrong fix — it
# refuses ordinary reads and attributes a file's capability to a command that
# merely mentions it. So COMMAND POSITION decides, never the presence of a path.
#
# Non-shell interpreters (`python3 x.py`, `node x.mjs`) are deliberately NOT
# followed. These matchers are git and shell syntax; running them over a Python
# or JS file buys mis-attribution, not coverage.
#
# REACH FINDS, IT DOES NOT GATE. A script that cannot be resolved or read — a
# path held in a variable, a file that does not exist yet, a working directory
# this guard cannot prove, a chain deeper than the caps below — is simply not
# followed, and the command is ALLOWED unless a bypass is visible somewhere the
# guard could read. Refusing those was the defect: `bash "$HOOK"` in a test
# script, with no git and no bypass token anywhere, was refused with a message
# that read as if a bypass had been found. This guard reports what it SAW. The
# pre-commit and pre-push hooks and CI are separate checks, each of which runs
# only when a commit, a push or a pull request reaches it; none of them is
# promised to catch what this guard could not read.
#
# Reach was not safe to add until the bare-token match was narrowed to a git
# argv — see `git_argv_disables_verification`. With the old unscoped matcher
# this guard would have refused `bash` on its own source, on every husky hook,
# and on much of this repository, all of which carry the literal token in prose.
FOLLOW_MAX_BYTES = 262144
FOLLOW_MAX_FILES = 8
FOLLOW_MAX_DEPTH = 3

# The `.` builtin and its `source` alias run the named file in the CURRENT
# shell, which is execution by any definition.
SOURCE_BUILTINS = {"source", "."}

# Wrappers that run what FOLLOWS them without changing what it is, mapped to
# (options whose value is a SEPARATE token, positional operands consumed).
#
# The second field is why this table exists rather than a bare set. `timeout 5
# bash x` puts a POSITIONAL between the wrapper and the interpreter, so a walk
# that steps over `-flags` only stops at `5` and never reaches `bash` — the
# shape that walked past three guards in this family before it was named.
FOLLOW_WRAPPERS = {
    "builtin": (frozenset(), 0),
    "command": (frozenset(), 0),
    "exec": (frozenset({"-a"}), 0),
    "nice": (frozenset({"-n", "--adjustment"}), 0),
    "nohup": (frozenset(), 0),
    "setsid": (frozenset(), 0),
    "stdbuf": (frozenset({"-i", "-o", "-e"}), 0),
    "sudo": (
        frozenset(
            {
                "-C", "--close-from", "-g", "--group", "-h", "--host",
                "-p", "--prompt", "-r", "--role", "-t", "--type",
                "-U", "--other-user", "-u", "--user",
            }
        ),
        0,
    ),
    "time": (frozenset(), 0),
    "timeout": (frozenset({"-k", "--kill-after", "-s", "--signal"}), 1),
}

# Dispatchers that BUILD a command out of their own arguments, putting an
# interpreter at a command position the text does not spell as one. Scoped to
# exactly one token — the word after `find -exec`/`-execdir`, and `xargs`'s
# first operand — because latching "an interpreter name anywhere" refuses
# `find . -name bash`, where `bash` is a filename PATTERN and nothing runs.
FIND_EXEC_FLAGS = {"-exec", "-execdir"}

# A value the SHELL computes. This guard sees the command before expansion, so
# it cannot prove which file such a token will name, and does not follow it.
COMPUTED_VALUE = re.compile(r"[$`]")


def strip_shell_comments(text):
    """Remove `#` comments from a file's contents, quote-aware.

    Applied to FILE CONTENTS and never to a typed command, because the two are
    genuinely different problems. On a typed command `#` handling is a
    bash-versus-shlex divergence a guard can be attacked through, which is why
    `shell_tokens` sets `commenters = ""`. Inside a file the question is not
    adversarial and the answer is unambiguous: a comment cannot execute.

    It is also what makes reach usable at all. This repository's guards, its
    husky hooks and its own refusal messages discuss `git commit -n` and
    `--no-verify` in prose, and a comment line reading "`git commit -n` skips
    pre-commit" tokenizes into exactly the argv of a real bypass. Following a
    file without dropping its comments refuses this guard's own source.

    Args:
        text: A file's contents.

    Returns:
        The same text with unquoted comments removed.
    """
    output = []
    for line in text.splitlines():
        quote = ""
        escaped = False
        cut = None
        for position, character in enumerate(line):
            if escaped:
                escaped = False
                continue
            if character == "\\" and quote != "'":
                escaped = True
                continue
            if quote:
                if character == quote:
                    quote = ""
                continue
            if character in "'\"":
                quote = character
                continue
            # A `#` only opens a comment at the start of a word, so `x#y` and
            # `${x#y}` keep their hashes.
            if character == "#" and (position == 0 or line[position - 1].isspace()):
                cut = position
                break
        output.append(line if cut is None else line[:cut])
    return "\n".join(output)


def statement_slices(tokens):
    """Split an operator-aware token list into statements.

    Args:
        tokens: The full operator-aware token list.

    Returns:
        Pairs of (separator that PRECEDED the statement, its tokens). The
        separator is carried because `<` is both a statement boundary and the
        link between `bash` and the script it reads — `bash < nv.sh` runs that
        file as surely as `bash nv.sh` does.
    """
    statements = []
    current = []
    separator = ""
    for token in tokens:
        if token in COMMAND_SEPARATORS:
            statements.append((separator, current))
            current = []
            separator = token
            continue
        current.append(token)
    statements.append((separator, current))
    return statements


def command_word(statement):
    """The program a statement runs, and the tokens after it.

    Steps over leading variable assignments and over wrappers that do not
    change what runs. Reading a wrapper as the command is how a payload hides
    from a guard that inspects only a statement's first word.

    Args:
        statement: One statement's tokens.

    Returns:
        A triple (program, args, opaque). `opaque` is True when a wrapper's
        option grammar could not be read, so no program can be named.
    """
    index = 0
    while index < len(statement):
        token = statement[index]
        if "=" in token and not token.startswith(("=", "-")):
            index += 1
            continue
        program = token.rsplit("/", 1)[-1]
        if program == "env":
            index += 1
            while index < len(statement):
                option = statement[index]
                if option == "--":
                    index += 1
                    break
                kind = env_option_kind(option)
                if kind is None:
                    if "=" in option and not option.startswith(("=", "-")):
                        index += 1
                        continue
                    break
                if kind in {"ambiguous", "split-string"}:
                    # `env -S` reparses an opaque payload as shell words, and an
                    # unnameable option makes the rest unreadable. Neither can be
                    # resolved to a program.
                    return (None, [], True)
                index += 2 if kind == "separate-value" else 1
            continue
        if program in FOLLOW_WRAPPERS:
            separate, positional = FOLLOW_WRAPPERS[program]
            index += 1
            while index < len(statement) and statement[index].startswith("-"):
                option = statement[index]
                if option == "--":
                    index += 1
                    break
                index += 2 if option in separate else 1
            index += positional
            continue
        return (program, statement[index + 1 :], False)
    return (None, [], False)


def shell_script_operand(args):
    """The file a shell invocation runs, when it runs one.

    Args:
        args: The tokens following the shell's own name.

    Returns:
        The operand token, or None when the invocation runs no script file —
        an interactive shell, or a `-c` command string, which
        `nested_shell_payload` already owns.
    """
    index = 0
    opaque_option_seen = False
    while index < len(args):
        token = args[index]
        if token == "--":
            index += 1
            break
        if not token.startswith(("-", "+")):
            if not opaque_option_seen:
                break
            index += 1
            opaque_option_seen = False
            continue
        if token in SHELL_OPTIONS_SEPARATE_VALUE:
            index += 2
            continue
        if token.startswith(SHELL_OPTIONS_INLINE_VALUE):
            index += 1
            continue
        if token.startswith("--"):
            if token not in SHELL_LONG_OPTIONS_NO_VALUE:
                opaque_option_seen = True
            index += 1
            continue
        if "c" in token[1:]:
            return None
        index += 1
    return args[index] if index < len(args) else None


def dispatched_commands(program, args):
    """Commands a dispatcher builds out of its own arguments.

    `find … -exec bash {} \\;` and `find … | xargs bash` put an interpreter at
    a command position the text does not spell as one. The exception is scoped
    to a `find`/`xargs` statement and to exactly ONE token, because latching an
    interpreter NAME anywhere refuses `find . -name bash` and
    `xargs grep bash`, where the word is a pattern and nothing is executed.

    Args:
        program: The dispatcher's name.
        args: Its arguments.

    Returns:
        Pairs of (program, args) the dispatcher will run.
    """
    built = []
    if program == "find":
        for index, token in enumerate(args):
            if token in FIND_EXEC_FLAGS and index + 1 < len(args):
                built.append((args[index + 1].rsplit("/", 1)[-1], args[index + 2 :]))
        return built
    if program != "xargs":
        return built
    index = 0
    while index < len(args):
        token = args[index]
        if token == "--":
            index += 1
            break
        if not token.startswith("-"):
            break
        # `-I`, `-n`, `-P`, `-s`, `-a`, `-d`, `-E`, `-L` take a value; the rest
        # do not. Over-consuming here only loses the dispatcher, which degrades
        # to the fail-open this file's header already accepts.
        index += 2 if token in {"-I", "-n", "-P", "-s", "-a", "-d", "-E", "-L"} else 1
    if index < len(args):
        built.append((args[index].rsplit("/", 1)[-1], args[index + 1 :]))
    return built


def resolve_script(token):
    """Resolve a token naming a script to a readable file.

    Args:
        token: The operand an interpreter will run.

    Returns:
        The path, or None when there is no file this guard can read: a path
        the shell computes, stdin, or a file that does not exist. An unreadable
        script is not followed and is not a reason to refuse.
    """
    if COMPUTED_VALUE.search(token):
        return None
    # A quoted separator carries a NUL marker from shell_tokens; the path the
    # shell passes is the argument without it.
    if token.startswith(chr(0)):
        token = token[1:]
    text = os.path.expanduser(token.strip().strip("'\""))
    # `bash -` and a bare `-` read the script from stdin; there is no file.
    if not text or text == "-":
        return None
    candidates = [text]
    if not os.path.isabs(text):
        project = os.environ.get("CLAUDE_PROJECT_DIR", "")
        candidates.append(os.path.join(os.getcwd(), text))
        if project:
            candidates.append(os.path.join(project, text))
    for candidate in candidates:
        try:
            if os.path.isfile(candidate):
                return candidate
        except OSError:
            continue
    return None


SHELL_COMMAND_STRING = object()
SHELL_STDIN = object()
# `-n` / `--noexec`: the shell READS and parses its operand, then exits without
# executing a line of it. Distinct from the two above because nothing runs at
# all — there is no payload to scan and no stdin script to wait for.
SHELL_NOEXEC = object()


def shell_execution_operand(args):
    """The file a shell runs, or a sentinel for `-c` and stdin modes.

    `shell_script_operand` intentionally collapses both cases to None for the
    nested-command scanner. Reach cannot: `bash -c '...'` has already exposed
    its text, while `bash -x`, `bash -e`, and `bash --` still await a script on
    stdin and must remain linked to a following `< file` separator.
    """
    index = 0
    opaque_option_seen = False
    while index < len(args):
        token = args[index]
        if token == "--":
            index += 1
            break
        if not token.startswith(("-", "+")):
            if not opaque_option_seen:
                break
            index += 1
            opaque_option_seen = False
            continue
        if token in SHELL_OPTIONS_SEPARATE_VALUE:
            index += 2
            continue
        if token.startswith(SHELL_OPTIONS_INLINE_VALUE):
            index += 1
            continue
        if token.startswith("--"):
            if token == "--noexec":
                return SHELL_NOEXEC
            if token not in SHELL_LONG_OPTIONS_NO_VALUE:
                opaque_option_seen = True
            index += 1
            continue
        if "c" in token[1:]:
            return SHELL_COMMAND_STRING
        # `-n` is noexec. `bash -n <file>` is the one shape that puts a path at
        # a command position while provably executing nothing, so it is the
        # exact seam between reading and running — and reach got it wrong in
        # BOTH directions (CodySwannGT/lisa#3781). Here it meant a syntax check
        # of any file merely DISCUSSING the bypass was refused, which is most of
        # this repository's own guards and every husky hook.
        #
        # `bash <file>` still executes and is still refused. Noexec is the
        # distinction, not the program: this is not a read-only exemption.
        if "n" in token[1:]:
            return SHELL_NOEXEC
        index += 1
    return args[index] if index < len(args) else SHELL_STDIN


def executed_scripts(tokens):
    """The files a command line will RUN that this guard can read.

    Args:
        tokens: The full operator-aware token list.

    Returns:
        Pairs of (path, mode). An execution that cannot be resolved to a
        readable file is left out rather than reported.
    """
    paths = []
    previous_shell_awaiting_stdin = False
    for separator, statement in statement_slices(tokens):
        if separator == "<" and previous_shell_awaiting_stdin and statement:
            # `bash < nv.sh`: the redirect target is the script.
            path = resolve_script(statement[0])
            if path:
                paths.append((path, "stdin"))
        previous_shell_awaiting_stdin = False
        if not statement:
            continue
        program, args, _ = command_word(statement)
        if program is None:
            continue
        for name, arguments in [(program, args)] + dispatched_commands(program, args):
            if name in SOURCE_BUILTINS:
                operand = arguments[0] if arguments else None
            elif name in SHELL_PROGRAMS:
                operand = shell_execution_operand(arguments)
                if operand is SHELL_STDIN:
                    previous_shell_awaiting_stdin = True
                    continue
                if operand is SHELL_COMMAND_STRING:
                    continue
                if operand is SHELL_NOEXEC:
                    # Nothing runs, so there is nothing to follow.
                    continue
            else:
                continue
            if operand is None:
                continue
            path = resolve_script(operand)
            if path:
                paths.append((path, "source" if name in SOURCE_BUILTINS else "execute"))
    return paths


def read_script(path):
    """The text of a script the command runs, comments removed.

    Args:
        path: A path from `resolve_script`.

    Returns:
        The contents, or an empty string when unreadable.
    """
    try:
        with open(path, encoding="utf-8", errors="replace") as handle:
            return strip_shell_comments(strip_heredocs(handle.read(FOLLOW_MAX_BYTES)))
    except OSError:
        return ""


def raw_reach_statements(text):
    """Keep quotes and complete substitutions for ordered file reach.

    shlex intentionally removes quotes, and splits the nested quotes in the
    canonical dirname idiom. Those tokens cannot prove an assignment or tell
    a literal '$DIR' from a variable. This lexer only preserves raw words; it
    never evaluates substitutions. The existing command classifier still owns
    interpreter options, wrappers and dispatchers.
    """
    text = text.replace("\\\n", "")

    def quoted_end(start, quote, depth=0):
        if depth > 32:
            raise ValueError("shell nesting exceeds inspection budget")
        index = start + 1
        while index < len(text):
            char = text[index]
            if char == "\\" and quote != "'":
                index += 2
                continue
            if quote == '"' and text.startswith("$(", index):
                index = substitution_end(index + 1, depth + 1)
                continue
            if char == quote:
                return index + 1
            index += 1
        raise ValueError("unclosed shell quote")

    def substitution_end(start, depth=0):
        if depth > 32:
            raise ValueError("shell nesting exceeds inspection budget")
        index = start + 1
        nesting = 1
        while index < len(text):
            char = text[index]
            if char == "\\":
                index += 2
                continue
            if char in "'\"`":
                index = quoted_end(index, char, depth + 1)
                continue
            if char == "(":
                nesting += 1
            elif char == ")":
                nesting -= 1
                if not nesting:
                    return index + 1
            index += 1
        raise ValueError("unclosed command substitution")

    statements = []
    words = []
    separator = ""
    index = 0
    while index < len(text):
        char = text[index]
        if char in " \t\r":
            index += 1
            continue
        if char in "\n;|&()<>":
            end = index + 1
            if char in "|&<>" and end < len(text) and text[end] == char:
                end += 1
            statements.append((separator, words))
            words = []
            separator = ";" if char == "\n" else text[index:end]
            index = end
            continue
        start = index
        while index < len(text) and text[index] not in " \t\r\n;|&()<>":
            if text[index] == "\\":
                index += 2
            elif text[index] in "'\"`":
                index = quoted_end(index, text[index])
            elif text.startswith("$(", index):
                index = substitution_end(index + 1)
            else:
                index += 1
        words.append(text[start:index])
    statements.append((separator, words))
    return statements


DIRECTORY_ASSIGNMENT = re.compile(r"^([A-Za-z_][A-Za-z_0-9]*)(?:\[[^\]]*\])?(\+?=)(.*)$", re.S)
DIRECTORY_OPERAND = re.compile(
    r'^\$(?:\{([A-Za-z_][A-Za-z_0-9]*)\}|([A-Za-z_][A-Za-z_0-9]*))([^$`\'"\\]*)$'
)
DIRECTORY_MUTATORS = {
    "eval", "read", "readarray", "mapfile", "unset", "let", "declare",
    "typeset", "local", "export", "readonly", "trap", "alias", "unalias",
    "enable", "getopts",
}
PARENT_PARAMETER_WRITE = re.compile(
    r"\$\{[A-Za-z_][A-Za-z_0-9]*(?:\[[^\]]*\])?:?="
)
PARENT_ARRAY_READ = re.compile(r"\$\{[A-Za-z_][A-Za-z_0-9]*\[")
CONSTANT_ARRAY_READ = re.compile(r"\$\{[A-Za-z_][A-Za-z_0-9]*\[[0-9]+\]")
CONSTANT_ARRAY_ASSIGNMENT = re.compile(r"^[A-Za-z_][A-Za-z_0-9]*\[[0-9]+\]\+?=")
SPECIAL_DIRECTORY_VARIABLES = {
    "_",
    "RANDOM", "SRANDOM", "SECONDS", "LINENO", "EPOCHSECONDS", "EPOCHREALTIME",
    "PWD", "OLDPWD", "DIRSTACK", "FUNCNAME", "GROUPS", "PIPESTATUS",
    "UID", "EUID", "PPID", "BASHPID", "SHLVL", "OPTIND", "OPTERR",
}


def bound_directory_operand(raw, context):
    """Expand one proven binding, retaining raw quote provenance."""
    if context is None:
        return None
    quoted = raw.startswith('"') and raw.endswith('"')
    candidate = raw[1:-1] if quoted else raw
    match = DIRECTORY_OPERAND.fullmatch(candidate)
    if match:
        variable = match[1] or match[2]
        value = context["bindings"].get(variable)
        if value is not None:
            result = value + match[3]
            if (quoted or (context["ifs_default"] and not re.search(r"[\s*?\[{}]", result))) and (os.path.isabs(value) or context["cwd_known"]):
                return result
    return None


def directory_assignment_value(raw, context):
    """Prove only literal directory idioms in the followed file's context."""
    if context is None:
        return None
    if context["assignment_types_unknown"]:
        return None
    derived = bound_directory_operand(raw, context)
    if derived is not None:
        return derived
    if raw == '"${BASH_SOURCE[0]%/*}"':
        pathname = context["file"]
        if pathname is None:
            return None
        return pathname.rsplit("/", 1)[0] if "/" in pathname else pathname
    if context["shadowed"]:
        return None
    # $0 belongs to the outer executed script when this file was sourced.
    source = '"${BASH_SOURCE[0]}"'
    zero = '"$0"'
    candidates = [(source, context["file"]), (zero, context["zero"])]
    for reference, pathname in candidates:
        if pathname is None or "\n" in pathname:
            continue
        directory = os.path.dirname(pathname) or "."
        if raw == '"$(dirname ' + reference + ')"':
            return directory
        if raw == '"$(cd "$(dirname ' + reference + ')" && pwd)"':
            if os.path.isabs(directory):
                return os.path.normpath(directory)
            if context["cwd_known"] and not context["cdpath"]:
                return os.path.abspath(directory)
    return None


def parent_expansion_writes(raw):
    """Detect possible parent-shell writes without reading quoted data as code."""
    index = 0
    double_quoted = False
    while index < len(raw):
        if raw[index] == "\\":
            index += 2
            continue
        if raw[index] == '"':
            double_quoted = not double_quoted
            index += 1
            continue
        if raw[index] == "'" and not double_quoted:
            end = raw.find("'", index + 1)
            if end < 0:
                return True
            index = end + 1
            continue
        if raw.startswith("$((", index) or raw.startswith("$[", index):
            return True
        if raw.startswith("${", index):
            if PARENT_PARAMETER_WRITE.match(raw, index):
                return True
            if PARENT_ARRAY_READ.match(raw, index) and not CONSTANT_ARRAY_READ.match(raw, index):
                return True
        index += 1
    return False


def directory_variable_write(context, name):
    """Invalidate shell facts as well as bindings when a variable can change."""
    if context is None:
        return
    match = re.fullmatch(r"([A-Za-z_][A-Za-z_0-9]*)(?:\[[0-9]+\])?(?:=.*)?", name, re.S)
    variable = match[1] if match else None
    if variable is not None:
        context["bindings"].pop(variable, None)
    if variable is None or variable == "PATH":
        context["shadowed"] = True
    if variable is None or variable == "CDPATH":
        context["cdpath"] = True
    if variable is None or variable == "IFS":
        context["ifs_default"] = False
    if variable is None or variable in {"BASH_ENV", "ENV"}:
        context["startup_unknown"] = True
    if variable is None or variable == "BASH_SOURCE":
        context["file"] = None
    if variable is None or variable == "BASH_ARGV0":
        context["zero"] = None
    if variable is None:
        context["assignment_types_unknown"] = True


def directory_command(words):
    """Strip command-position control prefixes while counting their scopes."""
    index = 0
    openings = 0
    braces = 0
    while index < len(words) and words[index] in {"if", "elif", "while", "until", "then", "else", "do", "{", "!"}:
        if words[index] in {"if", "while", "until"}:
            openings += 1
        if words[index] == "{":
            braces += 1
        index += 1
    return words[index:], openings, braces


def directory_reach(text, context, inspect, inspect_payload):
    """Follow commands in order, retaining only proven parent-shell facts.

    Sourcing shares bindings; a new interpreter has its own bindings and $0.
    Assignments inside control flow, functions or subshells never authorize a
    later source. Possible writes invalidate facts, including writes in a
    library inspected immediately before its caller continues.

    A path that cannot be proven is not followed. Returns True only when a
    followed script or payload was found to bypass verification.
    """
    try:
        statements = raw_reach_statements(text)
    except ValueError:
        if context is not None:
            context["bindings"].clear()
        return any(
            inspect(path, mode, context)
            for path, mode in executed_scripts(shell_tokens(text))
        )
    bindings = context["bindings"] if context is not None else {}
    definition_headers = set()
    definition_bodies = {}
    if context is not None:
        discovered_functions = set()
        for index, (_, raw_header) in enumerate(statements):
            words, _, _ = directory_command(raw_header)
            header_offset = len(raw_header) - len(words)
            name = None
            if len(words) >= 2 and words[0] == "function":
                name = words[1]
            elif len(words) == 1 and index + 2 < len(statements):
                closing, body = statements[index + 2]
                if statements[index + 1] == ("(", []) and closing == ")" and body and body[0] == "{":
                    name = words[0]
            if name is not None:
                try:
                    decoded_name = shlex.split(name, posix=True)
                except ValueError:
                    decoded_name = []
                if len(decoded_name) == 1 and not COMPUTED_VALUE.search(decoded_name[0]):
                    name = decoded_name[0]
                else:
                    context["shadowed"] = True
                    context["assignment_types_unknown"] = True
                definition_headers.add(index)
                if "{" in words:
                    definition_bodies[index] = header_offset + words.index("{")
                elif index + 2 < len(statements) and "{" in statements[index + 2][1]:
                    definition_bodies[index + 2] = statements[index + 2][1].index("{")
                discovered_functions.add(name)
                if name in {"dirname", "cd", "pwd"}:
                    context["shadowed"] = True
        context["functions"] = context["functions"] | discovered_functions
    control_scope = 0
    paren_scope = 0
    brace_scope = 0
    function_frames = []
    previous_stdin = False
    for statement_index, (separator, raw_words) in enumerate(statements):
        if separator == "(" and statement_index and statements[statement_index - 1] == ("(", []):
            # Arithmetic evaluates variable contents as expressions; even a
            # seemingly unrelated counter can conceal a write through them.
            bindings.clear()
            if context is not None:
                context["cdpath"] = True
                context["shadowed"] = True
        if separator == "(":
            paren_scope += 1
        elif separator == ")":
            paren_scope = max(0, paren_scope - 1)
        if not raw_words:
            continue
        head = raw_words[0]
        enclosing_control = control_scope
        enclosing_parens = paren_scope
        normalized, openings, brace_openings = directory_command(raw_words)
        control_scope += openings
        if normalized and normalized[0] in {"for", "select", "case"}:
            control_scope += 1
        elif head in {"fi", "done", "esac"}:
            control_scope = max(0, control_scope - 1)
        brace_scope += brace_openings
        if normalized and normalized[0] == "function" and "{" in normalized:
            brace_scope += 1
        if head == "}":
            brace_scope = max(0, brace_scope - 1)
            if function_frames and brace_scope < function_frames[-1][0]:
                _, context, control_scope, paren_scope = function_frames.pop()
                bindings = context["bindings"] if context is not None else {}
                raw_words = raw_words[1:]
                if not raw_words:
                    continue
                head = raw_words[0]
        if statement_index in definition_bodies and context is not None:
            if len(function_frames) >= FOLLOW_MAX_DEPTH:
                # Past the cap nothing more is followed from this text.
                return False
            function_frames.append((brace_scope, context, enclosing_control, enclosing_parens))
            # A definition does not execute its body. Inspect potential file
            # executions without borrowing directory facts from the defining
            # moment: the body may be called after the caller changes them.
            # Its speculative writes must not erase the caller's facts either.
            context = {
                **context, "bindings": {},
                "cwd_known": False, "assignment_types_unknown": True,
                "startup_unknown": True,
            }
            bindings = context["bindings"]
            raw_words = raw_words[definition_bodies[statement_index] + 1:]
            if not raw_words:
                continue
            head = raw_words[0]
        scope = control_scope + paren_scope + brace_scope
        outgoing = statements[statement_index + 1][0] if statement_index + 1 < len(statements) else ""
        parent_context = context
        isolated = separator == "|" or outgoing in {"|", "&"}
        if context is not None and isolated:
            context = {**context, "bindings": bindings.copy()}
            bindings = context["bindings"]
        raw_command, _, _ = directory_command(raw_words)
        if raw_command and raw_command[0] in {"for", "select"} and len(raw_command) > 1:
            directory_variable_write(context, raw_command[1])
        if any(parent_expansion_writes(raw) for raw in raw_words):
            bindings.clear()
            if context is not None:
                context["shadowed"] = True
                context["cdpath"] = True
                context["ifs_default"] = False
        # Function definitions may shadow the commands used by dirname. Do
        # not treat a definition as an executed directory assignment.
        for raw_assignment in raw_command:
            assignment = DIRECTORY_ASSIGNMENT.fullmatch(raw_assignment)
            if assignment is None:
                break
            variable, operator, value = assignment.groups()
            proven = directory_assignment_value(value, context)
            # Bash's dynamic, readonly and array variables do not have the
            # ordinary scalar assignment/expansion semantics this proof uses.
            if variable in SPECIAL_DIRECTORY_VARIABLES or variable.startswith("BASH_"):
                proven = None
            if context is not None and variable == "BASH_SOURCE":
                context["file"] = None
            if context is not None and variable == "BASH_ARGV0":
                context["zero"] = None
            if raw_assignment.startswith(variable + "[") and not CONSTANT_ARRAY_ASSIGNMENT.match(raw_assignment):
                bindings.clear()
                if context is not None:
                    context["shadowed"] = True
                    context["ifs_default"] = False
                    context["cdpath"] = True
            bindings.pop(variable, None)
            if context is not None and variable == "CDPATH":
                context["cdpath"] = True
            if context is not None and variable == "PATH":
                context["shadowed"] = True
            if context is not None and variable == "IFS":
                context["ifs_default"] = False
            if context is not None and variable in {"BASH_ENV", "ENV"}:
                context["startup_unknown"] = value not in {"", "''", '\"\"'}
            if len(raw_words) == 1 and not scope and not isolated and separator not in {"&&", "||", "|", "&"} and operator == "=" and head.startswith(variable + "="):
                if proven is not None:
                    bindings[variable] = proven
        words = []
        for raw in raw_words:
            try:
                decoded = shlex.split(raw, posix=True)
                word = decoded[0] if len(decoded) == 1 else raw
            except ValueError:
                word = raw
            # Expansion is confined to one proven variable plus a literal
            # suffix. Single quotes and escaped dollars never get substituted.
            expanded = bound_directory_operand(raw, context)
            if expanded is not None:
                word = expanded
            if word in COMMAND_SEPARATORS:
                word = "\x00" + word
            words.append(word)
        # Prefix identity comes from raw words, before quote removal. A quoted
        # exclamation mark is an executable name, not the negation operator.
        command_words = words[len(raw_words) - len(raw_command):]
        program, args, _ = command_word(command_words)
        eval_context = {**context, "bindings": bindings.copy()} if context is not None and program == "eval" else context
        actual_head = next((word for word in command_words if not DIRECTORY_ASSIGNMENT.fullmatch(word)), None)
        if context is not None:
            called_function = (program in context["functions"] or actual_head in context["functions"]) and statement_index not in definition_headers
            arithmetic_test = program in {"test", "[", "[["} and any(
                arg in {"-v", "-R"} and index + 1 < len(args)
                and "[" in args[index + 1]
                and not re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*\[[0-9]+\]", args[index + 1])
                for index, arg in enumerate(args)
            )
            if program == "[[":
                # [[ arithmetic comparisons evaluate variable contents as
                # expressions. Literal numbers and numeric special parameters
                # cannot conceal writes; test/[ instead parse integer strings.
                for index, arg in enumerate(args):
                    if arg in {"-eq", "-ne", "-lt", "-le", "-gt", "-ge"}:
                        operands = args[max(0, index - 1):index] + args[index + 1:index + 2]
                        if len(operands) != 2 or any(not re.fullmatch(r"[+-]?[0-9]+|\$[?#$]", value) for value in operands):
                            arithmetic_test = True
            if program in DIRECTORY_MUTATORS or called_function or arithmetic_test or (program == "printf" and "-v" in args) or (separator == "(" and head.startswith("(")):
                bindings.clear()
                context["cdpath"] = True
                context["ifs_default"] = False
                if program == "eval" or called_function or arithmetic_test:
                    context["cwd_known"] = False
                    context["shadowed"] = True
                    context["assignment_types_unknown"] = True
                if program == "eval" or called_function:
                    context["startup_unknown"] = True
            if program == "printf" and "-v" in args:
                target_index = args.index("-v") + 1
                directory_variable_write(context, args[target_index] if target_index < len(args) else "")
            elif program == "getopts":
                directory_variable_write(context, args[1] if len(args) > 1 else "")
            elif program in {"read", "readarray", "mapfile", "unset", "declare", "typeset", "local", "export", "readonly"}:
                for arg in args:
                    if not arg.startswith("-"):
                        directory_variable_write(context, arg)
            elif program == "let":
                directory_variable_write(context, "")
        invocation_context = context
        if context is not None and program in SHELL_PROGRAMS:
            operand = shell_execution_operand(args)
            if isinstance(operand, str) or operand is SHELL_COMMAND_STRING:
                prefix = command_words[:len(command_words) - len(args)]
                invocation_context = context.copy()
                if any(word.startswith("CDPATH=") for word in prefix):
                    invocation_context["cdpath"] = True
                if any(word.startswith("PATH=") for word in prefix):
                    invocation_context["shadowed"] = True
                if any(word.startswith(("BASH_ENV=", "ENV=")) and word.split("=", 1)[1] for word in prefix):
                    invocation_context["startup_unknown"] = True
                startup_args = args[:args.index(operand)] if isinstance(operand, str) else args
                if shell_startup_unknown(startup_args):
                    invocation_context["startup_unknown"] = True
        if context is not None:
            if program in {"alias", "unalias", "enable"}:
                context["shadowed"] = True
            if program in {"declare", "typeset", "local"} and any(arg.startswith("-") and any(flag in arg[1:] for flag in "nirlu") for arg in args):
                context["assignment_types_unknown"] = True
            trap_args = args[1:] if args and args[0] == "--" else args
            exit_only_trap = len(trap_args) >= 2 and all(signal in {"EXIT", "0"} for signal in trap_args[1:])
            if program == "readonly" or (program == "trap" and not exit_only_trap):
                context["assignment_types_unknown"] = True
            if program in {"cd", "pushd", "popd"}:
                context["cwd_known"] = False
                for variable, value in list(bindings.items()):
                    if not os.path.isabs(value):
                        del bindings[variable]
            # A conditional assignment is still a possible overwrite. Ignore
            # assignment-looking data belonging to an ordinary command.
            if head in {"then", "else", "do"}:
                for raw in raw_words[1:]:
                    mutation = DIRECTORY_ASSIGNMENT.fullmatch(raw)
                    if mutation:
                        bindings.pop(mutation[1], None)
        tokens = (["bash", "<"] if separator == "<" and previous_stdin else []) + command_words
        paths = executed_scripts(tokens)
        if program in SHELL_PROGRAMS:
            payload = nested_shell_payload([program, *args], 0)
            if isinstance(payload, str) and inspect_payload(payload, "execute", invocation_context):
                return True
        elif program == "eval":
            for payload in eval_payloads(command_words):
                if inspect_payload(payload, "source", eval_context):
                    return True
        previous_stdin = program in SHELL_PROGRAMS and shell_execution_operand(args) is SHELL_STDIN
        for path, mode in paths:
            if context is not None and not context["cwd_known"] and not os.path.isabs(path):
                # Which file a relative path names is unknown here; not followed.
                continue
            before = bindings.copy()
            if inspect(path, mode, invocation_context):
                return True
            if mode == "source" and (scope or separator in {"&&", "||", "|", "&"}):
                for variable, value in list(bindings.items()):
                    if variable not in before or before[variable] != value:
                        del bindings[variable]
        if isolated:
            if separator == "|" and parent_context is not None:
                # The last pipeline command can run in the parent (`lastpipe`
                # or another shell). Retain only facts unchanged in both
                # execution models; never promote a child-only assignment.
                for variable, value in list(parent_context["bindings"].items()):
                    if bindings.get(variable) != value:
                        del parent_context["bindings"][variable]
                parent_context["cwd_known"] &= context["cwd_known"]
                parent_context["ifs_default"] &= context["ifs_default"]
                for fact in ("cdpath", "shadowed", "assignment_types_unknown", "startup_unknown"):
                    parent_context[fact] |= context[fact]
                if parent_context["functions"] is not context["functions"]:
                    parent_context["functions"] |= context["functions"]
            context = parent_context
            bindings = context["bindings"] if context is not None else {}
    return False


def git_argv_disables_verification(argv):
    """Whether a git invocation's argv carries `--no-verify` or an abbreviation.

    SCOPED to a git invocation, which is the change that made file reach usable.
    The token match used to fire anywhere on the line, so `echo --no-verify` and
    `grep -rl -- "--no-verify" scripts/` were both refused — ordinary commands
    that run no git at all. That was survivable while the guard read only argv.
    It is not once the guard reads FILE CONTENTS, because this file, every husky
    hook, and much of this repository carry the literal token in prose and in
    refusal text; an unscoped matcher plus reach refuses the repository's own
    operations on the first command.

    Deliberately NOT narrowed to `commit`. `git push --no-verify` skips pre-push
    and `git am` / `git merge` skip their own hooks, so every subcommand's argv
    is scanned. Only the SHORT `-n` needs the commit scope, because `-n` is
    --dry-run to push and --no-stat to merge — see
    `commit_bypasses_verification`.

    Args:
        argv: Tokens following the `git` token, to the end of the line.

    Returns:
        True if git would read one of them as --no-verify.
    """
    for token in argv:
        # `--` ends the options; a pathspec literally named `--no-verify` is a
        # file, not a bypass.
        if token in COMMAND_SEPARATORS or token == "--":
            return False
        if disables_verification(token):
            return True
    return False


def shown(tokens):
    """Render the tokens of one statement for a refusal message.

    Args:
        tokens: Tokens starting at the offending word.

    Returns:
        The statement up to its separator, in backticks, cut to a readable
        length.
    """
    words = []
    for token in tokens:
        if token in COMMAND_SEPARATORS:
            break
        words.append(token.lstrip(chr(0)))
    text = " ".join(words).replace("`", "'")
    return "`" + (text if len(text) <= 120 else text[:117] + "...") + "`"


def git_skips_verification(text, depth=0):
    """The git invocation in this text that skips verification, if any.

    Args:
        text: The command line, heredoc payloads already stripped.
        depth: Number of recognized shell payloads already traversed.

    Returns:
        A description of the offending invocation, or "" when there is none.
    """
    try:
        scoped_tokens = shell_tokens(text)
    except ValueError:
        return ""
    for index, token in enumerate(scoped_tokens):
        # `/usr/bin/git` and a bare `git` are the same program; an env prefix
        # (`HUSKY=1 git commit -n`) simply sits in an earlier token.
        if token != "git" and not token.endswith("/git"):
            continue
        if printed_argument(scoped_tokens, index):
            continue
        if env_split_argument(scoped_tokens, index):
            continue
        # The LONG flag, scoped to this invocation's argv rather than matched
        # anywhere on the line. This replaces the unscoped token match that used
        # to live in the flat loop below.
        if git_argv_disables_verification(scoped_tokens[index + 1 :]):
            return shown(scoped_tokens[index:]) + ", which carries --no-verify"
        found = subcommand_after_git(scoped_tokens, index + 1)
        if found and found[0] == "commit" and commit_bypasses_verification(found[1]):
            return (
                shown(scoped_tokens[index:])
                + ", whose -n is the short form of --no-verify"
            )
    if depth >= MAX_SHELL_NESTING:
        # Deeper than this is not read. Nothing was found, so nothing is refused.
        return ""
    for index, token in enumerate(scoped_tokens):
        program = token.rsplit("/", 1)[-1]
        if program not in SHELL_PROGRAMS or not shell_starts_command(
            scoped_tokens, index
        ):
            continue
        payload = nested_shell_payload(scoped_tokens, index)
        if isinstance(payload, str):
            nested = git_skips_verification(payload, depth + 1)
            if nested:
                return nested + f" (inside a `{program} -c` command string)"
    return ""


def git_config_reads_key(tokens, index):
    """Whether this key is a read operand of this exact Git config invocation.

    Keep the command boundary: a query cannot authorize the next command or
    turn a later setting into a read. Unknown options remain conservative.
    """
    start = index
    while start > 0 and tokens[start - 1] not in COMMAND_SEPARATORS:
        start -= 1
    end = index + 1
    while end < len(tokens) and tokens[end] not in COMMAND_SEPARATORS:
        end += 1
    program, args, opaque = command_word(tokens[start:end])
    if opaque or program != "git":
        return False
    found = subcommand_after_git(args, 0)
    if not found or found[0] != "config":
        return False
    argv = found[1]
    key_offset = index - (end - len(argv))
    read = bool(argv and argv[0] == "get")
    cursor = 1 if read else 0
    operands = []
    read_actions = {"--get", "--get-all", "--get-regexp", "--get-urlmatch"}
    modifiers = {
        "--local", "--global", "--system", "--worktree", "--includes",
        "--no-includes", "--show-origin", "--show-scope", "--null", "-z",
        "--name-only", "--all", "--regexp",
    }
    value_options = {"--file", "-f", "--blob", "--type", "--default", "--value"}
    while cursor < len(argv):
        token = argv[cursor]
        if token in read_actions:
            if read:
                return False
            read = True
        elif token in value_options:
            if cursor + 1 >= len(argv):
                return False
            cursor += 1
        elif token in modifiers:
            pass
        elif token.startswith("-"):
            if not any(token.startswith(option + "=") for option in value_options):
                return False
        else:
            operands.append(cursor)
        cursor += 1
    return bool(operands and operands[0] == key_offset and (read or len(operands) == 1))


def token_bypass(tokens):
    """Whether any token disables hooks by environment or by git config.

    Printed echo/printf arguments are filtered before this scan. Assignments
    otherwise stay unscoped, unlike the `--no-verify` argv check. What matters is
    where it appears: `HUSKY=0` and `core.hooksPath=` are assignments that
    configure whatever git runs next, so they legitimately sit before the
    invocation and often on a different line of a script. `--no-verify` is an
    option, and an option belongs to an argv.

    Args:
        tokens: Operator-aware tokens of one command or script.

    Returns:
        A description of the token that disables verification, or "".
    """
    for i, token in enumerate(tokens):
        if token == "HUSKY=0" or token.startswith("HUSKY_SKIP_HOOKS="):
            return shown([token]) + ", which turns husky's git hooks off"
        # Allowlist the destinations, do not denylist the disabling ones.
        #
        # This used to block only "" and /dev/null. But hooks are disabled just
        # as completely by pointing hooksPath at any directory that happens to
        # contain none — `-c core.hooksPath=/tmp/empty` bypassed every hook while
        # reading as an ordinary path — so a denylist of "obviously disabling"
        # values can always be stepped around by naming a third thing. The set of
        # paths that DISABLE hooks is unbounded; the set that legitimately
        # relocates them is tiny and known, so the allowlist is the only side
        # that can be enumerated.
        #
        # Matched case-insensitively because git config variable names are:
        # `CORE.HOOKSPATH=/x` and `core.hookspath=/x` are the same setting to
        # git, so a case-sensitive check is bypassed by holding down shift.
        lowered = token.lower()
        if lowered.startswith("core.hookspath="):
            if not is_permitted_hooks_path(token.split("=", 1)[1]):
                return (
                    shown([token])
                    + ", which points git's hooks away from the repository's own"
                )
        if (lowered == "core.hookspath" and i + 1 < len(tokens)
                and tokens[i + 1] not in COMMAND_SEPARATORS
                and not git_config_reads_key(tokens, i)):
            if not is_permitted_hooks_path(tokens[i + 1]):
                return (
                    shown(tokens[i:i + 2])
                    + ", which points git's hooks away from the repository's own"
                )
        # `git --config-env=core.hooksPath=SOMEVAR` sets the same config, reading
        # the value out of the named environment variable. The path therefore is
        # not in the command at all, so there is nothing to allowlist against —
        # SOMEVAR can hold anything by the time git reads it. Any core.hooksPath
        # routed through --config-env is refused outright.
        if lowered.startswith("--config-env="):
            spec = token.split("=", 1)[1]
            if spec.split("=", 1)[0].strip().lower() == "core.hookspath":
                return (
                    shown([token])
                    + ", which sets core.hooksPath from an environment variable"
                )
        # git accepts `--config-env <name>=<envvar>` as TWO tokens as well as
        # one, and guarding only the `=` spelling was worse than missing the
        # separate form outright: the trailing `core.hooksPath=.husky` then fell
        # through to the allowlist above, which reads `.husky` as a PATH and
        # permits it. But here it is an ENVIRONMENT VARIABLE NAME, and
        # `env '.husky=/dev/null' git --config-env core.hooksPath=.husky` really
        # does resolve hooksPath to /dev/null. The allowlist was being used as
        # the bypass.
        #
        # Checked at the `--config-env` token, which the loop reaches first, so
        # the refusal happens before the value token can be mistaken for a path.
        if lowered == "--config-env" and i + 1 < len(tokens):
            spec = tokens[i + 1]
            if spec.split("=", 1)[0].strip().strip("'\"").lower() == "core.hookspath":
                return (
                    shown(tokens[i:i + 2])
                    + ", which sets core.hooksPath from an environment variable"
                )
        # `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath
        # GIT_CONFIG_VALUE_0=/dev/null git commit` sets command-scope config the
        # same way `-c core.hooksPath=...` does — env-var-style assignments ahead
        # of the invocation instead of a flag — so it disables every hook just as
        # completely while matching none of the token shapes above. Upstream
        # missed this until a downstream fork hardened its own copy against it,
        # which is the one direction a guard must never be caught in.
        #
        # The index is matched as `\d+` rather than pinned to 0: git accepts any
        # index below GIT_CONFIG_COUNT, so a single-index check is evaded by
        # typing a 1. Refused outright, like --config-env=, because the path
        # lives in a separate GIT_CONFIG_VALUE_<n> token that can be exported
        # earlier, reordered, or left out entirely — there is nothing here to
        # allowlist against.
        key_match = re.match(r"git_config_key_\d+=(.*)$", lowered, re.DOTALL)
        if key_match and key_match.group(1).strip().strip("'\"") == "core.hookspath":
            return shown([token]) + ", which sets core.hooksPath through git's environment"
        # `git -c` propagates command-scope config through GIT_CONFIG_PARAMETERS.
        # Parsing the value as Git's shell-quoted parameter list distinguishes
        # the key from an unrelated value that merely contains the same text.
        if re.match(r"git_config_parameters\+?=", lowered):
            parameters = token.split("=", 1)[1]
            # The guard sees the command before the shell expands assignments. A
            # variable or command substitution can therefore hide hooksPath from
            # this parser and reveal it only to Git. This one stays refused, and
            # it is the single place a computed value is: GIT_CONFIG_PARAMETERS
            # is git's own channel for command-scope config, so setting it from
            # a computed value IS the construct — unlike `bash "$SCRIPT"`, which
            # is an everyday shape and is allowed. The message names it.
            if "$" in parameters or "`" in parameters:
                return (
                    shown([token])
                    + ", which injects git config from a value the shell computes"
                    " (it can carry core.hooksPath)"
                )
            try:
                configured = shlex.split(parameters, posix=True)
            except ValueError:
                configured = []
            if any(
                parameter.split("=", 1)[0].strip().lower() == "core.hookspath"
                for parameter in configured
            ):
                return shown([token]) + ", which sets core.hooksPath through git's environment"
    return ""


class OperatorStream(io.StringIO):
    """Remember punctuation read while shlex is inside a quote or escape."""

    lexer = None
    literal_operator = False

    def read(self, size=-1):
        value = super().read(size)
        if (self.lexer is not None and self.lexer.state in {"'", '"', "\\"}
                and any(char in "();|&<>" for char in value)):
            self.literal_operator = True
        return value


def flat_tokens(text):
    """Operator-aware tokens without printed data, or None on a lex failure.

    Args:
        text: A command line or a script's contents.

    Returns:
        The token list, or None.
    """
    try:
        stream = OperatorStream(line_boundaries_as_separators(text))
        lexer = shlex.shlex(stream, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        lexer.commenters = ""
        stream.lexer = lexer
        tokens = []
        while True:
            stream.literal_operator = False
            token = lexer.get_token()
            if token is None:
                break
            # shlex otherwise makes quoted ";" indistinguishable from a real
            # command boundary. Keep literal destinations as data, so a setter
            # cannot masquerade as a one-operand configuration read.
            if stream.literal_operator:
                if token in COMMAND_SEPARATORS:
                    token = "\x00" + token
                tokens.append(token)
            else:
                tokens.extend(split_operators(token))
        return [
            token
            for index, token in enumerate(tokens)
            if not printed_argument(tokens, index)
            and not env_split_argument(tokens, index)
        ]
    except ValueError:
        return None


def eval_payloads(scoped_tokens):
    """Command strings an `eval` in command position would execute.

    `eval` takes no options: it concatenates its arguments and runs the result,
    so the payload is every token up to the next separator, joined by a space.
    Quoting is already gone by the time `shell_tokens` hands them over, which is
    exactly why the payload is invisible to every other scan here — the argv
    scan sees one opaque token and the git scan sees no `git` token at all.

    Args:
        scoped_tokens: Tokens of one command line.

    Returns:
        A list of payload strings, one per `eval` found in command position.
    """
    payloads = []
    for index, token in enumerate(scoped_tokens):
        if token.rsplit("/", 1)[-1] != "eval":
            continue
        if not shell_starts_command(scoped_tokens, index):
            continue
        collected = []
        for follow in scoped_tokens[index + 1 :]:
            if follow in COMMAND_SEPARATORS:
                break
            collected.append(follow)
        if collected:
            payloads.append(" ".join(collected))
    return payloads


def shell_startup_unknown(args):
    """Whether invocation options permit uninspected interactive/login startup."""
    options = []
    index = 0
    while index < len(args):
        option = args[index]
        if option == "--" or not option.startswith(("-", "+")):
            break
        options.append(option)
        if option.startswith("-") and not option.startswith("--") and "c" in option[1:]:
            break
        index += 2 if option in SHELL_OPTIONS_SEPARATE_VALUE else 1
    interactive = any(option == "--interactive" or (option.startswith("-") and not option.startswith("--") and "i" in option[1:]) for option in options)
    login = any(option == "--login" or (option.startswith("-") and not option.startswith("--") and "l" in option[1:]) for option in options)
    return (interactive and "--norc" not in options) or (login and "--noprofile" not in options)


def initial_directory_context(startup_unknown=False):
    startup_unknown |= bool(os.environ.get("BASH_ENV") or os.environ.get("ENV"))
    return {
        "file": None, "zero": None, "bindings": {}, "cwd_known": True,
        "cdpath": bool(os.environ.get("CDPATH")), "shadowed": False,
        "functions": frozenset(), "ifs_default": True,
        "assignment_types_unknown": startup_unknown,
        "startup_unknown": startup_unknown,
    }


FINDINGS = []


def report(what, where):
    """Record what was found and where, and answer True for the caller.

    Args:
        what: The offending token or invocation, already rendered.
        where: The text it was found in.

    Returns:
        True.
    """
    FINDINGS.append(f"{what}. Found in {where}.")
    return True


def verdict(text, depth=0, followed=None, context=None, follow_scripts=True,
            where="the command itself"):
    """Whether this text, or a script it runs, bypasses verification.

    True means a bypass was FOUND, and `report` has recorded what and where.
    Text that cannot be lexed, a script that cannot be read and a chain deeper
    than the caps are not findings: they return False and the command runs.

    Args:
        text: A command line or a followed script's contents.
        depth: Number of scripts already followed.
        followed: Shared inspection count, including repeats and nested payloads.
        context: Directory facts proven so far for the text being read.
        follow_scripts: Whether to follow the scripts this text runs.
        where: How to name this text in a refusal message.

    Returns:
        True when the command must be refused.
    """
    if followed is None:
        followed = []
    git_finding = git_skips_verification(text)
    if git_finding:
        return report(git_finding, where)
    # RECURSION, NOT A TWELFTH SPELLING (#3531). `eval` is the builtin that takes
    # a command string, and it was absent from both recursion sets: it is not a
    # SHELL_PROGRAM (no `-c` payload) and, unlike `builtin`, not a prefix wrapper
    # whose argv carries through. So every vector this guard blocks was restored
    # by writing it inside `eval "..."` — measured on origin/main, nine of them,
    # including `git push --no-verify`, `core.hooksPath`, `HUSKY=0`, one behind a
    # separator and one behind a `command` wrapper.
    #
    # Enumerating spelling twelve is how spelling thirteen appears, and this
    # repository has twice declined an arms race of that shape. Recursing through
    # `verdict` instead gives the payload the IDENTICAL analysis, so anything
    # covered outside is covered inside — including checks the reporter's own
    # suggested patch would have missed, because it recursed into the git half
    # only and `HUSKY=0` and `core.hooksPath` live in `token_bypass`.
    #
    # Bounded by the same budget as a followed script. Past the bound the
    # payload is not read, and an unread payload is not a finding.
    if depth < FOLLOW_MAX_DEPTH:
        try:
            eval_scoped = shell_tokens(text)
        except ValueError:
            eval_scoped = []
        for payload in eval_payloads(eval_scoped):
            if verdict(payload, depth + 1, followed, follow_scripts=False,
                       where=f"an `eval` command string in {where}"):
                return True
        # AND INSIDE A NESTED SHELL. `git_skips_verification` already recurses
        # into a `bash -c` payload, but only into ITSELF — so it carries the git
        # half down and leaves `eval`, `HUSKY=0` and `core.hooksPath` behind.
        # `bash -c 'eval "git commit --no-verify -m x"'` survived round one for
        # exactly that reason, and it was found by running the adversarial round
        # rather than by reasoning about it. Recursing the payload through
        # `verdict` gives every level the whole analysis.
        for index, token in enumerate(eval_scoped):
            program = token.rsplit("/", 1)[-1]
            # `env -S 'git commit -n'` is a command string too. The FORM used
            # to be refused outright; now its payload is read like any other.
            if program == "env":
                split = env_split_string_payload(eval_scoped, index)
                if split and verdict(split, depth + 1, followed,
                                     where=f"an `env -S` command string in {where}"):
                    return True
                continue
            if program not in SHELL_PROGRAMS:
                continue
            if not shell_starts_command(eval_scoped, index):
                continue
            nested = nested_shell_payload(eval_scoped, index)
            if isinstance(nested, str) and verdict(
                nested, depth + 1, followed, follow_scripts=False,
                where=f"a `{program} -c` command string in {where}",
            ):
                return True

    tokens = flat_tokens(text)
    token_finding = token_bypass(tokens) if tokens is not None else ""
    if token_finding:
        return report(token_finding, where)
    if not follow_scripts:
        return False
    try:
        shell_tokens(text)
    except ValueError:
        # Text this parser cannot lex is left to the checks above, which is the
        # same accepted fail-open the header records for an unlexable command.
        return False

    def inspect(path, mode, parent_context):
        key = os.path.realpath(path)
        sourced = mode == "source"
        if len(followed) >= FOLLOW_MAX_FILES or depth >= FOLLOW_MAX_DEPTH:
            # The budget bounds the guard's own cost. A script past it is not
            # read, and an unread script is not a finding.
            return False
        # Count inspections rather than unique names: a repeated source must
        # be read under its current bindings, and still consumes the budget.
        followed.append(key)
        inherited = sourced and parent_context is not None
        child = {
            "file": None if mode == "stdin" else path,
            "zero": parent_context["zero"] if inherited else (path if mode == "execute" else None),
            "bindings": parent_context["bindings"] if inherited else {},
            "cwd_known": parent_context["cwd_known"] if parent_context else True,
            "cdpath": parent_context["cdpath"] if parent_context else bool(os.environ.get("CDPATH")),
            "shadowed": parent_context["shadowed"] if parent_context else False,
            # Exported functions can survive a new interpreter. Retain the
            # caller's known candidates conservatively; an unused definition
            # does not invalidate a binding, while a possible call does.
            "functions": parent_context["functions"],
            "ifs_default": parent_context["ifs_default"] if inherited else True,
            "assignment_types_unknown": parent_context["assignment_types_unknown"] if inherited else parent_context["startup_unknown"],
            "startup_unknown": parent_context["startup_unknown"],
        }
        refused = verdict(
            read_script(path), depth + 1, followed, child,
            where=f"{path}, a script run by {where}",
        )
        if inherited:
            for fact in ("cwd_known", "cdpath", "shadowed", "ifs_default", "assignment_types_unknown", "startup_unknown", "functions", "file", "zero"):
                if fact == "file":
                    if child[fact] is None:
                        parent_context[fact] = None
                    continue
                parent_context[fact] = child[fact]
        return refused

    if context is None:
        context = initial_directory_context()

    def inspect_payload(payload, mode, parent_context):
        if depth >= FOLLOW_MAX_DEPTH:
            return False
        child = parent_context
        if mode == "execute":
            child = {
                **parent_context, "file": None, "zero": None, "bindings": {},
                "ifs_default": True,
                "assignment_types_unknown": parent_context["startup_unknown"],
            }
        return verdict(
            payload, depth + 1, followed, child,
            where=f"a command string in {where}",
        )

    return directory_reach(text, context, inspect, inspect_payload)


# Exit 10 means a bypass was FOUND, and stderr says what and where. Every other
# status is an allow, including a crash of this analysis: the wrapper refuses on
# 10 alone, so a traceback can no longer read as a bypass.
try:
    refused = verdict(strip_heredocs(command))
except Exception as error:  # any analysis failure allows
    print(
        "block-no-verify: could not analyse this command "
        f"({type(error).__name__}); allowing it. The pre-commit and pre-push "
        "hooks and CI are separate checks that run only when reached.",
        file=sys.stderr,
    )
    sys.exit(0)

if refused:
    finding = (
        "block-no-verify: "
        + (FINDINGS[0] if FINDINGS else "a hook bypass. Found in the command.")
    )
    print(finding, file=sys.stderr)
    # Agents that read a JSON decision instead of stderr get the same finding
    # inside the reason: the wrapper hands over its decision document with a
    # placeholder where the reason goes.
    template = os.environ.get("BLOCK_NO_VERIFY_DENY_TEMPLATE", "")
    if template:
        advice = os.environ.get("BLOCK_NO_VERIFY_ADVICE", "")
        print(template.replace('"__REASON__"', json.dumps(f"{finding} {advice}".strip())))
    sys.exit(10)

sys.exit(0)
PY

# Only status 10 is a refusal: the analysis FOUND a bypass and has said what and
# where. Any other status means it found nothing — including when it could not
# finish — and the command runs. The pre-commit and pre-push hooks and CI are
# separate checks that run only when reached.
if [ "$analysis_status" -eq 10 ]; then
  cat >&2 <<'EOF'
Blocked: this command bypasses pre-commit/pre-push hooks (--no-verify or its
short form -n, HUSKY=0, or core.hooksPath disabling). `git commit -n` and a
cluster such as `-nm "msg"` skip pre-commit exactly as completely as the long
flag. Fix the underlying issue (security audit, lint,
typecheck, tests, formatting) instead. If a fix is genuinely impossible, make
the risk-acceptance decision yourself: add a specific documented ignore with its
reason and an expiry (under humanGate.mode strict, ask the user to make that
decision instead); never bypass the hook.
EOF
  exit 2
fi
if [ "$analysis_status" -ne 0 ]; then
  printf 'block-no-verify: the analysis stopped (status %s) without finding a bypass; allowing the command\n' \
    "$analysis_status" >&2
fi

exit 0
