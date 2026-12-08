// v0.4.1 — Article 5 recall dev set + context-rule unit tests.
//
// The dev set lives in test/fixtures/use-cases/article-5-recall/ (one JSON per
// case; per letter a–h: 6 EN + 3 DE positives in everyday product language,
// 5–6 lawful lookalikes / statutory exceptions). Every case must pass.
// Reported per letter by `pnpm accuracy:article-5`.

import { describe, it, expect } from 'vitest';
import { classify } from '../../src/classify.js';
import { extractFeatures } from '../../src/extract/keyword.js';
import { classifyArticle5, CONTEXT_RULE_SUFFIX } from '../../src/rules/article-5.js';
import { loadRecallFixtures, runArticle5Recall, LETTERS } from '../../scripts/article-5-recall.js';

describe('Article 5 recall dev set (v0.4.1)', () => {
  const fixtures = loadRecallFixtures();

  it('has at least 5 EN + 2 DE positives and 3 negatives for every letter', () => {
    for (const letter of LETTERS) {
      const mine = fixtures.filter((f) => f.letter === letter);
      const pos = mine.filter((f) => f.expected.article_5_prohibited);
      expect(pos.filter((f) => f.lang === 'en').length).toBeGreaterThanOrEqual(5);
      expect(pos.filter((f) => f.lang === 'de').length).toBeGreaterThanOrEqual(2);
      expect(mine.filter((f) => !f.expected.article_5_prohibited).length).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(fixtures.map((f) => [f.id, f] as const))('%s', async (_id, fx) => {
    const r = await classify(fx.input, { lang: fx.lang });
    expect(r.article_5.prohibited).toBe(fx.expected.article_5_prohibited);
    expect(r.article_5.hits.map((h) => h.letter).sort()).toEqual([...fx.expected.article_5_letters].sort());
    if (fx.expected.annex_iii_high_risk !== undefined) {
      expect(r.annex_iii.high_risk).toBe(fx.expected.annex_iii_high_risk);
    }
  });

  it('per-letter report: every positive caught, no negative prohibited', async () => {
    const report = await runArticle5Recall();
    expect(report.failed).toEqual([]);
    expect(report.negatives_wrongly_prohibited).toBe(0);
    expect(report.positives_caught).toBe(report.positives);
  });
});

describe('Article 5 context rules — behaviour', () => {
  const a5 = (input: string, lang: 'en' | 'de' = 'en') => classifyArticle5(extractFeatures(input, { lang }));

  it('a context hit carries the ".context" category suffix and the input snippets', () => {
    const r = a5('We use AI to infer the emotions of employees from webcam video during work.');
    expect(r.prohibited).toBe(true);
    expect(r.hits).toHaveLength(1);
    expect(r.hits[0]?.letter).toBe('f');
    expect(r.hits[0]?.category_key).toBe(`f_emotion_in_workplace_education${CONTEXT_RULE_SUFFIX}`);
    expect(r.hits[0]?.matched_phrases.length).toBeGreaterThan(0);
  });

  it('a prohibited (f) suppresses the Annex III.1(c) high-risk verdict', async () => {
    const r = await classify('Emotion recognition system used in the workplace to monitor employees.', { lang: 'en' });
    expect(r.article_5.hits.map((h) => h.letter)).toEqual(['f']);
    expect(r.annex_iii.high_risk).toBe(false);
    expect(r.annex_iii.suppressed_by_article_5).toBe(true);
  });

  it('(f) medical/safety carve-out also blocks the context rule', async () => {
    const r = await classify('Emotion recognition in a flight simulator for pilot trainees to detect panic for safety reasons.', { lang: 'en' });
    expect(r.article_5.prohibited).toBe(false);
  });

  it('(f) emotions of customers (not workers) do not trigger the prohibition', () => {
    expect(a5('Our call-center AI detects frustration in the voices of customers calling the hotline.').prohibited).toBe(false);
  });

  it('(h) statutory objectives and post-event use lift the lexicon prohibition', () => {
    expect(a5('Live facial recognition used by police to locate a person suspected of murder, a serious criminal offence.').prohibited).toBe(false);
    expect(a5('Real-time facial recognition by police in a train station, used only for the targeted search for a specific missing child who was abducted.').prohibited).toBe(false);
    // Unchanged: plain live facial recognition still fires (h).
    expect(a5('Police use live facial recognition in public spaces.').hits.map((h) => h.letter)).toEqual(['h']);
  });

  it('(g) labelling/filtering of a lawfully acquired dataset is excluded, also on the lexicon path', () => {
    expect(a5('We label a lawfully acquired face dataset with biometric categorisation to infer race, to audit bias.').prohibited).toBe(false);
    expect(a5('The system performs biometric categorisation to infer race.').hits.map((h) => h.letter)).toEqual(['g']);
  });

  it('(d) objective-facts exception: supporting a human assessment is not prohibited', () => {
    expect(
      a5('The tool supports investigators in assessing a suspect based on objective and verifiable facts, not solely on personality profiling, to predict criminal offences.').prohibited,
    ).toBe(false);
  });

  it('inputs no rule touches keep the v0.4.0 reasoning', () => {
    const r = a5('My cat enjoys naps on the windowsill.');
    expect(r.reasoning).toEqual([
      'No Article 5 prohibited-practice phrases matched in the input. No prohibition triggered.',
    ]);
  });

  it('is deterministic', () => {
    const input = 'Classroom cameras read students facial expressions to measure whether they are bored.';
    expect(a5(input)).toEqual(a5(input));
  });
});
