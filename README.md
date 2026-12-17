[![make.fun · u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/tungviperls-rgb/iban-checksum-validator/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/tungviperls-rgb/iban-checksum-validator/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

# Fastest Bulk IBAN Checksum Validator in Node

Validates bulk IBAN candidates, one per line, and prints `<CC> VALID` or
`<CC> INVALID` for each (`XX INVALID` when a candidate does not start with
two ASCII letters). Spaces are stripped and letters uppercased first; a
candidate is valid iff its normalized length is 15–34, it matches
`/^[A-Z]{2}\d{2}[A-Z0-9]+$/`, and the rearranged number (first 4 characters
moved to the end, A–Z replaced by 10–35) is congruent to 1 mod 97.

The implementation is a single byte-level pass with an incremental mod-97
checksum (no BigInt, no regex, no per-line string allocation), writing output
bytes directly into a preallocated buffer, since fastest total CPU time wins.

## Run

Pipe mode (stdin → stdout):

```sh
printf 'GB82 WEST 1234 5698 7654 32\nDE89 3704 0044 0532 0130 01\n12345\n' | node main.mjs
# GB VALID
# DE INVALID
# XX INVALID
```

File mode: if the input directory (`$MAKEFUN_INPUT_DIR`, default `/input`)
contains `.in` files, each `<id>.in` is validated into `<id>.out` in the
output directory (`$MAKEFUN_OUTPUT_DIR`, default `/output`).

```sh
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.mjs
```

`main.ts` is a one-line shim importing `main.mjs` for Node entrypoint kits.

## Bounty

https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9
