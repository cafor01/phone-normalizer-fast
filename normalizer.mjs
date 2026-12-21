// Fastest phone normalizer: reads the single <id>.in in the input directory and
// writes <id>.out in the output directory, one E.164 number or INVALID per line.
//
// The bulk of the program lives in this .mjs file, imported by a one-line main.ts,
// so Node's per-start TypeScript strip of main.ts stays tiny.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const names = readdirSync(inputDir);
let name = names[0];
for (let i = 0; i < names.length; i++) {
  if (names[i].endsWith('.in')) {
    name = names[i];
    break;
  }
}
const id = name.endsWith('.in') ? name.slice(0, -3) : name;

const input = readFileSync(inputDir + '/' + name);
const inputLen = input.length;

// Output is at most 8 bytes per input byte (an empty line gives "INVALID\n").
const out = Buffer.allocUnsafe(inputLen * 8 + 64);
let o = 0;

// Reused per-line digit buffer (input lines are at most 64 characters).
const digits = new Uint8Array(80);

// Character classes for one-pass line scanning.
const CLS_DIGIT = 1;
const CLS_NOISE = 2;
const CLS_PLUS = 3;
const CLS_TAIL = 4; // any letter A-Z/a-z or '#'
const cls = new Uint8Array(128);
for (let i = 48; i <= 57; i++) cls[i] = CLS_DIGIT;
cls[43] = CLS_PLUS;
cls[32] = CLS_NOISE; // space
cls[9] = CLS_NOISE; // tab
cls[45] = CLS_NOISE; // -
cls[46] = CLS_NOISE; // .
cls[47] = CLS_NOISE; // /
cls[40] = CLS_NOISE; // (
cls[41] = CLS_NOISE; // )
for (let i = 65; i <= 90; i++) cls[i] = CLS_TAIL;
for (let i = 97; i <= 122; i++) cls[i] = CLS_TAIL;
cls[35] = CLS_TAIL; // #

// Packed calling-code metadata:
//   bits 0..11: mask of allowed national-number lengths (bit n = length n)
//   bit 12: trunk prefix 0
//   bits 13..14: leading-digit rule (0 = not 0, 1 = Italy allows 0, 2 = NANP 2..9)
const TRUNK_BIT = 4096;
const ENTRY_NANP = (1 << 10) | (2 << 13);
const t2 = new Int32Array(100);
const t3 = new Int32Array(1000);

function maskOf(lengths) {
  let m = 0;
  for (let i = 0; i < lengths.length; i++) m |= 1 << lengths[i];
  return m;
}
function put(code, trunk, lead, lengths) {
  const meta = maskOf(lengths) | (trunk ? TRUNK_BIT : 0) | (lead << 13);
  if (code < 100) t2[code] = meta;
  else t3[code] = meta;
}

// Calling codes, each with its trunk prefix flag, leading rule and national lengths.
put(20, true, 0, [8, 9, 10]);
put(27, true, 0, [9]);
put(30, false, 0, [10]);
put(31, true, 0, [9]);
put(32, true, 0, [8, 9]);
put(33, true, 0, [9]);
put(34, false, 0, [9]);
put(39, false, 1, [6, 7, 8, 9, 10, 11]);
put(40, true, 0, [9]);
put(41, true, 0, [9]);
put(44, true, 0, [9, 10]);
put(45, false, 0, [8]);
put(46, true, 0, [7, 8, 9]);
put(47, false, 0, [8]);
put(48, false, 0, [9]);
put(49, true, 0, [6, 7, 8, 9, 10, 11]);
put(51, true, 0, [8, 9]);
put(52, false, 0, [10]);
put(55, true, 0, [10, 11]);
put(56, false, 0, [9]);
put(60, true, 0, [8, 9, 10]);
put(61, true, 0, [9]);
put(64, true, 0, [8, 9, 10]);
put(65, false, 0, [8]);
put(66, true, 0, [8, 9]);
put(81, true, 0, [9, 10]);
put(82, true, 0, [8, 9, 10]);
put(84, true, 0, [9, 10]);
put(86, true, 0, [10, 11]);
put(90, true, 0, [10]);
put(91, true, 0, [10]);
put(92, true, 0, [9, 10]);
put(94, true, 0, [9]);
put(212, true, 0, [9]);
put(234, true, 0, [8, 10]);
put(254, true, 0, [9]);
put(351, false, 0, [9]);
put(353, true, 0, [7, 8, 9]);
put(380, true, 0, [9]);
put(420, false, 0, [9]);
put(852, false, 0, [8]);
put(886, true, 0, [8, 9]);
put(966, true, 0, [9]);
put(971, true, 0, [8, 9]);
put(972, true, 0, [8, 9]);

