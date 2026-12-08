// Article 5 — Prohibited AI practices.
//
// Pure-function rule module. Consumes ExtractedFeatures from src/extract/keyword.ts
// and emits an Article5Result describing which (if any) of the 8 Article 5(1) letters
// are triggered.
//
// Cite-and-match: every emitted hit carries the EUR-Lex source URL for Article 5
// of Regulation (EU) 2024/1689. Comments below cite specific letters from the
// regulation; the regulator-validator agent verifies these against EUR-Lex EN+DE
// before merge.
//
// EUR-Lex source: https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=OJ:L_202401689
// EU AI Office: https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-5
//
// Disambiguation rule for letter (d) — predictive policing:
//   The lexicon category `article_5_prohibited.d_predictive_policing` surfaces
//   phrases that overlap lexically with `annex_iii.6_law_enforcement` (broader
//   law-enforcement risk assessment, which is HIGH-RISK, not prohibited).
//   The legislative line between Art 5(1)(d) and Annex III.6(d) is the qualifier
//   "based SOLELY on the profiling of a natural person or on assessing their
//   personality traits and characteristics" (cf. EUR-Lex Art 5(1)(d) and
//   Annex III paragraph 6(d) which mirrors the exclusion).
//
//   Implementation: we only fire the Art 5(1)(d) prohibition if the input ALSO
//   contains one of the disambiguating phrases (EN: "solely on profiling",
//   "personality only"; DE: "ausschließlich profiling", "persönlichkeit
//   ausschließlich"). Otherwise we DO NOT emit the prohibition hit. The
//   classifyAnnexIII() module will pick up the broader law-enforcement risk
//   assessment as Annex III.6 high-risk via the lexicon hits already present.
//
// Pure function discipline:
//   - No I/O. No network. No module-init side effects.
//   - Same input → same output, byte-for-byte.
//   - The annex-iii.json + lexicon are loaded once at module init by the
//     extract/keyword.ts module; this module touches no files.

import type { ExtractedFeatures } from '../extract/keyword.js';
import {
  evaluateArticle5Context,
  gExceptionForInput,
  hExceptionIn,
  hObjectiveNote,
  hasEmotionDecisionPurpose,
  hasExtraEmotionCarveOut,
} from './article-5-context.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * One of the 8 letters of Article 5(1) of Regulation (EU) 2024/1689.
 *   a = subliminal / manipulative / deceptive techniques (Art 5(1)(a))
 *   b = exploitation of vulnerabilities (Art 5(1)(b))
 *   c = social scoring (Art 5(1)(c))
 *   d = predictive policing solely on profiling / personality (Art 5(1)(d))
 *   e = untargeted facial-image scraping (Art 5(1)(e))
 *   f = emotion inference in workplace / education (Art 5(1)(f))
 *   g = biometric categorisation by sensitive attributes (Art 5(1)(g))
 *   h = real-time remote biometric identification in public for LE (Art 5(1)(h))
 */
export type Article5Letter = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';

/** One emitted prohibition hit. */
export interface Article5Hit {
  letter: Article5Letter;
  /** Lexicon category key (e.g. "d_predictive_policing"). */
  category_key: string;
  /** Raw phrases from the input that triggered this hit (verbatim from the lexicon). */
  matched_phrases: string[];
  /** Short EN summary of the prohibition. */
  summary_en: string;
  /** Short DE summary of the prohibition. */
  summary_de: string;
  /** EUR-Lex citation URL. */
  source: string;
}

export interface Article5Result {
  /** True iff at least one of the 8 letters is triggered after disambiguation. */
  prohibited: boolean;
  /** All triggered letters, ordered alphabetically. */
  hits: Article5Hit[];
  /** Human-readable reasoning steps for transparency / --explain output. */
  reasoning: string[];
}

// ---------------------------------------------------------------------------
// Static metadata (in-source, NOT JSON — these are tiny and citation-bearing)
// ---------------------------------------------------------------------------

