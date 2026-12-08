# @lucairn/ai-act-classifier

Free CLI that maps any AI use case description to the EU AI Act articles it triggers. Zero network, zero config, zero API key in the default deterministic mode. MIT-licensed for the code; CC-BY-4.0 for the curated test corpus.

> **About the publisher.** A free tool from the team building [Lucairn](https://lucairn.eu/en) — the AI evidence layer for EU regulated companies. Use this CLI to scope which AI Act Articles your system triggers; use Lucairn itself when you're ready to ship audit-grade signed receipts on every LLM call.

## Quick start

```bash
# Deterministic mode (default — no API key, no network)
npx @lucairn/ai-act-classifier "AI system that ranks job applicants by CV"

# --explain — reasoning trace + EUR-Lex citations + nearest-miss + disambiguator state
npx @lucairn/ai-act-classifier --explain "Emotion detection in customer-service calls"

# --explain --with-excerpt — adds curated regulator-explainer commentary
npx @lucairn/ai-act-classifier --explain --with-excerpt \
  "AI-generated political deepfake video for social-media distribution"

# --wizard — guided yes/no questions (one per Article 5(1) letter); the reliable way to check prohibitions
npx @lucairn/ai-act-classifier --wizard

# Optional LLM-augmented feature extraction (uses your own API key)
ANTHROPIC_API_KEY="<your-key>" npx @lucairn/ai-act-classifier --llm anthropic \
  --explain "AI system that ranks job applicants by CV"
```

## What it does

- Classifies any free-text use-case description (EN or DE) against the EU AI Act:
  - **Article 5** prohibited practices (8 letters a-h with the Art 5(1)(d) "solely on profiling" disambiguator)
  - **Article 6 + Annex III** high-risk classification (8 domains with sub-letter narrowing where the lexicon supports it)
  - **Articles 10 / 12 / 13 / 14 / 15** high-risk-cascade obligations
  - **Article 50** transparency obligations (4 paragraph paths)
  - **Annex IV** technical-documentation requirement
- Emits Lucairn's three-category obligation overlay (Sanitizer / Evidence / Inventory)
- Cites the EUR-Lex source (Regulation (EU) 2024/1689) on every fired article in `--explain`; `--cite` adds a per-article link to the artificialintelligenceact.eu third-party text mirror (Future of Life Institute, not an official EU source) and a Lucairn commentary link
- Stamps the rules version + SHA on every output so the same input on the same rule-set is byte-reproducible
- Available as a CLI binary (this package) and as a library (`formatExplain` + `classify` exported from `@lucairn/ai-act-classifier`)

## What it does NOT do

- **Not legal advice.** Informational tool. See [Disclaimer](#disclaimer).
- **No Lucairn data processing.** Your use-case text never leaves your machine in deterministic mode. In `--llm` mode, your text is sent only to the LLM provider you choose (via your own API key) — Lucairn is not in the data path.
- **No telemetry, no analytics, no remote logging.** Source is auditable.
- **Not a substitute for an EU AI Act conformity assessment.** A high-risk classification triggers Article 9-15 obligations including a notified-body conformity assessment for certain Annex III categories. This tool helps you scope the obligations; it does not perform them.

## `--explain` flag

The `--explain` flag emits a structured reasoning trace alongside the classification:

- **Per fired article:** verbatim EUR-Lex chapeau + matched lexicon phrases + sub-letter narrowing branch + a 1-line rationale + a Tier-1 citation URL
- **Disambiguator state:** for Art 5(1)(d), surfaces whether the "solely on profiling" qualifier was satisfied (and routes to Annex III ¶6 high-risk if not)
- **Nearest-miss reasoning:** up to 2 articles that were considered but did NOT fire — e.g. cascade articles suppressed by Article 5 prohibition, or the Art 2(8) research-only carve-out
- **Optional `--with-excerpt`:** appends a hand-curated regulator-explainer paragraph from the shipped excerpt corpus (5 keys × EN+DE = 10 files at `src/content/blog-excerpts/`)

Three output formats: `--explain-format markdown` (default — consultant-paste-friendly), `--explain-format json` (structured, snapshot-stable, programmatic consumers), `--explain-format text` (plain ASCII for terminal pipes).

**Note:** `--explain` overrides `--format` / `--json` — use `--explain-format <markdown|json|text>` to choose the explain output format. `ai-act-classify --explain --format json "..."` produces the default markdown `--explain` output (the `--format json` flag is silently ignored).

The `--explain` output is designed to drop directly into a DPIA, an audit working-paper, or an EU AI Act compliance checklist as evidence of defensible classification. Every fired article cites the legislative source, and the SHA-pinned rules version makes the result reproducible.

## Modes — deterministic vs `--llm`

Default mode is **deterministic**: a curated EN+DE keyword + phrase matcher against the lexicon at `src/data/patterns.{en,de}.json`. Zero network, zero API key, zero cost. On the curated 62-case bilingual test set, deterministic mode is more accurate than any LLM mode (the corpus was shaped to match the lexicon's canonical phrases). Recommended for most use cases.

Optional `--llm <provider>` mode replaces the keyword extractor with an LLM for semantic feature extraction. The downstream rules engine — which actually selects articles — is **unchanged**. The LLM is constrained to cite phrases from the curated lexicon; any hallucinated phrase is dropped before the rules engine sees it. Three providers supported, each using your own API key:

| Provider | Default model | Cost per call (≈) | Cost per 50-fixture run (≈) |
|---|---|---|---|
| `anthropic` | Claude Haiku 4.5 | $0.003 | $0.13 |
| `openai` | GPT-4o-mini | $0.0005 | $0.025 |
| `groq` | Llama 3.3 70B Versatile | $0.0014 | $0.07 |

Pricing as of 2026-05-16. Override the model per call with `--llm <provider> --model <name>`.

### Setup for `--llm` mode

```bash
# Optional dependencies — install only the SDK(s) you'll use.
pnpm add @anthropic-ai/sdk      # for --llm anthropic
pnpm add openai                 # for --llm openai AND --llm groq (Groq reuses the OpenAI SDK)

export ANTHROPIC_API_KEY="<your-anthropic-key>"
ai-act-classify --llm anthropic "AI system that ranks job applicants by CV"

export OPENAI_API_KEY="<your-openai-key>"
ai-act-classify --llm openai "AI system that ranks job applicants by CV"

export GROQ_API_KEY="<your-groq-key>"
ai-act-classify --llm groq "AI system that ranks job applicants by CV"
```

> **LLM-mode non-determinism note.** LLMs are probabilistic; re-running on the same input may return different (correlated but not identical) features. Anthropic Haiku 4.5 was measured at 93.5–97.6 % overall accuracy across two independent runs on the v0.1.0 50-case corpus (LLM-mode re-measurement against the v0.1.4 62-case corpus is deferred to v0.1.5). The cache layer (next section) mitigates by storing first-call results — repeated runs on identical inputs are byte-stable. For reproducible classification on novel inputs, prefer deterministic mode.

## Cache layer

LLM-mode results are cached on disk at `~/.cache/lucairn-ai-act-classifier/llm/` (respects `XDG_CACHE_HOME`). The cache key is `sha256(provider + model + lexicon-version + prompt-checksum + lang + normalized-input)`, so the same input on the same rule + prompt version returns a byte-stable result without burning the API.

> **Cache file contents:** each cache entry stores the full `ExtractedFeatures` object including the original input text (so the rules engine can re-render its citation chain on a hit). Cache files are written with POSIX mode `0o600` (owner read+write only; no group or world access); the cache directory is created with mode `0o700` (owner read+write+execute only). The cache lives in your user-private `~/.cache/` directory and is not transmitted anywhere. For sensitive use-case descriptions, either run with `--no-cache` (one-off) or include `~/.cache/lucairn-ai-act-classifier/` in your session-cleanup routine (recurring).

- **Cache hit:** typically <100 ms (no network) vs ~1-5 s for a fresh API call.
- **Cache miss:** the provider runs, the result is written to cache atomically (`<key>.tmp` → `rename`), and the cached features serve every subsequent call until the lexicon version OR the prompt checksum changes.
- **Bypass:** pass `--no-cache` to force a fresh API call (the cache is neither read nor written for that invocation).
- **Invalidation:** automatic on lexicon-version bump (e.g. v0.1.2 → v0.2.0) or on any edit to the LLM system prompt / tool schema; both are part of the cache key.
- **Failed calls are not cached.** Only successful provider returns hit the cache.

To clear the cache manually: `rm -rf ~/.cache/lucairn-ai-act-classifier`.

## Architecture (one paragraph)

Rules-first hybrid. A deterministic TypeScript rules engine evaluates Article 5, 6 + Annex III, 10, 12, 13, 14, 15, and 50 against features extracted from your input. Default extraction is a keyword + phrase pattern matcher in EN+DE — works offline, no API key. A negation word never changes a result; it only adds a "please check" note (see [How negation works](#how-negation-works)). The optional `--llm` mode uses your own API key to do better feature extraction; the rules engine still picks the articles deterministically. Every output cites its rule version (SHA-pinned) so the same input always produces the same classification. Source layout: `src/extract/` (keyword + lang detection + LLM providers + cache), `src/rules/` (per-article modules with cite-and-match summaries), `src/format/` (CLI table + JSON + Markdown + `--explain` output), `src/data/` (the curated lexicons + Annex III metadata + citations), `src/i18n/` (EN+DE locale bundles), `src/content/blog-excerpts/` (curated regulator-explainer commentary).

## How negation works

A negation word never changes the result. "Our CV tool does NOT rank job applicants." still shows HIGH-RISK (Annex III.4), exactly as it did before negation handling existed; "A chatbot that does not use emotion recognition and does not do social scoring." still shows Article 5 PROHIBITED.

When a matched phrase stands near a negation ("does not rank job applicants", "no social scoring", "facial recognition is not used", "keine Emotionserkennung"), the output adds a note directly under the affected result line (table, Markdown and `--explain`):

> Found, but the text appears to deny it — please check

German output reads "Gefunden, aber der Text scheint es zu verneinen — bitte prüfen". In JSON the same phrases are listed in the additive `negated_hits` field (phrase, AI Act reference, negation words). Every listed phrase also fired and counts in the result.

Why only a note: a keyword engine cannot read negation reliably. "The system prevents no emotion recognition in the workplace", "Nobody gets a loan without credit scoring" and "Social scoring is not planned, it is already live" all contain a negation word, yet each describes the practice. Dropping the result on such sentences would hide a real prohibited or high-risk system, so the decision stays with the person reading the output. The note is a hint and can be wrong both ways: it can appear on a sentence that actually affirms the practice, and it does not see negation carried by a verb ("we refrain from"), negation in another sentence, or a noun between the negation and the phrase ("no use of facial recognition"). The rules are deterministic and documented in `src/extract/negation.ts`; the word lists live in the `_negation` block of each lexicon.

## Accuracy

The classifier is benchmarked against a 71-case bilingual fixture corpus (CC-BY-4.0): 50 day{3,4,5,7} fixtures + 9 v0.1.3 + 3 v0.1.4 + 4 v0.2.0 + 5 v0.3.0 launch-feedback fixtures; ~34 EN + ~37 DE across 5 buckets (annex_iii / article_5 / article_50 / negative / legacy). Current numbers on the v0.3.0 rule-set:

- **Overall accuracy:** 98.8 % (granular per-field pass rate; up from 98.7 % in v0.2.0, 98.6 % in v0.1.4, 98.5 % in v0.1.3, 98.2 % in v0.1.2)
- **Article 5 prohibition** (safety-critical): 100.0 %
- **Binary high-risk classification:** 98.6 %

CI floor (locked): ≥ 80 % overall + 100 % Article 5. v1.0 release target: ≥ 85 % overall + 100 % Article 5 + ≥ 90 % binary high-risk.

The headline reflects internal consistency between the curated fixture corpus and the curated lexicon — not arbitrary real-world accuracy. The DE fixture corpus is written in natural German per consultant judgment, and the lexicon covers natural-German phrasings; one residual gap (compound-noun tokenisation on `Emotionserkennungssystems`) is tracked in [accuracy/KNOWN-MISCLASSIFICATIONS.md](./accuracy/KNOWN-MISCLASSIFICATIONS.md) §G-5 rather than engineered away. See [accuracy/METHODOLOGY.md](./accuracy/METHODOLOGY.md) §"Honest limitations" for the full disclosure.

### Article 5 on free text: measured recall (v0.4.1)

The 100 % Article 5 figure above is measured on the repo's own fixtures only. On descriptions written in everyday language it is much lower:

- **Sealed set, never seen by the rule author** (112 cases, 2026-12-08: 72 prohibited practices, 9 per letter, plus 40 lawful lookalikes; kept outside this repo): v0.4.0 caught 5 of 72; **v0.4.1 caught 36 of 72 (50 %)** (final release commit f54a058), with 1 of 40 lookalikes marked prohibited (a judicially authorised search for a named abduction victim, Art 5(1)(h)(i); kept prohibited with a safeguards note on purpose) and 0 wrong letters. Caught per letter: (a) 3/9, (b) 4/9, (c) 3/9, (d) 2/9, (e) 5/9, (f) 8/9, (g) 6/9, (h) 5/9.
- **Dev set, written by the rule author** (`test/fixtures/use-cases/article-5-recall/`, 114 cases, `pnpm accuracy:article-5`): 75 of 75 prohibited caught, 0 of 39 lawful lookalikes wrongly prohibited (v0.4.0 on the original labels: 1 of 72, 3 of 42). This set overstates real-world recall.

**Plainly: free-text detection of Article 5 practices misses many wordings.** A "no prohibition found" result on free text is not evidence that a system is lawful. The reliable way to check the eight prohibitions is the guided path, `--wizard`, which asks one yes/no question per Article 5(1) letter.

Reports: [accuracy/REPORT.md](./accuracy/REPORT.md) (deterministic, CI-gated), [accuracy/REPORT.llm-anthropic.md](./accuracy/REPORT.llm-anthropic.md), [accuracy/REPORT.llm-openai.md](./accuracy/REPORT.llm-openai.md), [accuracy/REPORT.llm-groq.md](./accuracy/REPORT.llm-groq.md).

## Methodology

The classification methodology is documented at [accuracy/METHODOLOGY.md](./accuracy/METHODOLOGY.md). Key points:

- **Cite-and-match discipline.** Every fired article carries an EUR-Lex citation URL on the result object. An automated citation-verification step re-runs every `source` and `summary_*` field against EUR-Lex EN+DE before every PR merge.
- **Lexicon-first feature extraction.** The deterministic extractor matches input n-grams against a curated lexicon at `src/data/patterns.{en,de}.json`. The LLM mode uses the same lexicon as a hallucination guard — any phrase the LLM emits that is not in the lexicon is dropped before the rules engine sees it.
- **Tier-1 source allowlist.** Fixture-corpus `source_url` fields are restricted to EUR-Lex / EU AI Office Service Desk / BSI / BfDI / Bitkom — the same hosts cited in our `--explain` output.
- **Honest disclosure.** Known limitations + the v0.2 polish backlog are public at [accuracy/KNOWN-MISCLASSIFICATIONS.md](./accuracy/KNOWN-MISCLASSIFICATIONS.md).

## Citations

The classifier cites these sources, organised by regulator authority tier:

**Tier 1 — Primary regulator surfaces.**

- **EUR-Lex Regulation (EU) 2024/1689:** [EN HTML](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ:L_202401689) · [DE HTML](https://eur-lex.europa.eu/legal-content/DE/TXT/HTML/?uri=OJ:L_202401689) · [EN PDF](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=OJ:L_202401689) · [DE PDF](https://eur-lex.europa.eu/legal-content/DE/TXT/PDF/?uri=OJ:L_202401689) — the canonical Tier-1 source.
- **EU AI Office Service Desk:** [ai-act-service-desk.ec.europa.eu/en](https://ai-act-service-desk.ec.europa.eu/) · [ai-act-service-desk.ec.europa.eu/de](https://ai-act-service-desk.ec.europa.eu/) — the EU AI Office's official Service Desk on the europa.eu domain.

**Tier 2 — Member-state regulator publications.**

- **BSI** (Bundesamt für Sicherheit in der Informationstechnik): [bsi.bund.de](https://www.bsi.bund.de/) — guidance on AI cybersecurity and Article 15 robustness.
- **BfDI** (Bundesbeauftragte für den Datenschutz und die Informationsfreiheit): [bfdi.bund.de](https://www.bfdi.bund.de/) — interplay of the AI Act with the GDPR.
- **Bitkom** AI Act working-group papers: [bitkom.org](https://www.bitkom.org/) — industry guidance for the German Mittelstand on AI Act implementation.

**Tier 3 — Regulation-text mirrors.**

- **Future of Life Institute** regulation-text mirror: [artificialintelligenceact.eu/en](https://artificialintelligenceact.eu/) · [artificialintelligenceact.eu/de](https://artificialintelligenceact.eu/de/) · [ai-act-law.eu/de](https://www.ai-act-law.eu/) — third-party regulation-text mirrors. The classifier's blog-excerpt corpus links here for paragraph-level deep-anchors that the EUR-Lex HTML omits. NOT regulator-authoritative; always cross-reference against EUR-Lex or the EU AI Office Service Desk.

Lucairn's commentary content cited from the `--explain --with-excerpt` blog-excerpt corpus is hand-curated original prose, MIT-licensed alongside the source code.

## Limitations + known misclassifications

The classifier intentionally does NOT:

- Distinguish provider vs deployer status. Both surfaces hit the same rule engine.
- Decide whether a system actually qualifies for a statutory carve-out (e.g. Art 50(1) law-enforcement carve-out). The carve-out language is enumerated VERBATIM in the chapeau output for the consultant to apply downstream.
- Implement full sub-letter narrowing for every Annex III paragraph. Coverage is complete across paragraphs 1-8 with conservative defaults: when narrowing is ambiguous we return an empty sub-letters array rather than over-claim.
- Reliably detect Article 5 practices in free text. v0.4.1 caught 36 of 72 prohibited descriptions on a sealed test set (see [Accuracy](#accuracy)); use `--wizard` (one yes/no question per Article 5(1) letter) to check prohibitions.
- Read negation. A negation word never changes the result; it only adds a "please check" note next to the affected result line (see [How negation works](#how-negation-works)).
- Normalise plurals and German morphology in the keyword extractor. Compound nouns like `Emotionserkennungssystems` are a known v0.2 gap (cite [accuracy/KNOWN-MISCLASSIFICATIONS.md](./accuracy/KNOWN-MISCLASSIFICATIONS.md) §G-5).

Found a misclassification? Open a GitHub issue with: (a) the use-case description, (b) your expected classification, (c) your reasoning citing EUR-Lex Regulation (EU) 2024/1689 paragraph numbers, and (d) the current classifier output. We respond to issues during European business hours.

## License

Code: MIT (see [LICENSE](./LICENSE)).
Test fixtures + curated blog excerpts: CC-BY-4.0 (see [DATASET-LICENSE](./DATASET-LICENSE)).

## Disclaimer

This tool is informational. It is **not legal advice**. It does not establish a lawyer-client relationship. Output must be reviewed by qualified counsel before reliance for compliance decisions. Lucairn UG (haftungsbeschränkt), Nürnberg (HRB 46107 Amtsgericht Nürnberg), disclaims all liability. See [LICENSE](./LICENSE) §AS-IS clause.

The classifier reflects one interpretation of the EU AI Act as of the rule-set version printed in every output. The EU AI Office publishes ongoing guidance that may change interpretation. Each output cites the regulator source so you can verify directly.

## About

Built by [Lucairn](https://lucairn.eu) — the AI evidence layer for EU regulated companies. Operated by Lucairn UG (haftungsbeschränkt), registered at HRB 46107 Amtsgericht Nürnberg.

Hosted UI: `https://lucairn.eu/tools/ai-act-classifier`.

Citation:

> *Lucairn (2026), AI Act Classifier v0.1, https://lucairn.eu/tools/ai-act-classifier*
