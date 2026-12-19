// Fastest Bulk IBAN Checksum Validator in Node (v2)
//
// Input : one candidate IBAN per line (spaces anywhere, any case).
// Output: "<CC> VALID" or "<CC> INVALID" per line, where <CC> is the first
//         two letters of the space-stripped, uppercased candidate, or "XX"
//         when the candidate does not start with two ASCII letters.
//
// A candidate is valid iff, after stripping spaces and uppercasing, its
// length is 15..34, it matches /^[A-Z]{2}\d{2}[A-Z0-9]+$/, and the integer
// formed by moving the first 4 characters to the end and replacing A-Z with
// 10-35 is congruent to 1 (mod 97).
//
// Modes:
//   * File mode  - if the input directory ($MAKEFUN_INPUT_DIR or /input)
//                  contains .in files, each <id>.in is validated into
//                  <id>.out in the output directory
//                  ($MAKEFUN_OUTPUT_DIR or /output).
//   * Pipe mode  - otherwise stdin is validated into stdout.
//
// Speed notes (v2 vs v1's per-byte classification branches): the BBAN loop
// is branchless. Every byte maps through two tables to (multiplier, addend)
// so one step is mod = MOD97[mod * MUL[b] + ADD[b]]: digits are (10, d),
// letters either case are (100, 10..35), space is the identity (1, 0) so
// spaced IBANs need no separate pass, and any other byte is (0, 10000),
// which lands on a poison value (200) that propagates through MOD97 and
// marks the line invalid. The normalized length is counted in the same
// loop via the high bit packed into MUL (set for every byte except space).
// The first 4 characters are read positionally when they already look like
// CC + check digits (the common case); otherwise a short scan collects the
// first 4 non-space characters, which also decides the country code for
// short or malformed lines. The checksum identity is unchanged from v1:
// the rearranged number is BBAN * 10^6 + HEAD and 10^6 mod 97 = 27, so
// validity is (bbanMod * 27 + head) % 97 === 1. Output bytes are stored
// directly into a growable Buffer; no per-line strings or arrays.

import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// MUL[b]: low 7 bits = checksum multiplier (10 digit, 100 letter, 1 space,
// 0 invalid); high bit = 1 when the byte counts toward normalized length
// (everything except space). ADD[b]: digit value, letter value 10..35,
// 0 for space, 10000 (poison trigger) for anything else.
const MUL = new Uint8Array(256);
const ADD = new Uint16Array(256).fill(10000);
// LV[b]: letter value 10..35 or 255. DV[b]: digit value 0..9 or 255.
const LV = new Uint8Array(256).fill(255);
const DV = new Uint8Array(256).fill(255);
for (let d = 0; d < 10; d++) {
  MUL[48 + d] = 10;
  ADD[48 + d] = d;
  DV[48 + d] = d;
}
for (let l = 0; l < 26; l++) {
  MUL[65 + l] = 100;
  ADD[65 + l] = 10 + l;
  LV[65 + l] = 10 + l;
  MUL[97 + l] = 100;
  ADD[97 + l] = 10 + l;
  LV[97 + l] = 10 + l;
}
MUL[32] = 1; // space: identity step
ADD[32] = 0;
for (let b = 0; b < 256; b++) if (b !== 32) MUL[b] |= 128;

// MOD97[v] = v % 97 for every reachable legitimate index (digit step
// <= 96*10+9 = 969, letter step <= 96*100+35 = 9635), plus poison routing:
// an invalid byte computes index 10000 -> 200, and from mod = 200 every
// further step (200*10+d = 2000..2009, 200*100+L = 20010..20035,
// 200*1+0 = 200, 0*200+10000 = 10000) stays at 200. None of those indices
// is reachable from a legitimate mod < 97, so 200 unambiguously means
// "line contained an invalid byte".
const MOD97 = new Uint8Array(20036);
for (let v = 0; v < 20036; v++) MOD97[v] = v % 97;
for (let v = 2000; v <= 2009; v++) MOD97[v] = 200;
MOD97[10000] = 200;
for (let v = 20010; v <= 20035; v++) MOD97[v] = 200;