let pos = 0;
while (pos < inputLen) {
  let nd = 0;
  let plus = false;
  let hasDigit = false;
  let bad = false;
  let lineEnd = inputLen;

  // Steps 1 and 2 in one pass directly to the line's LF.
  let i = pos;
  scan: while (i < inputLen) {
    const c = input[i];
    if (c === 10) {
      lineEnd = i;
      break scan;
    }
    if (c === 13) {
      if (i + 1 === inputLen) {
        lineEnd = i;
        break scan;
      }
      if (input[i + 1] === 10) {
        lineEnd = i + 1;
        break scan;
      }
      bad = true;
      break scan;
    }
    if (c >= 48 && c <= 57) {
      digits[nd++] = c;
      hasDigit = true;
      i++;
      continue;
    }
    const k = cls[c];
    if (k === CLS_NOISE) {
      i++;
      continue;
    }
    if (k === CLS_PLUS) {
      if (plus || hasDigit) {
        bad = true;
        break scan;
      }
      plus = true;
      i++;
      continue;
    }
    if (k === CLS_TAIL) {
      // The tail from i to the end of the line must be an extension.
      let lf = i;
      while (lf < inputLen && input[lf] !== 10) lf++;
      let e = lf;
      if (e > i && input[e - 1] === 13) e--;
      let j = i;
      const m = input[j];
      if (m === 35) {
        // '#'
        j++;
      } else if (m === 120 || m === 88) {
        // x or X
        j++;
      } else if (m === 69 || m === 101) {
        // E or e: ext / ext. / extension
        if (j + 2 >= e) {
          bad = true;
          break scan;
        }
        if ((input[j + 1] | 32) !== 120 || (input[j + 2] | 32) !== 116) {
          bad = true;
          break scan;
        }
        j += 3;
        if (j < e) {
          if (input[j] === 46) {
            j++;
          } else if ((input[j] | 32) === 101) {
            if (
              j + 5 >= e ||
              (input[j + 1] | 32) !== 110 ||
              (input[j + 2] | 32) !== 115 ||
              (input[j + 3] | 32) !== 105 ||
              (input[j + 4] | 32) !== 111 ||
              (input[j + 5] | 32) !== 110
            ) {
              bad = true;
              break scan;
            }
            j += 6;
          }
        }
      } else {
        bad = true;
        break scan;
      }
      while (j < e && (input[j] === 32 || input[j] === 9)) j++;
      let cnt = 0;
      while (j < e && input[j] >= 48 && input[j] <= 57 && cnt < 6) {
        j++;
        cnt++;
      }
      while (j < e && (input[j] === 32 || input[j] === 9)) j++;
      if (cnt === 0 || j !== e) {
        bad = true;
        break scan;
      }
      lineEnd = lf;
      break scan;
    }
    bad = true;
    break scan;
  }

  if (bad) {
    let lf = i;
    while (lf < inputLen && input[lf] !== 10) lf++;
    lineEnd = lf;
  }

  if (!bad && hasDigit) {
    // Step 3: international prefix.
    let idx = 0;
    if (!plus) {
      const d0 = digits[0];
      if (d0 === 48) {
        if (nd >= 2 && digits[1] === 48) {
          idx = 2; // 00
        } else if (nd >= 3 && digits[1] === 49 && digits[2] === 49) {
          idx = 3; // 011
        } else {
          bad = true;
        }
      } else if (nd === 10 && d0 >= 50 && d0 <= 57) {
        // Step 3.5: North American 10-digit national number.
        out[o++] = 43;
        out[o++] = 49;
        for (let k = 0; k < 10; k++) out[o++] = digits[k];
        out[o++] = 10;
        pos = lineEnd + 1;
        continue;
      }
    }

    if (!bad) {
      // Step 4: calling code.
      let clen = 0;
      let meta = 0;
      const rem = nd - idx;
      if (rem >= 1 && digits[idx] === 49) {
        clen = 1;
        meta = ENTRY_NANP;
      } else if (rem >= 2) {
        const v2 = (digits[idx] - 48) * 10 + (digits[idx + 1] - 48);
        meta = t2[v2];
        if (meta !== 0) {
          clen = 2;
        } else if (rem >= 3) {
          const v3 = v2 * 10 + (digits[idx + 2] - 48);
          meta = t3[v3];
          if (meta !== 0) clen = 3;
          else bad = true;
        } else {
          bad = true;
        }
      } else {
        bad = true;
      }

      if (!bad) {
        // Step 5: trunk prefix.
        let start = idx + clen;
        if (start < nd && (meta & TRUNK_BIT) !== 0 && digits[start] === 48) start++;
        // Step 6: national number.
        const nlen = nd - start;
        if (nlen < 6 || nlen > 11 || (meta & (1 << nlen)) === 0) {
          bad = true;
        } else {
          const lead = meta >>> 13;
          if (lead === 0) {
            if (digits[start] === 48) bad = true;
          } else if (lead === 2) {
            const f = digits[start];
            if (f < 50 || f > 57) bad = true;
          }
        }
        // Step 7: answer.
        if (!bad) {
          out[o++] = 43;
          for (let k = idx; k < idx + clen; k++) out[o++] = digits[k];
          for (let k = start; k < nd; k++) out[o++] = digits[k];
          out[o++] = 10;
        }
      }
    }
  }

  if (bad || !hasDigit) {
    out[o++] = 73; // I
    out[o++] = 78; // N
    out[o++] = 86; // V
    out[o++] = 65; // A
    out[o++] = 76; // L
    out[o++] = 73; // I
    out[o++] = 68; // D
    out[o++] = 10; // \n
  }
  pos = lineEnd + 1;
}

writeFileSync(outputDir + '/' + id + '.out', out.subarray(0, o));
