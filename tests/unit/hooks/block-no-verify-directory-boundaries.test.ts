/** Native controls for authority boundaries found by four independent reviews. */
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import {
  bash,
  EXIT_ALLOWED,
  EXIT_BLOCKED,
  runGuard,
  scratchDir,
  script,
  sourceGuard,
} from "./support/executed-script-reach.js";

const BYPASS_COMMAND = "git push --no-verify";
const root = scratchDir("directory-boundaries");
const lib = path.join(root, "lib");
mkdirSync(lib);
script(lib, "safe.sh", ["echo safe"]);
script(lib, "bypass.sh", [BYPASS_COMMAND]);
script(lib, "{bypass,safe}.sh", ["echo literal braces"]);
const binding = 'SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"';
const sourceSafe = '. "$SCRIPT_DIR/lib/safe.sh"';
const guard = sourceGuard("block-no-verify.sh");
const initialize = script(root, "initialize.sh", [binding]);
const helper = script(root, "helper.sh", [sourceSafe]);

afterAll(() => rmSync(root, { recursive: true, force: true }));

// Cases titled "discards", "does not promote", "does not trust" and the like
// describe a directory the guard can NOT prove. Those used to be refused with
// "a computed path"; an unproved path is now simply not followed, so the
// command is allowed. Only a representative of each mechanism is kept — the
// long tables pinned the refusal, not the detection. Real detection through a
// proven directory is asserted by the cases that expect EXIT_BLOCKED.
describe("block-no-verify parent-shell directory authority", () => {
  it.each([
    'OTHER=1 SCRIPT_DIR="$USER"',
    'for SCRIPT_DIR in "$USER"; do :; done',
    ': "$((SCRIPT_DIR=2))"',
    `declare -n REF=SCRIPT_DIR; ${binding}; REF="$USER"`,
    `read PATH; ${binding}`,
  ])("discards facts after parent-shell mutation: %s", mutation => {
    const entry = script(root, "mutation.sh", [
      "declare -a numbers",
      binding,
      mutation,
      sourceSafe,
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
  });

  it.each([`${binding} & ${sourceSafe}`, `. "${initialize}" & ${sourceSafe}`])(
    "does not promote a binding from an unproved execution: %s",
    body => {
      const entry = script(root, "not-parent.sh", [body]);
      const result = runGuard(guard, bash(`bash "${entry}"`));
      expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
    }
  );

  it.each([binding])(
    "does not treat a stdin redirect as a named script: %s",
    assignment => {
      const entry = script(root, "stdin.sh", [assignment, sourceSafe]);
      const result = runGuard(guard, bash(`bash < "${entry}"`));
      expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
    }
  );

  it("rechecks a repeated source after its directory becomes unknown", () => {
    const entry = script(root, "repeated-dynamic.sh", [
      binding,
      `. "${helper}"`,
      'SCRIPT_DIR="$USER"',
      `. "${helper}"`,
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
  });

  it("allows a repeated safe source within the existing inspection budget", () => {
    const entry = script(root, "repeated-safe.sh", [
      binding,
      `. "${helper}"`,
      `. "${helper}"`,
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
  });

  it("inspects a repeated helper under a different proven binding", () => {
    const other = path.join(root, "other");
    mkdirSync(other);
    const otherBypass = script(other, "safe.sh", [BYPASS_COMMAND]);
    const shared = script(root, "shared.sh", ['. "$LIB_DIR/safe.sh"']);
    const entry = script(root, "repeated-proven.sh", [
      binding,
      'LIB_DIR="$SCRIPT_DIR/lib"',
      `. "${shared}"`,
      'LIB_DIR="$SCRIPT_DIR/other"',
      `. "${shared}"`,
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status).toBe(EXIT_BLOCKED);
    expect(result.stderr).toContain(otherBypass);
  });

  it("retains a binding when arithmetic-looking text is single-quoted data", () => {
    const entry = script(root, "arithmetic-data.sh", [
      binding,
      "echo '$((SCRIPT_DIR=2))'",
      sourceSafe,
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
  });

  it("does not inspect a brace-name decoy instead of an expanded first source", () => {
    const entry = script(root, "brace-expansion.sh", [
      binding,
      ". $SCRIPT_DIR/lib/{bypass,safe}.sh",
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
  });

  it("inspects literal braces when the source operand is quoted", () => {
    const entry = script(root, "literal-braces.sh", [
      binding,
      '. "$SCRIPT_DIR/lib/{bypass,safe}.sh"',
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
  });

  it.each(["RANDOM", "PWD"])(
    "does not treat special shell variable %s as an ordinary directory scalar",
    name => {
      const entry = script(root, "special-variable.sh", [
        binding.replace("SCRIPT_DIR=", `${name}=`),
        `. "$${name}/lib/safe.sh"`,
      ]);
      const result = runGuard(guard, bash(`bash "${entry}"`));
      expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
    }
  );

  it.each(["dirname"])("recognizes a quoted function name: %s", name => {
    const entry = script(root, "quoted-function.sh", [
      `function '${name}' { SCRIPT_DIR="$USER"; echo "$USER"; }`,
      binding,
      `${name} echo safe`,
      sourceSafe,
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
  });

  it.each([
    "[[ $? -eq 0 ]]",
    "[ 1 -eq 1 ]",
    "test -v numbers[0]",
    '[[ -f "$SCRIPT_DIR/lib/safe.sh" ]]',
  ])("retains facts across a read-only check: %s", check => {
    const entry = script(root, "read-only-check.sh", [
      binding,
      check,
      sourceSafe,
    ]);
    const result = runGuard(guard, bash(`bash "${entry}"`));
    expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
  });

  it.each([8, 9])(
    "allows %i nested payloads of safe scripts, at and past the file budget",
    count => {
      // Past the eight-file budget the guard stops reading. It used to refuse
      // there; an unread script is not a finding.
      const safe = path.join(lib, "safe.sh");
      const command = Array.from(
        { length: count },
        () => `bash -c 'bash "${safe}"'`
      ).join("; ");
      const result = runGuard(guard, bash(command));
      expect(result.status, result.stderr).toBe(EXIT_ALLOWED);
    }
  );

  it("still refuses a bypass read within the file budget", () => {
    const bypass = path.join(lib, "bypass.sh");
    const result = runGuard(guard, bash(`bash -c 'bash "${bypass}"'`));
    expect(result.status).toBe(EXIT_BLOCKED);
    expect(result.stderr).toContain(`Found in ${bypass}`);
  });
});
