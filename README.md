# phone-normalizer-fast
[![make.fun · u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/cafor01/phone-normalizer-fast/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984-phone-normalizer-fast)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/cafor01/phone-normalizer-fast/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984-phone-normalizer-fast)

A make.fun bounty entry for **Fastest Phone Normalizer** (Node.js 22). It reads messy
international phone numbers from `/input/<id>.in` and writes one line per input line to
`/output/<id>.out`: either the number in E.164 form (`+` followed by digits) or `INVALID`.

## What it does

The program implements the kit's task section literally, as a single deterministic pass:
the seven steps are applied in the exact order the rules give, and a line that cannot be
normalized is settled as `INVALID` at the step that rejects it.

1. **Extension** — finds the first ASCII letter or `#`; the tail may only be a marker
   (`x`, `ext`, `ext.`, `extension`, `#`, case-insensitive) plus optional spaces/tabs,
   then 1–6 digits, then optional spaces/tabs and end of line. A valid extension is
   dropped; any other tail makes the line `INVALID`.
2. **Characters and noise** — allows digits, at most one leading `+` (never after a digit),
   and ignores spaces, tabs, `-`, `.`, `/`, `(` and `)`; every other character is invalid.
   At least one digit is required.
3. **International prefix** — checks in order: leading `+`; leading `00` (drop 2);
   leading `011` (drop 3); any other leading `0` is `INVALID`; exactly ten digits whose
   first digit is 2–9 is a North American number (`+1` + the ten digits); otherwise the
   digits are read as a calling code plus national number.
4. **Calling code** — matches one of the kit table's 46 calling codes (1-, 2- and
   3-digit codes are prefix-free).
5. **Trunk prefix** — drops exactly one leading `0` from the national part only for
   countries whose table row has trunk prefix `0`; otherwise keeps it.
6. **National number** — checks the exact set of allowed lengths for that calling code
   (not a range), rejects leading `0` except under `+39` Italy, and requires a first digit
   2–9 under `+1`.
7. **Answer** — writes `+`, the calling code, and the national number.

The output is written with LF line endings; empty input lines and blank lines produce
`INVALID`, CRLF line endings are accepted (the CR is not part of the line), and trailing
spaces/tabs inside a line are handled only as the rules specify (noise in the number
part, or the extension tail grammar).

## Repository layout

- `main.ts` — tiny entrypoint; imports `./normalizer.mjs`.
- `normalizer.mjs` — the complete implementation in plain readable source.
- `README.md`, `LICENSE` — documentation and MIT license.

The bulk implementation is kept in `normalizer.mjs` so Node's TypeScript type-stripping at
startup processes only a one-line `main.ts`; the rules note this reduces per-run CPU time.
No dependencies, compiled artifacts, binary files, network access, or generated/minified
files are used.

## How to run

In the grader, `/input` holds the single `<id>.in` file and `/output` is the writable output
directory, so the entry is run as:

```sh
node main.ts
```

For local runs the paths can be supplied through the environment variables used by the
process driver:

```sh
mkdir -p work/out
MAKEFUN_INPUT_DIR=kit/examples/input \
MAKEFUN_OUTPUT_DIR=work/out \
node entry/main.ts
```

The program reads every `.in` file present (the grader mounts only one per case), derives
`<id>` from its filename, and writes `<id>.out` in the output directory. It does not use
standard input or standard output.

## Design process

- **Correctness first.** The seven steps were transcribed directly from the kit rules and
  table. The calling-code table was parsed and checked against the rules text to confirm
  all 46 rows, their trunk flags, and their exact allowed-length sets.
- **First working version.** A full byte-oriented implementation was written in `main.ts`
  and checked byte-for-byte against all four kit examples (5, 83, 276 and 52,000 lines).
- **Improvement.** The hot implementation was moved to `normalizer.mjs` with a one-line
  `main.ts`, and the hot loop was tightened: buffer-level reading, line scanning with a
  128-byte character-class lookup table, a reused per-line digit buffer, packed calling-code
  metadata (length bitmask + trunk bit + leading-digit rule) in two lookup arrays, and a
  preallocated output buffer written once. The semantics were kept identical and retested.
- **Further hot-path edits.** Two more passes tightened the per-line loop: (1) digits are
  recognized with a direct byte-range branch instead of a class-table lookup, and (2) the
  scanner walks directly to each line's LF (handling CRLF and EOF) rather than calling
  `indexOf` and making a separate line-end prepass per line. Extension tails still find
  their own line end only on lines that contain a letter or `#`. Both edits were followed by
  byte-exact runs of all examples, the oracle fuzz corpus, and boundary tests.
- **No regex backtracking.** Extension validation and character filtering are explicit
  byte loops, so input cannot trigger backtracking.
- **Determinism.** No randomness, no timestamps, no environment-dependent output bytes.

## Validation results

Tested with local Node.js v24.22.1 (the competition runs Node.js 22; the source uses only
supported standard JavaScript/TypeScript syntax and built-in modules).

- **Kit public examples (byte-exact against references):**
  - `ex1-brief` — PASS (5 lines)
  - `ex2-rules` — PASS (83 lines)
  - `ex3-countries` — PASS (276 lines)
  - `p1-practice` — PASS (52,000 lines, 974,683 input bytes)
- **Independent oracle fuzz:** 23,772 generated lines (405,190 bytes) in `work/gen_check.py`,
  covering all 46 calling codes at every allowed length, all formats (`+`, `00`, `011`,
  no prefix, trunk `0` plain and `(0)`), invalid lengths above/below/between allowed sets,
  leading-zero rules, Italian numbers keeping `0`, every extension marker in mixed case,
  malformed tails, mixed noise and brackets, invalid prefixes and invalid characters, empty
  lines, tabs/spaces, and mixed LF/CRLF — PASS byte-exact against an independently written
  oracle.
- **Boundary checks:** empty input file, single LF/CRLF line, missing final LF, all-CRLF
  input, tab/space-only lines, 64-character lines, extension digit-count boundaries (1/6/7,
  `ext.` variants) — all PASS.
- **Determinism:** two consecutive runs on `p1-practice` produced identical output bytes.
- **Performance:** a synthetic 57,200-line / 1,067,012-byte mixture (larger than the largest
  hidden case, with mixed LF/CRLF) ran in about 0.10–0.17 s wall time locally including Node
  start, well under the 1.9 s per-case cap. Interleaved CPU-time runs before vs. after the
  hot-path edits measured a median drop from 143.9 ms to 138.8 ms on the 1.07 MB input, and
  from 279.1 ms to 250.3 ms on an amplified 572,000-line / 10.67 MB input (Node start
  included). The implementation reads the whole input buffer, scans each line once, and
  writes the entire output with a single `writeFileSync` call.

## Notes

The prompt and kit agree on the program contract (Node 22, `main.ts` at repository root,
`/input/<id>.in` to `/output/<id>.out`, one E.164 or `INVALID` line per input line, 1 MiB
repository cap). No kit-vs-prompt conflicts were found; the kit rules were followed exactly.