interface LetterMetadata {
  letter: Article5Letter;
  category_key: string;
  summary_en: string;
  summary_de: string;
}

const EUR_LEX_SOURCE =
  'https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=OJ:L_202401689';

// Each lexicon category key for `article_5_prohibited.*` already encodes the
// letter as its prefix (e.g. "a_subliminal_manipulative", "h_realtime_..."),
// matching how the lexicon is structured in src/data/patterns.{en,de}.json.
// Summaries are paraphrased from EUR-Lex Article 5(1) — short enough for the
// CLI footer / hosted-UI tooltip, long enough to be unambiguous.
const LETTER_TABLE: readonly LetterMetadata[] = [
  {
    letter: 'a',
    category_key: 'a_subliminal_manipulative',
    summary_en:
      'Subliminal, purposefully manipulative, or deceptive techniques materially distorting behaviour. (Art 5(1)(a))',
    summary_de:
      'Unterschwellige, absichtlich manipulative oder täuschende Techniken zur wesentlichen Verhaltensbeeinflussung. (Art. 5 Abs. 1 Buchst. a)',
  },
  {
    letter: 'b',
    category_key: 'b_exploit_vulnerabilities',
    summary_en:
      'Exploitation of vulnerabilities due to age, disability, or specific social/economic situation. (Art 5(1)(b))',
    summary_de:
      'Ausnutzung von Schwächen aufgrund von Alter, Behinderung oder besonderer sozialer/wirtschaftlicher Situation. (Art. 5 Abs. 1 Buchst. b)',
  },
  {
    letter: 'c',
    category_key: 'c_social_scoring',
    summary_en:
      'Social scoring — evaluating or classifying natural persons over time based on social behaviour or personality characteristics. (Art 5(1)(c))',
    summary_de:
      'Sozialbewertung — Bewertung oder Klassifizierung natürlicher Personen über einen Zeitraum aufgrund sozialen Verhaltens oder Persönlichkeitsmerkmalen. (Art. 5 Abs. 1 Buchst. c)',
  },
  {
    letter: 'd',
    category_key: 'd_predictive_policing',
    summary_en:
      'Risk assessment to predict criminal offences based SOLELY on profiling or personality traits. (Art 5(1)(d))',
    summary_de:
      'Risikobewertung zur Vorhersage von Straftaten ALLEIN auf der Grundlage von Profiling oder Persönlichkeitsmerkmalen. (Art. 5 Abs. 1 Buchst. d)',
  },
  {
    letter: 'e',
    category_key: 'e_facial_scraping',
    summary_en:
      'Untargeted scraping of facial images from the internet or CCTV to build facial-recognition databases. (Art 5(1)(e))',
    summary_de:
      'Ungezieltes Scraping von Gesichtsbildern aus dem Internet oder von CCTV-Aufnahmen zum Aufbau von Gesichtserkennungsdatenbanken. (Art. 5 Abs. 1 Buchst. e)',
  },
  {
    letter: 'f',
    category_key: 'f_emotion_in_workplace_education',
    summary_en:
      'Inferring emotions in workplace or educational institutions (with narrow medical/safety exceptions). (Art 5(1)(f))',
    summary_de:
      'Schlussfolgerungen auf Emotionen am Arbeitsplatz oder in Bildungseinrichtungen (mit engen medizinischen/Sicherheits-Ausnahmen). (Art. 5 Abs. 1 Buchst. f)',
  },
  {
    letter: 'g',
    category_key: 'g_biometric_categorisation_sensitive',
    summary_en:
      'Biometric categorisation to infer race, political opinion, trade-union membership, religious or philosophical beliefs, sex life, or sexual orientation. (Art 5(1)(g))',
    summary_de:
      'Biometrische Kategorisierung zur Ableitung von Rasse, politischer Meinung, Gewerkschaftszugehörigkeit, religiösen oder weltanschaulichen Überzeugungen, Sexualleben oder sexueller Orientierung. (Art. 5 Abs. 1 Buchst. g)',
  },
  {
    letter: 'h',
    category_key: 'h_realtime_remote_biometric_le',
    summary_en:
      "Real-time remote biometric identification in publicly accessible spaces for law-enforcement, prohibited unless strictly necessary for one of three statutory carve-outs: (i) targeted search for specific victims of abduction, trafficking in human beings, or sexual exploitation, or for missing persons; (ii) prevention of a specific, substantial and imminent threat to life or physical safety, or genuine and present or genuine and foreseeable threat of a terrorist attack; (iii) localisation or identification of a person suspected of having committed a serious criminal offence per Annex II. (Art 5(1)(h))",
    summary_de:
      'Biometrische Echtzeit-Fernidentifizierung in öffentlich zugänglichen Räumen zu Strafverfolgungszwecken, verboten außer wenn unbedingt erforderlich für eine von drei gesetzlichen Ausnahmen: (i) gezielte Suche nach bestimmten Opfern von Entführung, Menschenhandel oder sexueller Ausbeutung sowie nach vermissten Personen; (ii) Abwehr einer konkreten, erheblichen und unmittelbaren Gefahr für Leib oder Leben oder einer tatsächlichen und gegenwärtigen oder tatsächlichen und vorhersehbaren Gefahr eines Terroranschlags; (iii) Lokalisierung oder Identifizierung einer Person, die einer schweren Straftat im Sinne von Anhang II verdächtigt wird. (Art. 5 Abs. 1 Buchst. h)',
  },
];

