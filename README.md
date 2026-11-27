# diff-speed — a faster drop-in for makefun-diff 1.0.0

[![diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/kongkong070/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/kongkong070/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in replacement for makefun-diff 1.0.0: `solve.js` answers every
case with a patch **byte-identical** to the reference, and `main.ts` (the
program the harness runs) answers every case in `/input/cases.json` with it
and writes `/output/answers.json`.

## How it is faster

The reference walks Myers's greedy search with one array of paths per
diagonal and a fresh array per edit distance. This entry keeps the exact
same search — same tie-break (a deletion wins when deletion and insertion
reach the same point), same furthest-reaching rule, same patch layout —
but makes each step cheap:

- **Lines are interned to integer ids** (two maps, so a line with a
  trailing newline is a different line from the same text without one),
  so the search compares integers, never strings.
- **One flat typed array holds every V row** (row `d` starts at `d*d`),
  16-bit while the old text fits, instead of an array of arrays; a dead
  sentinel larger than any real position makes the validity checks single
  comparisons.
- **The backtrack replays the forward pass's own choice** at each step and
  takes the snake length from the chosen candidate's position, instead of
  walking lines back by comparison (repeated lines can make that walk step
  past the snake's start).
- **The patch is assembled by pushing op and line as separate array
  elements**, never concatenating per line; the hunk layout (3 kept lines
  of context, runs at most 6 kept lines apart sharing a hunk, `%` after a
  line with no newline) follows the reference exactly.

## Measured on the kit's practice set (4 cases, ~21k–31k lines each)

| | solve.js, 4 cases (median of 5 runs) | main.ts end-to-end (wall) |
|---|---|---|
| house baseline | 1852 ms | ~2210 ms |
| this entry | 606 ms | ~1030 ms |

All 4 answers match `practice/reference/expected.json` exactly, and two
local runs write byte-identical `answers.json`. Verified with the kit's own
`grade-local` (process driver): 4/4 cases passed, `l1.reproduced: true`.

## Files

- `solve.js` — dependency-free ES module; `run({ old, new })` returns the
  patch string.
- `main.ts` — reads `/input/cases.json`, answers each case with `run`,
  writes `/output/answers.json`. It clears only the output directory's
  children (never the directory itself) and switches V8's incremental
  marking off before importing `solve.js`, as the house baseline does.
