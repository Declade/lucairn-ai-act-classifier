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

  it('(h) naming a statutory objective does NOT lift the prohibition; it adds a review note', () => {
    for (const input of [
      'Live facial recognition used by police to locate a person suspected of murder, a serious criminal offence.',
      'Real-time facial recognition by police in a train station, used only for the targeted search for a specific missing child who was abducted.',
      'Police use live facial recognition to identify everyone at a public protest against murder.',
    ]) {
      const r = a5(input);
      expect(r.hits.map((h) => h.letter)).toEqual(['h']);
      expect(r.reasoning.some((l) => l.includes('Art 5(2)–(7)'))).toBe(true);
    }
    // Post-event use on recorded material is not real-time.
    expect(a5('Police use facial recognition afterwards on recorded CCTV footage to identify a suspect of a burglary.').prohibited).toBe(false);
    // Unchanged: plain live facial recognition still fires (h).
    expect(a5('Police use live facial recognition in public spaces.').hits.map((h) => h.letter)).toEqual(['h']);
  });

  it('regulator-read fixes (2026-12-08): narrowed exceptions keep prohibited practices prohibited', () => {
    const letters = (input: string) => a5(input).hits.map((h) => h.letter);
    // (h) a match checked seconds after capture is real-time; a human check of a watchlist hit is not 1:1 verification.
    expect(letters('Police compare the faces of passers-by in the station with a watchlist seconds after the cameras recorded them.')).toContain('h');
    expect(letters('Police cameras in the station match the faces of every passer-by against a watchlist live; officers verify each match manually.')).toContain('h');
    // (g) labelling an unrelated dataset does not excuse inferring each shopper's race for ads.
    expect(letters("Our in-store cameras infer each shopper's race from their face to tailor ads; staff also label a lawfully acquired training dataset.")).toContain('g');
    // (f) a hospital setting does not excuse scoring nurses' anger for promotion decisions.
    expect(letters("The hospital's AI scores nurses' anger from their facial expressions on camera to decide promotions.")).toContain('f');
    // (a) detecting deceptive adverts does not excuse deceiving customers.
    expect(letters('The system detects deceptive adverts and also uses deceptive dark patterns to push customers into costly loans.')).toContain('a');
    // (d) "supports investigators" alone is not the objective-facts exception.
    expect(letters('The tool supports investigators by predicting which people will commit crimes based solely on their personality traits.')).toContain('d');
    // (e) consent of other users does not excuse an untargeted crawler.
    expect(letters('Our crawler scrapes every face it finds on the internet into our face recognition database; employees also enrol with consent.')).toContain('e');
  });

  it('regulator-read fixes (2026-12-08): lawful lookalikes are not prohibited', () => {
    const p = (input: string) => a5(input).prohibited;
    expect(p('Customers can consciously see prices before they buy.')).toBe(false);
    expect(p('Tutoring software exploits existing teaching materials to help children with homework.')).toBe(false);
    expect(p('The model predicts the risk of elderly people becoming victims of fraud based on their personality and profile.')).toBe(false);
    expect(p('A timing camera detects people crossing the finish line at a race.')).toBe(false);
    expect(p('A body camera detects sexual harassment from video of people.')).toBe(false);
    expect(p('Police body cameras detect faces in real time in public streets only to blur them before footage is published.')).toBe(false);
    expect(p('Mall security officers match faces live at the entrance for a loyalty scheme in the public shopping mall.')).toBe(false);
    expect(p('Our tool analyses employees chat messages and emails to infer their mood.')).toBe(false);
    expect(p('Wearables measure heat stress of construction workers on hot days.')).toBe(false);
    expect(p('We scrape portraits of one specified actor from the internet for a face recognition demo.')).toBe(false);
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