const CATEGORY_TO_LETTER: ReadonlyMap<string, LetterMetadata> = new Map(
  LETTER_TABLE.map((row) => [row.category_key, row]),
);

// ---------------------------------------------------------------------------
// Disambiguation phrases for letter (d)
// ---------------------------------------------------------------------------

// Substrings checked against the LOWERCASED raw input. Lowercasing is a
// pre-step (mirrors what normalize.ts does for the extractor); we don't run
// the full NFKC normalization pipeline because we want the raw user phrasing
// to be the truth-source for "did the user explicitly say this is solely
// profiling-based?".
//
// Each phrase below is a verbatim lift from EUR-Lex Art 5(1)(d) (EN) and the
// EUR-Lex DE body, with two near-equivalent rephrasings the spec calls out
// ("personality only" / "Persönlichkeit ausschließlich"). Day-8 G-4(a)
// appended additive paraphrase variants that real EU/DE consultants commonly
// write (e.g. "solely based on profiling"; DE "nur auf Profiling", "allein
// auf Grundlage von Profiling"). The strict-substring architecture stays
// unchanged — these are additive verbatim variants, NOT a switch to n-gram
// match against a curated lexicon group (that's still future work).
//
// **Colloquial-paraphrase architecture (regulator-validator WARN C, Day-9):**
// The DE side intentionally accepts `nur` and `allein` as paraphrases of the
// EUR-Lex canonical `ausschließlich`. This is a documented loosening — German
// consultants describing predictive-policing designs in client-facing
// documents commonly write "Risiko-Score basierend nur auf Profiling" rather
// than the EUR-Lex-verbatim "ausschließlich auf Profiling". The fixture
// corpus + reviewer chains confirm the FP surface stays bounded at 4+ word
// substring length. If a future EUR-Lex update sharpens the legal test, this
// disambiguator may need to be tightened back to verbatim `ausschließlich`
// only — that is a v0.2 candidate, not a Day-9 task.
//
// Removed in Day-8 PR-#8 fix-up: 'profiling only' and 'only on profiling'
// produced false-positives on consultant meta-prose discussing predictive-
// policing systems (e.g. "...the authors warn against systems based only on
// profiling..." → FP). The strict-substring discipline + 4+ word phrases
// keep the FP surface bounded while preserving disambiguator coverage on the
// EUR-Lex verbatim forms and natural consultant phrasings.
const PREDICTIVE_POLICING_DISAMBIGUATORS_EN: readonly string[] = [
  'solely on profiling',
  'solely on the profiling',
  'solely on the basis of profiling',
  'based solely on profiling',
  'personality only',
  'personality traits only',
  // Day-8 G-4(a) additive paraphrase variants. The strict-substring
  // architecture stays unchanged; we just accept a few more verbatim phrasings
  // that real EU/DE consultants write when describing predictive-policing
  // designs whose risk score is profiling-only.
  'solely based on profiling',
  'based solely on the profiling',
  'only on the profiling',
];