function processBuffer(buf) {
  // Local aliases for the lookup tables: measurably faster than repeated
  // module-scope loads in the hot loop.
  const mul = MUL;
  const add = ADD;
  const mod97 = MOD97;
  const lv = LV;
  const dv = DV;
  const n = buf.length;
  let cap = n + 64;
  let out = Buffer.allocUnsafe(cap);
  let o = 0;
  let i = 0;

  while (i < n) {
    const nl = buf.indexOf(10, i);
    let end = nl === -1 ? n : nl;
    if (end > i && buf[end - 1] === 13) end--; // strip CR of CRLF
    let cc0 = 88; // 'X'
    let cc1 = 88;
    let head = 0; // numeric value of the first 4 chars (<= 353599)
    let j = -1; // start of BBAN, -1 until the head is accepted

    if (end - i >= 4) {
      const lv0 = lv[buf[i]];
      const lv1 = lv[buf[i + 1]];
      const dv2 = dv[buf[i + 2]];
      const dv3 = dv[buf[i + 3]];
      if (lv0 < 36 && lv1 < 36 && dv2 < 10 && dv3 < 10) {
        cc0 = buf[i] & 223; // uppercase (letter confirmed)
        cc1 = buf[i + 1] & 223;
        head = ((lv0 * 100 + lv1) * 10 + dv2) * 10 + dv3;
        j = i + 4;
      }
    }
    if (j === -1) {
      // Head is not positional (spaces inside it, short line, or garbage):
      // collect the first 4 non-space characters. The country code is the
      // first two of them when both are letters, else "XX"; a head that
      // is not letter-letter-digit-digit makes the line invalid outright.
      let cnt = 0;
      let lv0 = 255;
      let lv1 = 255;
      let dv2 = 255;
      let dv3 = 255;
      let k = i;
      for (; k < end && cnt < 4; k++) {
        const b = buf[k];
        if (b === 32) continue;
        if (cnt === 0) {
          lv0 = lv[b];
          cc0 = b & 223;
        } else if (cnt === 1) {
          lv1 = lv[b];
          cc1 = b & 223;
        } else if (cnt === 2) dv2 = dv[b];
        else dv3 = dv[b];
        cnt++;
      }
      if (lv0 >= 36 || lv1 >= 36) {
        cc0 = 88;
        cc1 = 88;
      }
      if (cnt === 4 && lv0 < 36 && lv1 < 36 && dv2 < 10 && dv3 < 10) {
        head = ((lv0 * 100 + lv1) * 10 + dv2) * 10 + dv3;
        j = k;
      }
    }

    let valid = 0;
    if (j !== -1) {
      let mod = 0; // BBAN mod 97, built incrementally
      let cnt = 4; // normalized length so far
      for (; j < end; j++) {
        const b = buf[j];
        const mx = mul[b];
        mod = mod97[mod * (mx & 127) + add[b]];
        cnt += mx >> 7;
        if (mod === 200) break; // invalid byte: verdict already known
      }
      if (mod !== 200 && cnt >= 15 && cnt <= 34 && (mod * 27 + head) % 97 === 1) {
        valid = 1;
      }
    }

    if (o + 11 > cap) {
      const grown = Buffer.allocUnsafe(cap * 2 + 64);
      out.copy(grown, 0, 0, o);
      out = grown;
      cap = grown.length;
    }
    out[o++] = cc0;
    out[o++] = cc1;
    out[o++] = 32; // ' '
    if (valid) {
      out[o++] = 86; // V
      out[o++] = 65; // A
      out[o++] = 76; // L
      out[o++] = 73; // I
      out[o++] = 68; // D
    } else {
      out[o++] = 73; // I
      out[o++] = 78; // N
      out[o++] = 86; // V
      out[o++] = 65; // A
      out[o++] = 76; // L
      out[o++] = 73; // I
      out[o++] = 68; // D
    }
    out[o++] = 10; // '\n'
    i = nl === -1 ? n : nl + 1;
  }

  return out.subarray(0, o);
}

function listInputFiles(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.in'))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const files = listInputFiles(inputDir);

if (files.length > 0) {
  mkdirSync(outputDir, { recursive: true });
  for (const name of files) {
    const data = readFileSync(join(inputDir, name));
    writeFileSync(join(outputDir, name.slice(0, -3) + '.out'), processBuffer(data));
  }
} else {
  process.stdout.write(processBuffer(readFileSync(0)));
}
