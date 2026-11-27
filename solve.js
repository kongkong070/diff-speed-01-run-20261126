// diff-speed-01-run-20261126: a faster drop-in for makefun-diff 1.0.0.
//
// The contract: run({ old, new }) returns exactly the string makefun-diff
// 1.0.0's diffPatch returns for the same input, and main.ts answers every
// case with it. The algorithm below is Myers's greedy search with make.fun's
// own tie-break (a deletion wins when deletion and insertion reach the same
// point into the old text), run over line ids instead of line strings, with
// the V arrays kept in one flat Int32Array so no object is allocated per
// diagonal. The patch is then built with the same hunks, context and "%"
// rules the reference states in its header.
//
// Lines: a text is cut after every "\n" (the only separator; a "\r" is part
// of its line); a last line with no "\n" is a line too. Two lines are equal
// only when they are the same code units, newline or its absence included.
// That is why lines with a newline and lines without one are interned in
// two separate maps: the same bare text with and without its "\n" are two
// different lines.

/** Kept, deleted and inserted runs, in patch order. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/**
 * A text's lines as integer ids, interned across both texts so one id
 * means one exact line. `strs[id]` is the line's bare text (without its
 * "\n"); `hasNL[id]` says whether the line ended in one. The two maps
 * keep a line with its newline apart from the same text without one.
 */
function tokenize(text, mapNL, mapNoNL, strs, hasNL) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const n = last + (parts[last] !== '' ? 1 : 0);
  const ids = new Int32Array(n);
  for (let i = 0; i < last; i++) {
    const part = parts[i];
    let id = mapNL.get(part);
    if (id === undefined) {
      id = strs.length;
      mapNL.set(part, id);
      strs.push(part);
      hasNL.push(1);
    }
    ids[i] = id;
  }
  if (parts[last] !== '') {
    const part = parts[last];
    let id = mapNoNL.get(part);
    if (id === undefined) {
      id = strs.length;
      mapNoNL.set(part, id);
      strs.push(part);
      hasNL.push(0);
    }
    ids[last] = id;
  }
  return ids;
}

/**
 * The edit script of a into b as runs [kind, count], by Myers's greedy
 * search with make.fun's tie-break. `a` and `b` are the middle slices
 * (common prefix and suffix already stripped), so their first lines
 * differ and their last lines differ, unless one side is empty.
 *
 * The V arrays live in one flat typed array: row d starts at d*d and holds
 * 2d+1 entries, the post-snake old-line count reached on each diagonal
 * k (index k + d). A row is only needed while the next row is built and
 * again while backtracking, so the rows stay in that one array. The
 * counts are old-line counts (0..n), so a 16-bit array holds them when n
 * fits; the dead sentinel is 0xffff there (0x7fffffff in a 32-bit array),
 * larger than any real x, so the validity checks are single comparisons:
 * a dead diagonal's x is never below n, and its x - k never at or below m.
 * The forward pass chooses, for each diagonal, the candidate further into
 * the old text, and the deletion when both reach one point; a candidate
 * that would move past either text's end is no candidate. The backtrack
 * replays the same choice from the end, so it recovers the same script.
 */
function myersRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  // One flat V store, grown by doubling as d grows.
  const use16 = n <= 65000;
  const DEAD = use16 ? 0xffff : 0x7fffffff;
  let cap = 256;
  let V = use16 ? new Uint16Array(cap * cap) : new Int32Array(cap * cap);
  const grow = (need) => {
    if (need < cap) return;
    let next = cap;
    while (next <= need) next *= 2;
    const bigger = use16 ? new Uint16Array(next * next) : new Int32Array(next * next);
    bigger.set(V);
    V = bigger;
    cap = next;
  };
  // d = 0: the opening snake on diagonal 0.
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  V[0] = x;
  if (x === n && y === m) return [[KEEP, n]];
  let D = -1;
  let K = 0;
  for (let d = 1; d <= n + m; d++) {
    grow(d + 1);
    const vpBase = (d - 1) * (d - 1);
    const vBase = d * d;
    let done = false;
    // Edge diagonal k = d: only a deletion from diagonal d - 1.
    {
      const rem = V[vpBase + 2 * d - 2];
      let xx = rem < n ? rem + 1 : DEAD;
      if (xx !== DEAD) {
        let yy = xx - d;
        while (xx < n && yy < m && a[xx] === b[yy]) {
          xx++;
          yy++;
        }
        V[vBase + 2 * d] = xx;
        if (xx === n && yy === m) {
          D = d;
          K = d;
          done = true;
        }
      } else {
        V[vBase + 2 * d] = DEAD;
      }
    }
    // Edge diagonal k = -d: only an insertion from diagonal -d + 1.
    if (!done) {
      const add = V[vpBase];
      let xx = add + d <= m ? add : DEAD;
      if (xx !== DEAD) {
        let yy = xx + d;
        while (xx < n && yy < m && a[xx] === b[yy]) {
          xx++;
          yy++;
        }
        V[vBase] = xx;
        if (xx === n && yy === m) {
          D = d;
          K = -d;
          done = true;
        }
      } else {
        V[vBase] = DEAD;
      }
    }
    if (!done) {
      for (let k = -d + 2; k <= d - 2; k += 2) {
        const rem = V[vpBase + k + d - 2];
        const add = V[vpBase + k + d];
        const canRem = rem < n;
        const canAdd = add - k <= m;
        if (!canRem && !canAdd) {
          V[vBase + k + d] = DEAD;
          continue;
        }
        const byDel = canRem ? rem + 1 : -2;
        const byIns = canAdd ? add : -2;
        let xx = byDel >= byIns ? rem + 1 : add;
        let yy = xx - k;
        while (xx < n && yy < m && a[xx] === b[yy]) {
          xx++;
          yy++;
        }
        V[vBase + k + d] = xx;
        // Only the final diagonal can reach both ends.
        if (k === n - m && xx === n) {
          D = d;
          K = k;
          done = true;
          break;
        }
      }
    }
    if (done) break;
  }
  if (D < 0) throw new Error('diff-speed: the search ended without reaching both ends');
  // Backtrack from (D, K), replaying the same choice at every step. The
  // snake before each edit is recovered from the candidate the forward
  // pass chose, not by walking lines back: the line before a snake can
  // equal the line before it (repeated lines), so walking back by
  // comparison can step past the snake's start. The candidate's own
  // position is exact: a deletion's pre-snake x is rem + 1, an
  // insertion's is add, and the snake is what is left of V[d][k].
  const ops = [];
  let d = D;
  let k = K;
  x = V[D * D + K + D];
  y = x - K;
  while (d > 0) {
    const vpBase = (d - 1) * (d - 1);
    const rem = k > -d ? V[vpBase + k + d - 2] : DEAD;
    const add = k < d ? V[vpBase + k + d] : DEAD;
    const canRem = rem < n;
    const canAdd = add - k <= m;
    const byDel = canRem ? rem + 1 : -2;
    const byIns = canAdd ? add : -2;
    let xPre;
    if (byDel >= byIns) {
      xPre = rem + 1;
    } else {
      xPre = add;
    }
    const keep = x - xPre;
    if (keep > 0) ops.push([KEEP, keep]);
    if (byDel >= byIns) {
      ops.push([DELETE, 1]);
      y = xPre - k;
      x = xPre - 1;
      k--;
    } else {
      ops.push([INSERT, 1]);
      y = xPre - k - 1;
      x = xPre;
      k++;
    }
    d--;
  }
  if (x > 0) ops.push([KEEP, x]);
  // ops are newest first; reverse them and merge runs of one kind.
  const runs = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const [kind, count] = ops[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/** A line as the patch writes it: op, the line, and "%" on a line of its own when it had no newline. */
function pushWritten(out, op, strs, hasNL, id) {
  out.push(op, strs[id]);
  if (hasNL[id]) out.push('\n');
  else out.push('\n%\n');
}

/** makefun-diff 1.0.0's answer for one case's input { old, new }. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  const mapNL = new Map();
  const mapNoNL = new Map();
  const strs = [];
  const hasNL = [];
  const a = tokenize(input.old, mapNL, mapNoNL, strs, hasNL);
  const b = tokenize(input.new, mapNL, mapNoNL, strs, hasNL);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const mid = myersRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix));
  const runs = [];
  const addRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  };
  addRun(KEEP, prefix);
  for (const [kind, count] of mid) addRun(kind, count);
  addRun(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) pushWritten(out, '=', strs, hasNL, a[at]);
      for (let i = 0; i < c.dels; i++) pushWritten(out, '-', strs, hasNL, a[c.o + i]);
      for (let i = 0; i < c.ins; i++) pushWritten(out, '+', strs, hasNL, b[c.p + i]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) pushWritten(out, '=', strs, hasNL, a[at]);
  }
  return out.join('');
}