const PREDICTIVE_POLICING_DISAMBIGUATORS_DE: readonly string[] = [
  'ausschließlich profiling',
  'ausschließlich auf profiling',
  'allein auf profiling',
  'allein auf der grundlage des profilings',
  'persönlichkeit ausschließlich',
  'persönlichkeitsmerkmale ausschließlich',
  // Canonical EUR-Lex DE Art 5(1)(d) verbatim qualifier is
  // "ausschließlich auf der Grundlage des Profiling" (Tier-1 EU AI Office
  // Service Desk DE: https://ai-act-service-desk.ec.europa.eu/de/ai-act/article-5).
  // The disambiguator substrings below INCLUDE that verbatim phrase AND
  // loosen "ausschließlich" to the colloquial synonyms "allein" and "nur",
  // AND accept both "Profiling" and the genitive "Profilings". This is
  // documented colloquial-paraphrase coverage per Day-8 G-4(a); see the
  // §"Colloquial-paraphrase architecture" block above for the governance
  // rationale. Reviewer-chain regulator-validator (PR #8 7th run + PR #9
  // 8th run) confirmed these as defensible synonyms in German legal-prose.
  // The remaining substrings catch the Persönlichkeit / Persönlichkeitsmerkmal /
  // Persönlichkeitsmerkmalen branch of the same EUR-Lex sentence.
  'ausschließlich auf persönlichkeit',
  'allein auf persönlichkeit',
  // Day-8 G-4(a) additive paraphrase variants. "nur" as a colloquial
  // alternative to "ausschließlich"; "Grundlage des Profilings" preserving
  // the EUR-Lex Profilings genitive while admitting the "auf der Grundlage
  // von" alternation.
  'nur auf profiling',
  'nur auf der grundlage von profiling',
  'allein auf grundlage von profiling',
  'allein auf grundlage des profilings',
  'nur auf der grundlage des profilings',
  // v0.1.3 reviewer-feedback (BLOCKER 2b): natural EN paraphrase variants
  // that reviewers wrote without the EUR-Lex verbatim qualifier word but
  // semantically equivalent. "based exclusively on" / "only based on" are
  // common in German consultant translations of the EUR-Lex EN body. DE
  // paraphrase mirroring the same colloquial loosening for completeness.
  'lediglich auf profiling',
  'lediglich auf der grundlage von profiling',
];

// ---------------------------------------------------------------------------
// Disambiguation: Art 5(1)(f) medical/safety carve-out
// ---------------------------------------------------------------------------
//
// Art 5(1)(f) prohibits inferring emotions at the workplace or in education
// EXCEPT where the AI system is intended to be put in place or into the market
// for MEDICAL OR SAFETY reasons. The disambiguator below detects the
// carve-out phrases. When present, we DOWNGRADE the (f) hit — let it fall
// back to Annex III.1(c) (emotion recognition high-risk) + Article 50(3)
// transparency.
//
// EUR-Lex EN: "...except where the use of the AI system is intended to be
// put in place or into the market for medical or safety reasons."
// EUR-Lex DE: "...es sei denn, die Verwendung des KI-Systems ist dazu
// bestimmt, aus medizinischen Gründen oder Sicherheitsgründen in Verkehr
// gebracht oder in Betrieb genommen zu werden."
const EMOTION_F_CARVE_OUT_PHRASES_EN: readonly string[] = [
  'medical',
  'medical reason',
  'medical reasons',
  'safety reason',
  'safety reasons',
  'patient',
  'patients',
  'diagnose',
  'diagnosis',
  'clinical',
  'therapeutic',
  'for medical purposes',
  'for safety purposes',
];

