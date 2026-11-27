// diff-speed-01-run-20261126: the program the harness runs (node22).
// It reads every case from /input/cases.json (a JSON array of { id, input }),
// answers each one alone with run() from solve.js, and writes
// /output/answers.json: a JSON array of the answers, one per case and in
// the cases' order. Outside a container MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /input and /output.
//
// V8's incremental marking is switched off before solve.js is imported, so
// all of its work runs under it (the rules let an entry tune V8's flags
// the same way the house baseline does).

import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

setFlagsFromString('--no-incremental-marking');

/** solve.js, imported by its URL (a .js module carries no types) and typed by its contract. */
const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as { run: (input: unknown) => unknown };

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The output directory itself is never removed (the grader mounts it);
// only its children are cleared, so a stale answers.json cannot survive.
mkdirSync(OUTPUT_DIR, { recursive: true });
for (const child of readdirSync(OUTPUT_DIR)) rmSync(join(OUTPUT_DIR, child), { recursive: true, force: true });

const cases = JSON.parse(readFileSync(join(INPUT_DIR, 'cases.json'), 'utf8')) as { id: string; input: unknown }[];
const answers: unknown[] = [];
for (const c of cases) {
  const answer = run(c.input);
  if (typeof answer !== 'string') throw new Error(`diff-speed: case ${c.id} answered with no patch string`);
  answers.push(answer);
}
writeFileSync(join(OUTPUT_DIR, 'answers.json'), JSON.stringify(answers));
