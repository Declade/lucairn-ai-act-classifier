// scripts/article-5-recall.ts — Article 5 recall dev set (v0.4.1).
//
// CLI:
//   pnpm accuracy:article-5 [--verbose] [--json]
//
// Loads every JSON fixture under test/fixtures/use-cases/article-5-recall/
// (same shape as the accuracy corpus: id, lang, input, expected.*, bucket,
// source_url; plus `letter` = the Article 5(1) letter the case is about) and
// runs each through `classify(input, { lang })` in deterministic mode.
//
// Per letter it reports:
//   - positives caught: expected PROHIBITED and the classifier returns
//     PROHIBITED with exactly the expected letter(s);
//   - negatives wrongly prohibited: expected NOT prohibited (lawful lookalike
//     or statutory exception) and the classifier returns PROHIBITED.
//
// Kept SEPARATE from `pnpm accuracy` on purpose: the 71-fixture headline
// accuracy (published on the tool page) stays comparable release to release,
// and the LLM-mode cost cap (75 fixtures) is not touched. The vitest spec
// test/rules/article-5-recall.spec.ts gates every case in CI.
//
// Exit code: 0 every case passes · 1 any case fails · 2 fixture error.

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve as pathResolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { classify } from '../src/classify.js';

export type Letter = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
export const LETTERS: readonly Letter[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

export interface RecallFixture {
  id: string;
  lang: 'en' | 'de';
  input: string;
  letter: Letter;
  expected: {
    article_5_prohibited: boolean;
    article_5_letters: string[];
    annex_iii_high_risk?: boolean;
    notes: string;
  };
  bucket?: string;
  source_url?: string;
}

export interface RecallCaseResult {
  id: string;
  letter: Letter;
  lang: 'en' | 'de';
  positive: boolean;
  pass: boolean;
  actual_prohibited: boolean;
  actual_letters: string[];
  actual_high_risk: boolean;
}

export interface RecallLetterRow {
  letter: Letter;
  positives: number;
  positives_caught: number;
  negatives: number;
  negatives_wrongly_prohibited: number;
}

export interface RecallReport {
  cases: RecallCaseResult[];
  per_letter: RecallLetterRow[];
  positives: number;
  positives_caught: number;
  negatives: number;
  negatives_wrongly_prohibited: number;
  failed: string[];
}

function repoRoot(): string {
  return pathResolve(dirname(fileURLToPath(import.meta.url)), '..');
}

export function loadRecallFixtures(): RecallFixture[] {
  const dir = join(repoRoot(), 'test', 'fixtures', 'use-cases', 'article-5-recall');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as RecallFixture);
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((v, i) => v === y[i]);
}

export async function runArticle5Recall(): Promise<RecallReport> {
  const fixtures = loadRecallFixtures();
  const cases: RecallCaseResult[] = [];
  for (const fx of fixtures) {
    const r = await classify(fx.input, { lang: fx.lang });
    const letters = r.article_5.hits.map((h) => h.letter as string);
    let pass =
      r.article_5.prohibited === fx.expected.article_5_prohibited &&
      sameSet(letters, fx.expected.article_5_letters);
    if (fx.expected.annex_iii_high_risk !== undefined) {
      pass = pass && r.annex_iii.high_risk === fx.expected.annex_iii_high_risk;
    }
    cases.push({
      id: fx.id,
      letter: fx.letter,
      lang: fx.lang,
      positive: fx.expected.article_5_prohibited,
      pass,
      actual_prohibited: r.article_5.prohibited,
      actual_letters: letters,
      actual_high_risk: r.annex_iii.high_risk,
    });
  }
  const per_letter: RecallLetterRow[] = LETTERS.map((letter) => {
    const mine = cases.filter((c) => c.letter === letter);
    const pos = mine.filter((c) => c.positive);
    const neg = mine.filter((c) => !c.positive);
    return {
      letter,
      positives: pos.length,
      positives_caught: pos.filter((c) => c.pass).length,
      negatives: neg.length,
      negatives_wrongly_prohibited: neg.filter((c) => c.actual_prohibited).length,
    };
  });
  const sum = (k: keyof Omit<RecallLetterRow, 'letter'>): number =>
    per_letter.reduce((acc, row) => acc + row[k], 0);
  return {
    cases,
    per_letter,
    positives: sum('positives'),
    positives_caught: sum('positives_caught'),
    negatives: sum('negatives'),
    negatives_wrongly_prohibited: sum('negatives_wrongly_prohibited'),
    failed: cases.filter((c) => !c.pass).map((c) => c.id),
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const verbose = argv.includes('--verbose');
  const json = argv.includes('--json');
  const report = await runArticle5Recall();
  if (report.cases.length === 0) {
    process.stderr.write('article-5-recall: no fixtures found.\n');
    process.exit(2);
  }
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write('letter  positives caught  negatives wrongly prohibited\n');
    for (const row of report.per_letter) {
      process.stdout.write(
        `(${row.letter})     ${String(row.positives_caught).padStart(2)} / ${String(row.positives).padEnd(2)}          ${String(row.negatives_wrongly_prohibited).padStart(2)} / ${row.negatives}\n`,
      );
    }
    process.stdout.write(
      `total   ${report.positives_caught} / ${report.positives}         ${report.negatives_wrongly_prohibited} / ${report.negatives}\n`,
    );
    if (verbose) {
      for (const c of report.cases.filter((x) => !x.pass)) {
        process.stdout.write(
          `FAIL ${c.id}: prohibited=${c.actual_prohibited} letters=[${c.actual_letters.join(',')}] high_risk=${c.actual_high_risk}\n`,
        );
      }
    }
  }
  process.exit(report.failed.length === 0 ? 0 : 1);
}

const invokedDirectly =
  process.argv[1] !== undefined && pathResolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  void main();
}