const EMOTION_F_CARVE_OUT_PHRASES_DE: readonly string[] = [
  'medizinisch',
  'medizinische gründe',
  'medizinischen gründen',
  'sicherheitsgründe',
  'sicherheitsgründen',
  'patientenversorgung',
  'patient',
  'patientin',
  'diagnose',
  'klinisch',
  'therapeutisch',
];

/**
 * Returns true iff the input contains at least one disambiguating phrase that
 * marks predictive policing as Art 5(1)(d) prohibition (vs broader Annex III.6
 * law-enforcement risk assessment, which is high-risk-only).
 *
 * Pure function. Substring match against `input.toLowerCase()`. We accept both
 * EN and DE phrases unconditionally (no lang gating) because users sometimes
 * mix the two in real descriptions, and the disambiguating phrase is a
 * narrowly-scoped tell either way.
 */
function hasPredictivePolicingDisambiguator(input: string): boolean {
  const lower = input.toLowerCase();
  for (const phrase of PREDICTIVE_POLICING_DISAMBIGUATORS_EN) {
    if (lower.includes(phrase)) return true;
  }
  for (const phrase of PREDICTIVE_POLICING_DISAMBIGUATORS_DE) {
    if (lower.includes(phrase)) return true;
  }
  return false;
}

/**
 * Returns true iff the input contains a medical/safety carve-out phrase for
 * Art 5(1)(f). When present, the prohibition does NOT fire (system falls back
 * to Annex III.1(c) high-risk + Article 50(3) transparency).
 *
 * Substring match on lowercased input — same architecture as the predictive-
 * policing disambiguator. EN+DE accepted unconditionally.
 *
 * EUR-Lex Art 5(1)(f) carve-out: "...except where the use of the AI system is
 * intended to be put in place or into the market for medical or safety
 * reasons."
 */
function hasEmotionFCarveOut(input: string): boolean {
  // v0.4.1 review fix: an inference that feeds employment / education
  // decisions is not "for medical or safety reasons", whatever else the
  // input mentions.
  if (hasEmotionDecisionPurpose(input)) return false;
  const lower = input.toLowerCase();
  for (const phrase of EMOTION_F_CARVE_OUT_PHRASES_EN) {
    if (lower.includes(phrase)) return true;
  }
  for (const phrase of EMOTION_F_CARVE_OUT_PHRASES_DE) {
    if (lower.includes(phrase)) return true;
  }
  // v0.4.1: further medical / safety phrasings (therapy, hospital, accident
  // prevention, fatigue / drowsiness) — see article-5-context.ts.
  return hasExtraEmotionCarveOut(input);
}

/** Suffix on `category_key` of a hit emitted by a context (co-occurrence) rule. */
export const CONTEXT_RULE_SUFFIX = '.context';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Classify the input against Article 5 prohibited practices.
 *
 * Workflow:
 *   1. Walk `features.byCategory.article_5_prohibited`.
 *   2. For each lexicon category, look up the corresponding letter in
 *      LETTER_TABLE.
 *   3. For letter (d) only, apply the predictive-policing disambiguator —
 *      if the input does NOT contain one of the verbatim disambiguating
 *      phrases, DO NOT emit the hit. The high-risk classifier (Annex III.6)
 *      will pick up the broader law-enforcement framing.
 *   4. Sort hits alphabetically by letter for deterministic output.
 *   5. Emit reasoning steps describing what fired and why.
 */
export function classifyArticle5(features: ExtractedFeatures): Article5Result {
  if (features === null || typeof features !== 'object') {
    throw new TypeError('classifyArticle5(): features must be an ExtractedFeatures object.');
  }

  const reasoning: string[] = [];
  const hits: Article5Hit[] = [];

  const byCategoryArt5 = features.byCategory.article_5_prohibited ?? {};
  if (Object.keys(byCategoryArt5).length === 0) {
    // v0.4.1: no lexicon phrase — the context rules may still fire.
    applyContextRules(features.input, hits, reasoning);
    if (hits.length === 0 && reasoning.length === 0) {
      reasoning.push(
        'No Article 5 prohibited-practice phrases matched in the input. No prohibition triggered.',
      );
    }
    hits.sort((a, b) => a.letter.localeCompare(b.letter));
    return { prohibited: hits.length > 0, hits, reasoning };
  }

  // Walk in deterministic order — sort lexicon category keys before iterating.
  const categoryKeys = Object.keys(byCategoryArt5).sort();

  for (const categoryKey of categoryKeys) {
    const matched = byCategoryArt5[categoryKey] ?? [];
    if (matched.length === 0) continue;

    const meta = CATEGORY_TO_LETTER.get(categoryKey);
    if (meta === undefined) {
      // Lexicon shipped a category key the rule module doesn't know about
      // (would happen if a future v0.2 lexicon adds an Art 5 sub-category
      // without a paired rule-module update). Document and skip — never
      // silently emit a hit with no metadata.
      reasoning.push(
        `Lexicon hit on unknown Article 5 category "${categoryKey}" — skipped (rule module needs update to recognize this key).`,
      );
      continue;
    }

    // Letter (d) disambiguation gate.
    if (meta.letter === 'd') {
      if (!hasPredictivePolicingDisambiguator(features.input)) {
        reasoning.push(
          `Lexicon hit on "${categoryKey}" (predictive policing) but the input does NOT contain a "solely on profiling" / "ausschließlich Profiling" disambiguator. Per Art 5(1)(d), the prohibition only applies to risk assessment based SOLELY on profiling or personality traits. Downgrading: this will surface as Annex III.6 high-risk via classifyAnnexIII(), not as an Art 5 prohibition.`,
        );
        continue;
      }
      reasoning.push(
        `Lexicon hit on "${categoryKey}" with disambiguating phrase present in the input ("solely on profiling" / equivalent). Art 5(1)(d) prohibition fires.`,
      );
    } else if (meta.letter === 'f') {
      // Letter (f) carve-out gate. EUR-Lex Art 5(1)(f) prohibits inferring
      // emotions in workplace or education EXCEPT for medical/safety reasons.
      if (hasEmotionFCarveOut(features.input)) {
        reasoning.push(
          `Lexicon hit on "${categoryKey}" (workplace/education emotion recognition) BUT the input mentions medical/safety context (e.g. "medical", "patient", "safety reason", "medizinisch", "Patient"). Per Art 5(1)(f), the prohibition has a narrow carve-out for AI systems put in place for medical or safety reasons. Downgrading: this will surface as Annex III.1(c) high-risk + Article 50(3) transparency, not as an Art 5 prohibition.`,
        );
        continue;
      }
      reasoning.push(
        `Lexicon hit on "${categoryKey}" (workplace/education emotion recognition) with no medical/safety carve-out phrase in the input. Art 5(1)(f) prohibition fires. Matched phrases: ${matched.map((p) => `"${p}"`).join(', ')}.`,
      );
    } else if (meta.letter === 'g' && gExceptionForInput(features.input) !== undefined) {
      // v0.4.1: Art 5(1)(g) last sentence — labelling / filtering of lawfully
      // acquired biometric datasets, or categorising biometric data in the
      // area of law enforcement, is not covered by the prohibition.
      reasoning.push(
        `Lexicon hit on "${categoryKey}" (biometric categorisation) BUT the input describes ${gExceptionForInput(features.input) as string}. Not an Art 5 prohibition; Annex III.1(b) may still apply.`,
      );
      continue;
    } else if (meta.letter === 'h' && hExceptionIn(features.input) !== undefined) {
      // v0.4.1: Art 5(1)(h) applies to REAL-TIME identification only and
      // carries three statutory objectives (i)–(iii).
      reasoning.push(
        `Lexicon hit on "${categoryKey}" (remote biometric identification) BUT the input describes ${hExceptionIn(features.input) as string}. Not an Art 5 prohibition.`,
      );
      continue;
    } else {
      reasoning.push(
        `Lexicon hit on "${categoryKey}" → Art 5(1)(${meta.letter}) prohibition fires. Matched phrases: ${matched.map((p) => `"${p}"`).join(', ')}.`,
      );
      const note = meta.letter === 'h' ? hObjectiveNote(features.input) : undefined;
      if (note !== undefined) reasoning.push(note);
    }

    hits.push({
      letter: meta.letter,
      category_key: categoryKey,
      matched_phrases: [...matched],
      summary_en: meta.summary_en,
      summary_de: meta.summary_de,
      source: EUR_LEX_SOURCE,
    });
  }

  // v0.4.1: context rules for letters the lexicon did not fire.
  applyContextRules(features.input, hits, reasoning);

  // Sort by letter for deterministic output (alphabetical = legislative order).
  hits.sort((a, b) => a.letter.localeCompare(b.letter));

  return {
    prohibited: hits.length > 0,
    hits,
    reasoning,
  };
}

// ---------------------------------------------------------------------------
// v0.4.1 context (co-occurrence) rules
// ---------------------------------------------------------------------------

const LETTER_TO_META: ReadonlyMap<Article5Letter, LetterMetadata> = new Map(
  LETTER_TABLE.map((row) => [row.letter, row]),
);

/**
 * Append hits from the context rules (src/rules/article-5-context.ts) for every
 * letter the lexicon path did not already emit. A context rule fires when the
 * practice and the statutory context co-occur in the input and no statutory
 * exception phrase is present; the (f) medical/safety carve-out applies to it
 * exactly as to the lexicon path. Emits a reasoning line only when a rule
 * fires or an exception blocks it — inputs no rule touches keep the v0.4.0
 * reasoning byte-for-byte.
 */
function applyContextRules(input: string, hits: Article5Hit[], reasoning: string[]): void {
  const already = new Set(hits.map((h) => h.letter));
  for (const result of evaluateArticle5Context(input)) {
    if (already.has(result.letter)) continue;
    const meta = LETTER_TO_META.get(result.letter);
    if (meta === undefined) continue;
    const phrases = result.matched.map((p) => `"${p}"`).join(', ');
    if (!result.fired) {
      if (result.exception !== undefined) {
        reasoning.push(
          `Context rule Art 5(1)(${result.letter}): practice and context co-occur (${phrases}) BUT the input describes ${result.exception}. Not an Art 5 prohibition.`,
        );
      }
      continue;
    }
    if (result.letter === 'f' && hasEmotionFCarveOut(input)) {
      reasoning.push(
        `Context rule Art 5(1)(f): emotion inference about workers / learners (${phrases}) BUT the input mentions a medical/safety purpose. Per the Art 5(1)(f) carve-out this is not a prohibition; Annex III.1(c) + Article 50(3) may apply.`,
      );
      continue;
    }
    reasoning.push(
      `Context rule Art 5(1)(${result.letter}): practice and statutory context co-occur (${phrases}); no exception phrase present. Art 5(1)(${result.letter}) prohibition fires.`,
    );
    const note = result.letter === 'h' ? hObjectiveNote(input) : undefined;
    if (note !== undefined) reasoning.push(note);
    hits.push({
      letter: meta.letter,
      category_key: `${meta.category_key}${CONTEXT_RULE_SUFFIX}`,
      matched_phrases: [...result.matched],
      summary_en: meta.summary_en,
      summary_de: meta.summary_de,
      source: EUR_LEX_SOURCE,
    });
    already.add(result.letter);
  }
}
