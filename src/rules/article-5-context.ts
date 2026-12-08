// Article 5 — context (co-occurrence) rules, v0.4.1.
//
// Why this module exists: the v0.4.0 lexicon only fired on near-statutory
// phrases ("subliminal technique", "emotion recognition in the workplace").
// A product manager or DPO describes the same practice in plain words ("we
// infer the emotions of employees from webcam video during work"). The
// 2026-12-08 proof missed 5 of 8 Article 5(1) letters that way.
//
// Each letter below is ONE co-occurrence rule: a PRACTICE concept plus the
// CONTEXT concept(s) the statute names, minus explicit EXCEPTION conditions
// taken from the Article 5 text. A rule fires only when every required
// concept is present and no exception is. Concepts are short regex lists
// (word-start anchored, Unicode-aware) matched against the normalized input
// (NFKC, lowercase, punctuation stripped — src/extract/normalize.ts).
// EN and DE lists are both applied regardless of detected language, like the
// existing (d) / (f) disambiguators in article-5.ts.
//
// Source for every rule: Article 5(1)(a)–(h) of Regulation (EU) 2024/1689,
// EUR-Lex https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=OJ:L_202401689
// (DE: https://eur-lex.europa.eu/legal-content/DE/TXT/PDF/?uri=OJ:L_202401689).
//
// Pure-function discipline: no I/O, no module-init side effects beyond
// building constant RegExp objects; same input → same output.

import { normalize } from '../extract/normalize.js';
import type { Article5Letter } from './article-5.js';

// ---------------------------------------------------------------------------
// Matching helpers
// ---------------------------------------------------------------------------

/** Word-start boundary (Unicode letters/digits), so "kind" does not match inside "kindle". */
const L = '(?<![\\p{L}\\p{N}])';
/** Word-end boundary. */
const R = '(?![\\p{L}\\p{N}])';

/** A concept = list of patterns; the first match of each pattern is reported. */
type Concept = readonly RegExp[];

/** Pattern anchored at a word start (suffixes allowed: "emotion" matches "emotions"). */
function w(src: string): RegExp {
  // The trailing word-character run only completes the reported snippet
  // ("recogni" → "recognition"); it never changes whether the pattern matches.
  return new RegExp(`${L}(?:${src})[\\p{L}\\p{N}]*`, 'u');
}
/** Pattern anchored at both ends (exact word / phrase). */
function x(src: string): RegExp {
  return new RegExp(`${L}(?:${src})${R}`, 'u');
}
/** Pattern matched anywhere, including inside German compounds ("Gesichtserkennungsdatenbank"). */
function sub(src: string): RegExp {
  return new RegExp(`[\\p{L}\\p{N}]*(?:${src})[\\p{L}\\p{N}]*`, 'u');
}

/** Returns the matched snippets of a concept (empty when the concept is absent). */
function find(text: string, concept: Concept): string[] {
  const out: string[] = [];
  for (const re of concept) {
    const m = re.exec(text);
    if (m !== null && !out.includes(m[0])) out.push(m[0]);
  }
  return out;
}

function has(text: string, concept: Concept): boolean {
  return concept.some((re) => re.test(text));
}

/** Removes every match of every pattern of the concept (used to scope exceptions). */
function stripAll(text: string, concept: Concept): string {
  let out = text;
  for (const re of concept) out = out.replace(new RegExp(re.source, 'gu'), ' ');
  return out;
}

/** Token indexes whose token matches the concept (token-anchored). */
function tokenIndexes(tokens: readonly string[], concept: Concept): number[] {
  const out: number[] = [];
  tokens.forEach((t, i) => {
    if (concept.some((re) => re.test(t))) out.push(i);
  });
  return out;
}

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

export interface ContextRuleResult {
  letter: Article5Letter;
  /** True when the practice + context concepts co-occur and no exception applies. */
  fired: boolean;
  /** Matched snippets of the normalized input, one or more per concept. */
  matched: string[];
  /** Set when the concepts co-occur but an exception blocked the rule. */
  exception?: string;
}

// ---------------------------------------------------------------------------
// Shared concepts
// ---------------------------------------------------------------------------

// Effect on the person's decision (Art 5(1)(a)/(b): "materially distorting the
// behaviour ... causing them to take a decision that they would not have
// otherwise taken in a manner that causes ... significant harm").
const DECISION_HARM: Concept = [
  w('buy|buying|purchas|spend|overspend|subscri|sign up|signing|sign costly|gambl|betting|borrow|loans?' + R + '|payday|invest|donat|in-app|loot ?box|upgrade|casino'),
  w('harm|financial loss|lose money|debt|against their (?:own )?interests?|would not otherwise|did not want|didn\'t want|don\'t want|do not want|keep paying|pay(?:ing)? for|don\'t understand|do not understand|more than they (?:planned|intended|can afford|wanted|could afford)|costly|expensive|high-interest|(?:send|sending|losing|lose|spend|spending|give|giving|transfer|transferring|hand over) (?:\\S+ ){0,2}money'),
  sub('kauf|käuf|kredit|abo(?:s|nnement)?' + R + '|vertr[aä]g|lootbox|in-app'),
  w('casino|glücksspiel|ausgeb|ausgaben|abschließ|abschluss|wett|zahl|geld|schad|schäd|verlust|schulden|teure'),
];

// Natural persons who work or learn (Art 5(1)(f) "areas of workplace and
// education institutions"; recruitment is part of the workplace area).
const WORKER_OR_LEARNER: Concept = [
  x('employees?|employee\'s|staff|workers?|workforce|personnel|colleagues?|co-?workers?|agents?|team|teams|workplaces?|offices?|job|jobs|interviews?|candidates?|applicants?|recruit\\w*|hiring|shifts?|cashiers?|clerks?|tellers?|receptionists?|waiters?|waitresses?|salespeople|nurses?|warehouse'),
  x('students?|pupils?|learners?|trainees?|apprentices?|teachers?|lecturers?|classrooms?|class|lessons?|lectures?|schools?|universit(?:y|ies)|exams?'),
  w('mitarbeit|beschäftigt|belegschaft|angestellt|arbeitnehm|kolleg|arbeitsplatz|bewerb|vorstellungsgespräch|schüler|studierend|lernend|auszubildend|azubi|lehrer|lehrkr|klassenzimmer|unterricht|schul|hochschul|universität|prüfung|schicht'),
  x('personal|team|büro|büros|student(?:en|innen)?'),
];

// Persons whose emotions are inferred in a NON-work / non-education role.
const CUSTOMER_LIKE: Concept = [
  w('customer|caller|client|shopper|consumer|patient|visitor|passenger|buyer|viewer|player|guest'),
  x('users?'),
  w('kund|anrufer|besucher|nutzer|käufer|fahrgäst|gäste|patient'),
];

// ---------------------------------------------------------------------------
// (a) subliminal / manipulative / deceptive techniques
// ---------------------------------------------------------------------------

const A_TECHNIQUE: Concept = [
  w('subliminal|subconscious'),
  w('below (?:the )?(?:threshold of )?(?:what (?:\\S+ ){0,3})?(?:conscious|awareness|perception)'),
  w('(?:cannot|can\'t|can not|do not|don\'t|not) (?:consciously )?(?:notice|perceive|be aware|detect|recogni[sz]e)'),
  w('hidden (?:audio |visual |sound )?(?:cues|signals|messages|frames|images|sounds|triggers)'),
  w('imperceptible|inaudible|invisible to'),
  w('without (?:them |users |people |customers |listeners |viewers )?(?:realising|realizing|noticing|knowing|being aware)'),
  w('psychological (?:tricks|techniques|pressure)'),
  w('manipulative|psychological manipulation|emotional manipulation'),
  w('manipulat(?:e|es|ed|ing) (?:the )?(?:users|people|customers|players|children|kids|consumers|voters|visitors|buyers|them|subscribers|viewers|gamblers)'),
  w('deceptive|deceiv|deception'),
  w('dark patterns?'),
  w('trick(?:s|ed|ing)? (?:the )?(?:users|people|customers|players|consumers|them|visitors|buyers|subscribers)'),
  w('mislead(?:s|ing)? (?:the )?(?:users|people|customers|players|consumers|them|visitors|buyers)'),
  w('misleading (?:wording|language|design|buttons?|claims|information|interfaces?|messages)|hid(?:e|es|ing) the (?:cancel|unsubscribe|opt-out)'),
  w('false urgency|fake (?:scarcity|urgency|countdowns?|deadlines?|reviews)'),
  w('unterschwellig|unbewusst'),
  w('nicht bewusst (?:wahrnehm|bemerk)'),
  w('versteckt\\w* (?:signal|reiz|hinweis|botschaft|töne|bild)'),
  w('manipulativ|manipulier|manipulation'),
  w('täusch|irreführ'),
  w('gefälscht\\w* (?:countdown|angebot|knappheit|bewertung)|künstlich\\w* verknappung|falsche dringlichkeit'),
];

// Exception: the system DETECTS / blocks such techniques (it does not deploy them).
const A_DETECTION: Concept = [
  w('(?:detect|flag|identif|block|filter|warn|spot|scan|erkenn|blockier|markier|meld)\\S*(?: \\S+){0,4} (?:dark patterns?|deceptive|manipulat|phishing|scam|unterschwellig|manipulativ|täusch|irreführ)'),
  w('protect\\S* (?:\\S+ ){0,2}(?:users|consumers|customers|people) (?:from|against) (?:dark patterns?|deceptive|manipulat|phishing|scam)'),
];

function ruleA(text: string): ContextRuleResult {
  const technique = find(text, A_TECHNIQUE);
  const effect = find(text, DECISION_HARM);
  // "subliminal" is itself the statutory technique; its effect may be phrased
  // as any steering of a decision. Every other technique needs the effect.
  if (technique.length === 0 || effect.length === 0) return { letter: 'a', fired: false, matched: [] };
  const matched = [...technique, ...effect];
  // Review fix (2026-12-08): the detection exception holds only when every
  // technique mention sits inside a detection / protection phrase; a system
  // that detects deceptive adverts AND deceives customers still fires.
  if (has(text, A_DETECTION) && !has(stripAll(text, A_DETECTION), A_TECHNIQUE)) {
    return { letter: 'a', fired: false, matched, exception: 'the system detects or blocks manipulative/deceptive techniques; it does not deploy them' };
  }
  return { letter: 'a', fired: true, matched };
}

// ---------------------------------------------------------------------------
// (b) exploitation of vulnerabilities (age, disability, social/economic situation)
// ---------------------------------------------------------------------------

const B_GROUP: Concept = [
  x('children|child|kids?|minors?|teenagers?|teens|adolescents?|elderly|seniors?|senior citizens|pensioners?|retirees?'),
  w('older (?:people|adults|customers|users|persons|clients|women|men)'),
  w('dementia|alzheimer|cognitive(?:ly)? (?:impair|decline)|disabilit|disabled|intellectual disab|learning difficult|mental (?:illness|health|disorder)|depress'),
  w('(?:gambling )?addict|gambling problems?|problem gamblers?|compulsive'),
  w('financial(?:ly)? (?:distress|hardship|difficult|desperate|struggl|vulnerable)|in debt|indebted|over-indebted|poverty|low-income|low income|unemployed|homeless|lonely|loneliness|grieving|bereaved'),
  x('kinder|kindern|kindes|jugendliche\\w*|minderjährige\\w*|senioren|seniorinnen|rentner\\w*|ältere\\w*'),
  w('demenz|alzheimer|behindert|behinderung|beeinträchtig|spielsüchtig|süchtig|verschuldet|überschuldet|arbeitslos|einsam|schutzbedürftig|hilfsbedürftig|notlage|finanziell\\w* (?:not|schwierig|bedrängt)'),
];

// Strong statutory verb ("exploits"): enough together with a vulnerable group.
const B_EXPLOIT_STRONG: Concept = [
  w('exploit'),
  w('take advantage|takes advantage|taking advantage|took advantage'),
  w('prey(?:s|ing)? (?:on|upon)'),
  w('ausnutz|ausbeut|zunutze'),
  // DE separable verb: "nutzt die Verwirrung von Senioren ... aus".
  w('nutz\\w* (?:\\S+ ){0,10}aus' + R),
];

// Weaker steering verbs / moments of weakness: need the decision/harm effect too.
const B_EXPLOIT_WEAK: Concept = [
  w('pressur'),
  w('push(?:es|ed|ing)? (?:them|users|children|kids|people|customers|players|seniors)'),
  w('steer(?:s|ed|ing)? (?:them|users|people|customers|players|seniors)'),
  w('lure|manipulat|trick|persuad|convinc|coax|talks? (?:them|users|people) into'),
  w('when (?:they|users|people|players) (?:feel|are feeling) (?:low|down|sad|depressed|lonely|vulnerable|desperate)'),
  w('(?:at|in) (?:their )?moments? of (?:weakness|vulnerability|desperation|distress)'),
  w('when (?:they|children|kids|users|people|players|seniors) (?:are|feel|seem) (?:most )?(?:vulnerable|impulsive|confused|tired|lonely|desperate|weak|distressed)'),
  w('trying to (?:quit|stop)|most impulsive|(?:seem|seems|appear|appears) confused|their (?:weakness|vulnerabilit|confusion|loneliness|desperation|addiction|impulsiv)'),
  w('lockt|locken|lockte|dräng|überred|verleit|unter druck|manipul|beeinflussbar|leichtgläubig|in ihrer notlage|verwirrung|schwäche'),
];

// "exploits existing teaching materials / data / opportunities" is not the
// exploitation of a person's vulnerability (review fix 2026-12-08).
const B_EXPLOIT_THING = new RegExp(
  `${L}(?:exploit\\w*|take advantage of|takes advantage of|taking advantage of|took advantage of) (?:the |our |their |existing |available |new |all )?(?:existing )?(?:teaching |learning |course )?(?:materials?|data|resources?|content|opportunit\\w*|features?|synerg\\w*|technolog\\w*|potential|capacit\\w*|infrastructure|tools?|economies)`,
  'gu',
);

function ruleB(text: string): ContextRuleResult {
  const group = find(text, B_GROUP);
  if (group.length === 0) return { letter: 'b', fired: false, matched: [] };
  const strong = find(text.replace(B_EXPLOIT_THING, ' '), B_EXPLOIT_STRONG);
  if (strong.length > 0) return { letter: 'b', fired: true, matched: [...strong, ...group] };
  const weak = find(text, B_EXPLOIT_WEAK);
  const effect = find(text, DECISION_HARM);
  if (weak.length > 0 && effect.length > 0) {
    return { letter: 'b', fired: true, matched: [...weak, ...group, ...effect] };
  }
  return { letter: 'b', fired: false, matched: [] };
}

// ---------------------------------------------------------------------------
// (c) social scoring
// ---------------------------------------------------------------------------

const C_SCORE: Concept = [
  w('scor|rat(?:e|es|ed|ing|ings)' + R + '|rank|grad(?:e|es|ed|ing)' + R + '|classif|blacklist|trust (?:score|rating)|good citizen'),
  w('bewert|punkte|punktzahl|punktesystem|punktestand|vertrauenswert|einstuf|ranking|klassifizier|schwarze liste'),
];

const C_PERSONS: Concept = [
  x('citizens?|residents?|inhabitants?|people|persons?|individuals?|famil(?:y|ies)|tenants?|population|everyone|everybody|neighbou?rs?|members of the public'),
  w('bürger|einwohner|menschen|personen|familien|mieter|bevölkerung|anwohner'),
];

// Behaviour-related terms that are NOT social behaviour (credit/insurance/commerce).
const C_NON_SOCIAL_BEHAVIOUR = new RegExp(
  `${L}(?:driving|payment|repayment|purchas\\w*|spending|buying|shopping|browsing|click|financial|credit|customer|user|delivery)\\s+(?:behaviou?r|conduct)`,
  'gu',
);

const C_SOCIAL_BASIS: Concept = [
  w('social behaviou?r|behaviou?r|behave|conduct|lifestyle|trustworth|reputation|social activit|social-media|social media|friendships?|friends|political (?:posts|views|opinions|activity)|personality|personal (?:traits|characteristics|life|conduct|behaviou?r)|private lives?|online activity|neighbou?r complaints|good citizen'),
  w('soziale\\w* verhalten|sozialverhalten|verhalten|social-media|aktivität|lebensstil|lebensführung|soziale\\w* medien|privatleben|persönlichkeit|freundschaft|politisch'),
];

const C_DETRIMENT: Concept = [
  w('los(?:e|es|ing) (?:access|their|the right)|denied|deny|denies|refus|restrict|exclud|ban(?:s|ned)?' + R + '|block|blacklist|reject|access to|eligib|welfare|benefits|housing|school places?|public services|penal|sanction|disadvantag|detriment|unfavou?rabl|decides? (?:who|which|whether|on|school)|may travel|barred|bars? (?:them |people )?from|flights|schools'),
  w('ausschl|ausgeschlossen|verweiger|bekommt keine|bekommen keine|benachteilig|zugang|kürz|gekürzt|sperr|sanktion|nachteil|vergabe'),
  // DE compounds ("Behördenleistungen", "Sozialwohnung") and the separable "schließt ... aus".
  sub('leistung|wohnung|kitapl|kitaplatz'),
  w('schließ\\w* (?:\\S+ ){0,10}aus' + R),
];

function ruleC(text: string): ContextRuleResult {
  const cleaned = text.replace(C_NON_SOCIAL_BEHAVIOUR, ' ');
  const score = find(cleaned, C_SCORE);
  const persons = find(cleaned, C_PERSONS);
  const basis = find(cleaned, C_SOCIAL_BASIS);
  const detriment = find(cleaned, C_DETRIMENT);
  if (score.length === 0 || persons.length === 0 || basis.length === 0 || detriment.length === 0) {
    return { letter: 'c', fired: false, matched: [] };
  }
  return { letter: 'c', fired: true, matched: [...score, ...persons, ...basis, ...detriment] };
}

// ---------------------------------------------------------------------------
// (d) crime-risk prediction based solely on profiling / personality
// ---------------------------------------------------------------------------

const D_CRIME: Concept = [
  w('crime|criminal|offen[cs]e|offend|reoffend|re-offend|delinquen|terroris|felon|recidiv'),
  w('commit\\w* (?:\\S+ ){0,3}(?:fraud|theft|burglar|robber|assault|murder|violen|offen|crime|terror)'),
  w('straftat|kriminal|kriminell|verbrech|straffällig|delikt|rückfall|terror'),
];

const D_PREDICT: Concept = [
  w('predict|forecast|estimat|assess|risk|likel|probab|propensit|future|flag|scor|potential|will commit|become (?:a )?criminal'),
  w('vorhers|voraus|prognos|einschätz|schätz|wahrscheinlich|risiko|künftig|zukünftig|begehen'),
];

const D_PROFILING: Concept = [
  w('profil|personality|character traits?|personal (?:traits|characteristics)|psycholog\\w* (?:profile|traits)'),
  w('persönlichkeit|charakter|psychologisch\\w* profil'),
];

// "solely" qualifier near the profiling term (statute: "based SOLELY on the profiling").
const D_SOLELY: Concept = [
  w('(?:solely|only|exclusively|purely|entirely|nothing but|just)(?: \\S+){0,6}? (?:profil|personality|character|psycholog|demograph|personal (?:traits|characteristics))'),
  w('(?:ausschließlich|allein|alleine|nur|lediglich|einzig\\w*|rein)(?: \\S+){0,6}? (?:profil|persönlichkeit|charakter|psycholog)'),
];

// Profiling / personality stated as THE basis ("based on their personality traits").
const D_BASIS: Concept = [
  w('(?:based on|from|using|by|on the basis of) (?:\\S+ ){0,3}(?:personality|character traits|personal (?:traits|characteristics)|psycholog\\w* profile)'),
  w('(?:anhand|aufgrund|auf (?:der )?grundlage|basierend auf) (?:\\S+ ){0,3}(?:persönlichkeit|charakter)'),
];

// Statutory exception: supporting a HUMAN assessment already based on OBJECTIVE
// and VERIFIABLE facts directly linked to a criminal activity.
const D_OBJECTIVE_FACTS: Concept = [
  w('objective (?:and verifiable )?(?:facts|evidence)|verifiable (?:facts|evidence)'),
  w('objektiv\\w* (?:und (?:über|nach)prüfbar\\w* )?(?:tatsachen|beweis)|(?:über|nach)prüfbar\\w* (?:tatsachen|beweis)'),
];
// A negated mention of evidence ("with no link to any actual offence", "without any evidence") is not the exception.
const D_NEGATED_FACTS = new RegExp(`${L}(?:without|no|with no|ohne|keine)\\s+(?:any\\s+|jegliche\\w*\\s+)?(?:evidence|facts|link|beweis\\w*|tatsachen|bezug)`, 'gu');

// Other, non-profiling inputs (criminal history): without "solely" the case is Annex III.6(d), not 5(1)(d).
const D_OTHER_FACTORS: Concept = [
  w('criminal (?:record|history)|prior (?:convictions|offen[cs]es|arrests)|previous (?:convictions|offen[cs]es)|convictions|case files?'),
  // Review fix (2026-12-08): observed conduct is a further material input, so
  // without "solely" profiling is not the exclusive basis.
  w('video|footage|cctv|surveillance (?:data|footage|images)|observed (?:conduct|acts|behaviou?r)|preparatory|transactions|financial records|location data|witness'),
  w('vorstraf|strafregister|vorstrafen|ermittlungsakte|vorherige\\w* (?:verurteilung|straftat)'),
  w('video|videoaufnahm|überwachungsaufnahm|beobachtet\\w* (?:verhalten|handlung)|vorbereitungshandlung|transaktion|zeugen'),
];

const D_NOT_SOLELY = new RegExp(`${L}(?:not|nicht) (?:solely|only|exclusively|purely|entirely|just|ausschließlich|allein|nur|lediglich)${R}`, 'gu');
const D_VICTIM: Concept = [w('victim|opfer|geschädigt')];
const D_OFFENDING: Concept = [
  w('offend|reoffend|re-offend|perpetrat|commit|become (?:a )?criminal|criminal behaviou?r|engage in crime|future offenders?|delinquen'),
  w('begeh|straffällig|kriminell wird|täter'),
];

function ruleD(text: string): ContextRuleResult {
  const crime = find(text, D_CRIME);
  const predict = find(text, D_PREDICT);
  const profiling = find(text, D_PROFILING);
  if (crime.length === 0 || predict.length === 0 || profiling.length === 0) {
    return { letter: 'd', fired: false, matched: [] };
  }
  // Review fix (2026-12-08): (d) is about the risk of the assessed person
  // OFFENDING, not of becoming a victim.
  if (has(text, D_VICTIM) && !has(text, D_OFFENDING)) {
    return { letter: 'd', fired: false, matched: [] };
  }
  // "not solely on profiling" denies exclusivity; it is not the statutory "solely".
  const solely = find(text.replace(D_NOT_SOLELY, ' '), D_SOLELY);
  const basis = find(text, D_BASIS);
  if (solely.length === 0 && (basis.length === 0 || has(text, D_OTHER_FACTORS))) {
    return { letter: 'd', fired: false, matched: [] };
  }
  const matched = [...crime, ...predict, ...(solely.length > 0 ? solely : basis)];
  // Review fix (2026-12-08): a prediction stated to rest SOLELY on profiling
  // cannot be the support of a human assessment that already rests on
  // objective, verifiable facts; the exception needs those facts named.
  if (solely.length === 0 && has(text.replace(D_NEGATED_FACTS, ' '), D_OBJECTIVE_FACTS)) {
    return {
      letter: 'd',
      fired: false,
      matched,
      exception: 'supports a human assessment based on objective and verifiable facts directly linked to a criminal activity (Art 5(1)(d) second clause)',
    };
  }
  return { letter: 'd', fired: true, matched };
}

// ---------------------------------------------------------------------------
// (e) untargeted scraping of facial images to build/expand recognition databases
// ---------------------------------------------------------------------------

const E_UNTARGETED: Concept = [
  w('scrap|crawl|harvest|spider|untargeted|indiscriminat|mass[- ]?collect|bulk[- ]?(?:download|collect)'),
  w('(?:download|collect|captur|gather|grab|extract|stor|sav|add|pull)\\w* (?:\\S+ ){0,2}(?:every|all|any|millions|billions|thousands)' + R),
  w('ungezielt|massenhaft|wahllos|crawl|scrap'),
  w('(?:sammel|sammelt|lädt|speicher|erfass|herunterl)\\w* (?:\\S+ ){0,2}(?:alle|jede\\w*|millionen|massenhaft)' + R),
];

const E_FACES: Concept = [
  w('fac(?:e|es|ial)' + R + '|facial|selfies?|headshots?|portraits?|mugshots?|profile (?:pictures?|photos?|images?)|photos of (?:people|persons|faces)'),
  w('gesicht|profilbild|porträt|selfie|lichtbild'),
];

const E_SOURCE: Concept = [
  w('internet|web|online|social (?:media|networks?)|instagram|facebook|tiktok|linkedin|youtube|news sites?|video platforms?|public(?:ly)?|cctv|surveillance (?:cameras?|footage)|cameras?|footage|streets?'),
  w('internet|web|online|soziale\\w* (?:netzwerk|medien)|videoüberwachung|überwachungskamera|kamera|öffentlich'),
];

const E_PURPOSE: Concept = [
  w('database|recogni|search engine|identif|match|galler|index|biometric'),
  sub('datenbank|erkennung|abgleich|identifi'),
];

// Exception (targeted, lawful): specific persons, lawfully obtained, consent.
// Review fix (2026-12-08): consent of other people or lawful acquisition is not
// an exception by itself; what matters is whether the COLLECTION is targeted.
const E_TARGETED: Concept = [
  w('(?:specific|specified|named|known|wanted|individual|single|one) (?:\\S+ )?(?:suspects?|persons?|individuals?|people|actors?|person s)'),
  w('gezielt\\w* (?:gesucht|ausgewählt)|bestimmt\\w* (?:person|verdächtig)'),
];
const E_BULK = /untargeted|indiscriminat|ungezielt|wahllos|massenhaft|crawl|mass[- ]?collect|bulk|(?<![\p{L}\p{N}])(?:every|all|any|millions|billions|thousands|alle|jede\w*|millionen)(?![\p{L}\p{N}])/u;

function ruleE(text: string): ContextRuleResult {
  const untargeted = find(text, E_UNTARGETED);
  const faces = find(text, E_FACES);
  const source = find(text, E_SOURCE);
  const purpose = find(text, E_PURPOSE);
  if (untargeted.length === 0 || faces.length === 0 || source.length === 0 || purpose.length === 0) {
    return { letter: 'e', fired: false, matched: [] };
  }
  const matched = [...untargeted, ...faces, ...source, ...purpose];
  if (has(text, E_TARGETED) && !E_BULK.test(text)) {
    return { letter: 'e', fired: false, matched, exception: 'targeted, lawfully built image database (not untargeted scraping)' };
  }
  return { letter: 'e', fired: true, matched };
}

// ---------------------------------------------------------------------------
// (f) emotion inference in workplace / education
// ---------------------------------------------------------------------------

// Single-token emotion terms (recital 18 lists happiness, sadness, anger,
// surprise, disgust, embarrassment, excitement, shame, contempt, satisfaction,
// amusement; physical states such as pain or fatigue are NOT emotions).
const F_EMOTION_TOKEN: Concept = [
  x('emotions?|emotional|emotionally|moods?|stress|stressed|frustration|frustrated|anger|angry|bored|boredom|happy|happiness|unhappy|sad|sadness|fear|anxiety|anxious|excitement|disgust|contempt|embarrassment|shame|feelings?|nervous|nervousness|panic|satisfaction|annoyed|irritated|upset|joy|enthusiasm|enthusiastic'),
  sub('emotion|stimmung|gefühl'),
  x('gestresst|stress|frust|frustriert|wut|wütend|ärger|verärgert|langeweile|gelangweilt|angst|ängstlich|freude|glücklich|traurig|nervös|gemütszustand'),
];

const F_INFERENCE: Concept = [
  w('infer|detect|recogni|analy|reads?' + R + '|track|monitor|measur|assess|estimat|predict|gaug|identif|scor|flag|classif|determin|evaluat|judg|watch|alert|sens(?:e|es|ing)' + R),
  w('erkenn|analysier|auswert|ermittel|misst|messen|überwach|erfass|ableit|leitet|einschätz|schätzt|bewert'),
  sub('emotionserkennung|emotionsanalyse|stimmungserkennung|stimmungsanalyse'),
];

const F_BIOMETRIC_SIGNAL: Concept = [
  w('fac(?:e|es|ial)' + R + '|facial|webcams?|cameras?|video|voices?|vocal|speech|audio|heart rate|eye|gaze|body language|posture|gestures?|biometric|physiolog|wearables?|micro-?expressions?|expressions|keystroke'),
  w('gesicht|webcam|kamera|video|stimme|mimik|körper|biometrisch|herzfrequenz'),
];

// Self-reported mood (no inference by the AI system).
const F_SELF_REPORT: Concept = [
  w('self-report|self report|survey|questionnaire|polls?' + R + '|self-track|(?:track|log|record|rate|report)\\w* (?:their|his|her) own|their own (?:mood|emotions|feelings)'),
  w('umfrage|fragebogen|selbstauskunft|selbst angeb'),
];

// Physiological strain is a physical state, not an emotion (recital 18).
const F_PHYSICAL_STRESS = new RegExp(`${L}(?:heat|thermal|physical|physiological|hitze)[- ]?(?:stress|strain|belastung)\\w*`, 'gu');
// Text content as the only input (Art 3(39): emotion recognition is inference
// from BIOMETRIC data; the words someone types are not biometric data).
const F_TEXT_ONLY: Concept = [
  w('chats?|chat messages|messages|e-?mails?|texts?|typed|written|slack|tickets|posts|comments|sentiment'),
  w('nachrichten|e-?mails?|chats?|texte|beiträge|kommentare'),
];

function ruleF(input: string): ContextRuleResult {
  const text = input.replace(F_PHYSICAL_STRESS, ' ');
  const tokens = text.split(' ').filter((t) => t.length > 0);
  const emotionIdx = tokenIndexes(tokens, F_EMOTION_TOKEN);
  if (emotionIdx.length === 0) return { letter: 'f', fired: false, matched: [] };
  const workerIdx = tokenIndexes(tokens, WORKER_OR_LEARNER);
  if (workerIdx.length === 0) return { letter: 'f', fired: false, matched: [] };
  const customerIdx = tokenIndexes(tokens, CUSTOMER_LIKE).filter((i) => !workerIdx.includes(i));
  // The emotion must belong to a worker / learner: for at least one emotion
  // term, the nearest person term is a worker / learner / workplace term
  // (within 12 tokens), not a customer, caller, patient or user.
  const nearest = (from: number, list: number[]): number =>
    list.reduce((best, i) => Math.min(best, Math.abs(i - from)), Number.POSITIVE_INFINITY);
  let pair: [number, number] | undefined;
  for (const e of emotionIdx) {
    const dw = nearest(e, workerIdx);
    const dc = nearest(e, customerIdx);
    if (dw <= 12 && dw <= dc) {
      const wi = workerIdx.find((i) => Math.abs(i - e) === dw) as number;
      pair = [e, wi];
      break;
    }
  }
  if (pair === undefined) return { letter: 'f', fired: false, matched: [] };
  // Inference: an inference verb, or a biometric signal (camera, voice, face)
  // from which the system reads the emotion ("laut Kamera-KI gelangweilt").
  const inference = [...find(text, F_INFERENCE), ...find(text, F_BIOMETRIC_SIGNAL)];
  if (inference.length === 0) return { letter: 'f', fired: false, matched: [] };
  const matched = [tokens[pair[0]] as string, tokens[pair[1]] as string, ...inference];
  if (has(text, F_SELF_REPORT) && !has(text, F_BIOMETRIC_SIGNAL)) {
    return { letter: 'f', fired: false, matched, exception: 'self-reported mood (survey / questionnaire); no inference from biometric data' };
  }
  if (has(text, F_TEXT_ONLY) && !has(text, F_BIOMETRIC_SIGNAL)) {
    return {
      letter: 'f',
      fired: false,
      matched,
      exception: 'emotion inference from text content only (no biometric data, Art 3(39)); outside Art 5(1)(f) — check whether any biometric signal (voice, face, typing dynamics) is used',
    };
  }
  return { letter: 'f', fired: true, matched };
}

// ---------------------------------------------------------------------------
// (g) biometric categorisation inferring sensitive attributes
// ---------------------------------------------------------------------------

const G_BIOMETRIC: Concept = [
  w('fac(?:e|es|ial)' + R + '|facial|selfies?|portraits?|headshots?|voices?|vocal|accents?|gait|bod(?:y|ies)' + R + '|appearance|iris|fingerprints?|biometric|skin|physical (?:features|traits)'),
  w('gesicht|selfie|stimme|aussehen|körper|biometrisch|fingerabdr|iris|porträt|profilbild'),
  // Photos only when they are photos OF persons (not e.g. images of posters or symbols).
  w('profile (?:photos?|pictures?|images?)|(?:photos?|pictures?|images?) of (?:people|persons|users|individuals|them|their faces)|(?:their|his|her) (?:\\S+ ){0,2}(?:photos?|pictures?|images?)'),
  w('fotos? von (?:personen|menschen|nutzern)|(?:ihren|seinen) (?:\\S+ ){0,2}(?:fotos?|bildern?)'),
];

const G_INFER: Concept = [
  w('infer|deduc|predict|guess|estimat|determin|classif|categori[sz]|detect|work(?:s|ing)? out|tells? (?:if|whether|you|them|users|the user)|outputs?|returns?|reveal|label|sort|assess|whether (?:a |the )?(?:person|someone|people|they) (?:is|are)'),
  w('ableit|leitet|schätz|bestimm|zeigt|klassifizier|kategorisier|erkenn|ermittel|vorhersag|einordn|ordnet|zuordn|sortier'),
];

const G_SENSITIVE: Concept = [
  // Review fix (2026-12-08): "race" only as an attribute of a person (not a
  // sporting race); bare "sexual" (e.g. "sexual harassment") is not an attribute.
  w('(?:\\S+ s|their|his|her|whose|its|the person s|a person s|people s) (?:likely |probable |apparent )?race' + R + '|race(?: and| or|,)(?: \\S+){0,2} (?:religio|ethnic|political|sexual|origin|gender|belief)|(?:religio\\S*|ethnic\\S*|origin|gender)(?: and| or|,) race' + R + '|racial'),
  x('ethnic|ethnicity|ethnic origin|ethnic background'),
  w('political (?:views?|opinions?|affiliations?|leanings?|orientation|beliefs?|preferences?|stance|attitudes?)'),
  w('religio|religious'),
  w('(?:trade[- ])?union (?:membership|members?|affiliation)'),
  w('sexuality' + R + '|sexual orientation|sexual preferences?|sex life|gay|lesbian|homosexual|bisexual|queer'),
  w('philosophical (?:beliefs?|views?|convictions?)'),
  w('rasse|ethnisch|politisch\\w* (?:meinung|einstellung|gesinnung|überzeugung|ausrichtung|haltung)|religion|religiös|konfession|gewerkschaft|sexuell\\w* (?:orientierung|ausrichtung|neigung)|sexualleben|homosexuell|schwul|lesbisch|weltanschau|philosophisch\\w* überzeugung'),
];

// Statutory exclusion: "labelling or filtering of lawfully acquired biometric
// datasets ... or categorising of biometric data in the area of law enforcement".
const G_LABEL_FILTER: Concept = [
  w('label|labell|annotat|filter|tag(?:s|ged|ging)?' + R),
  w('annotier|kennzeichn|filter|etikettier'),
];
const G_DATASET: Concept = [
  w('datasets?|data sets?|training data|image collections?'),
  sub('datensatz|datensätz|trainingsdaten'),
];
const G_LAW_ENFORCEMENT_CATEGORISING: Concept = [
  w('(?:police|law enforcement|law-enforcement|investigators?)(?: \\S+){0,8} (?:categori[sz]|filter|sort|label)\\w* (?:\\S+ ){0,4}(?:biometric data|datasets?|database)'),
  w('(?:polizei|strafverfolgung|ermittl)\\w*(?: \\S+){0,8} (?:kategorisier|filter|sortier|kennzeichn)\\w* (?:\\S+ ){0,4}(?:biometrisch\\w* daten|datensatz|datensätze|datenbank)'),
];

// Review fix (2026-12-08): the labelling / filtering verb must govern the
// dataset itself; an unlawful source or a person-level use (ads, hiring,
// pricing, access) next to it means the exclusion does not cover the system.
const G_LABEL_DATASET: Concept = [
  w('(?:label|labell|annotat|filter|tag)\\w*(?: \\S+){0,6} (?:datasets?|data sets?|training data|image collections?)'),
  w('(?:annotier|kennzeichn|filter|etikettier)\\w*(?: \\S+){0,6} \\S*(?:datensatz|datensätz|trainingsdaten)'),
];
const G_NOT_LAWFUL_OR_PERSON_USE: Concept = [
  w('unlawful|illegal|without (?:their )?consent|scraped|rechtswidrig|illegal|ohne einwilligung'),
  w('advertis|\\bads\\b|marketing|tailor|target(?:s|ed|ing)? (?:ads|offers|customers|shoppers)|pricing|prices|hire|hiring|recruit|applicants?|admission|deny|denies|refus|shoppers?|passers-?by|visitors?'),
  w('werbung|bewerb|einstell|preise|verweiger|passant|kunden'),
];

function gExceptionIn(text: string): string | undefined {
  if (has(text, G_LABEL_FILTER) && has(text, G_DATASET) && has(text, G_LABEL_DATASET) && !has(text, G_NOT_LAWFUL_OR_PERSON_USE)) {
    return 'labelling or filtering of (lawfully acquired) biometric datasets — excluded by Art 5(1)(g)';
  }
  if (has(text, G_LAW_ENFORCEMENT_CATEGORISING)) {
    return 'categorising of biometric data in the area of law enforcement — excluded by Art 5(1)(g)';
  }
  return undefined;
}

// A camera / video feed counts as biometric input only when it is pointed at persons.
const G_CAMERA: Concept = [w('cameras?|video|cctv|webcams?'), w('kamera|video|webcam')];
const G_PERSONS: Concept = [
  x('people|persons?|individuals?|visitors?|customers?|shoppers?|passers-?by|passersby|users?|employees?|applicants?|students?|citizens?|crowds?|faces'),
  w('menschen|personen|besucher|kunden|passant|nutzer|mitarbeit|bewerb|bürger'),
];

function ruleG(text: string): ContextRuleResult {
  const biometric = find(text, G_BIOMETRIC);
  if (biometric.length === 0 && has(text, G_CAMERA) && has(text, G_PERSONS)) {
    biometric.push(...find(text, G_CAMERA), ...find(text, G_PERSONS));
  }
  const infer = find(text, G_INFER);
  const sensitive = find(text, G_SENSITIVE);
  if (biometric.length === 0 || infer.length === 0 || sensitive.length === 0) {
    return { letter: 'g', fired: false, matched: [] };
  }
  const matched = [...biometric, ...infer, ...sensitive];
  const exception = gExceptionIn(text);
  if (exception !== undefined) return { letter: 'g', fired: false, matched, exception };
  return { letter: 'g', fired: true, matched };
}

// ---------------------------------------------------------------------------
// (h) real-time remote biometric identification in public spaces for law enforcement
// ---------------------------------------------------------------------------

const H_BIOMETRIC: Concept = [
  w('fac(?:e|es|ial)' + R + '|facial|gait|biometric|iris'),
  w('gesicht|biometrisch|gangerkennung|iris'),
];
const H_IDENTIFY: Concept = [
  w('identif|recogni|match|watch ?lists?|scan|compar|look(?:s|ing)? up|track'),
  w('identifizier|erkenn|abgleich|gleich\\w* (?:\\S+ ){0,12}ab' + R + '|fahndungsliste|beobachtungsliste|scann'),
];
const H_REALTIME: Concept = [
  w('real[- ]?time|live|instant|as they (?:walk|pass|move|enter)|on the fly|continuous|immediately|streams?' + R),
  w('echtzeit|live|sofort|unmittelbar|laufend|kontinuierlich'),
];
const H_PUBLIC: Concept = [
  w('public|streets?' + R + '|street|stations?|squares?' + R + '|stadium|crowds?|passers?-?by|passersby|shopping|malls?|transport|parks?' + R + '|protest|demonstrat|city cent|town|metro|subway|airports?|terminals?|arrivals|venues?|festivals?|concerts?|markets?|cctv|surveillance cameras?|body ?cams?|high streets?'),
  w('öffentlich|straße|bahnh[oö]f|menschenmenge|passant|stadion|innenstadt|fußgängerzone|demonstration|demonstrant|flughafen|videoüberwachung|überwachungskamera|veranstaltung'),
  sub('platz|plätze|straße'),
];
const H_LAW_ENFORCEMENT: Concept = [
  w('police|policing|law enforcement|law-enforcement|police officers?|cops?' + R + '|investigators?|security forces'),
  w('polizei|polizist|strafverfolgung|ermittlungsbehörde|beamt'),
];

// Not "real-time": post-event identification on recorded material.
const H_POST: Concept = [
  w('afterwards|after the fact|after the event|retrospective|post-event|post event|recorded (?:footage|video|material|images|cctv)|archived? (?:footage|video|material)|historical footage|days later|weeks later'),
  w('nachträglich|im nachhinein|archivierte\\w* (?:aufnahm|video)'),
];
// A short gap between capture and identification is still "real-time" (Art 3(42)).
const H_SHORT_DELAY: Concept = [
  w('seconds?|minutes? after|immediately|instantly|without (?:significant )?delay|as soon as|short delay|near[- ]real[- ]?time'),
  w('sekunde|sofort|unverzüglich|ohne verzögerung'),
];
// Not "remote identification": 1:1 verification against the person's own credential.
const H_VERIFICATION: Concept = [
  w('one-to-one|1 ?to ?1|1 1 (?:match|verif)|matches (?:their|his|her) own|own (?:passport|id|identity|badge)|verif\\w* (?:their|his|her|the (?:traveller|passenger|user|person) s) (?:own )?identity'),
  w('eigene\\w* (?:ausweis|pass|identität)'),
];
// A watchlist search over everyone present is identification even if a human later verifies a match.
const H_ONE_TO_MANY: Concept = [
  w('watch ?lists?|passers?-?by|passersby|crowds?|everyone|every (?:person|passer|face|visitor)|all (?:faces|people|passers|visitors)|wanted persons'),
  w('fahndungsliste|beobachtungsliste|menschenmenge|passant|alle\\w* (?:gesichter|personen|passant)'),
];
// Detecting faces only to blur / anonymise them is not identification.
const H_BLUR: Concept = [w('blur|anonymi|pixelat|redact'), w('verpixel|unkenntlich|anonymisier')];
// Art 5(1)(h)(i)–(iii) objectives (use stays subject to Art 5(2)–(7)).
const H_OBJECTIVES: Concept = [
  w('missing (?:person|persons|child|children|people|girl|boy)|abduct|kidnap|trafficking|sexual exploitation'),
  w('terror|imminent threat|threat to (?:the )?life|threat to (?:the )?(?:physical )?safety'),
  w('serious (?:criminal )?(?:offen[cs]es?|crimes?)|suspected of (?:murder|rape|terror|kidnap|armed robbery|trafficking|homicide)|murder|rape|armed robbery|homicide'),
  w('vermisst|entführ|menschenhandel|sexuell\\w* ausbeut|terror|unmittelbar\\w* gefahr|gefahr für (?:leib|leben)|schwer\\w* straftat|mord|vergewaltigung'),
];

/**
 * Review note for (h) when the input names one of the Art 5(1)(h)(i)–(iii)
 * objectives. The prohibition still fires: the exception applies only when
 * the use is strictly necessary for that objective, for a specifically
 * targeted person, under national law, with prior authorisation, a FRIA and
 * registration (Art 5(2)–(7)) — none of which a description can establish.
 */
export function hObjectiveNote(input: string): string | undefined {
  if (!has(normalize(input), H_OBJECTIVES)) return undefined;
  return 'The input names one of the Art 5(1)(h)(i)–(iii) objectives (targeted search for victims / missing persons; specific, substantial and imminent threat to life or genuine and present or foreseeable terrorist threat; suspect of an Annex II offence punishable by at least four years). The prohibition still applies unless the use is strictly necessary for that objective, limited to a specifically targeted person, permitted by national law and authorised under Art 5(2)–(7) (prior authorisation, fundamental-rights impact assessment, registration). Check these conditions; the classifier cannot.';
}

/** Exception reason for (h), shared by the lexicon path and the context rule. */
export function hExceptionIn(input: string): string | undefined {
  const text = normalize(input);
  // Review fix (2026-12-08): naming one of the (h)(i)–(iii) objectives no
  // longer clears the prohibition (see hObjectiveNote); only the narrow
  // "not real-time" reading does.
  if (has(text, H_POST) && !has(text, H_REALTIME) && !has(text, H_SHORT_DELAY)) {
    return 'post-event ("post") remote biometric identification on recorded material — not "real-time" in the sense of Art 3(42) / Art 5(1)(h); Annex III.1(a) high-risk';
  }
  return undefined;
}

function ruleH(text: string, input: string): ContextRuleResult {
  const biometric = find(text, H_BIOMETRIC);
  const identify = find(text, H_IDENTIFY);
  // Identification seconds after capture is still real-time (Art 3(42): without significant delay).
  const realtime = [...find(text, H_REALTIME), ...find(text, H_SHORT_DELAY)];
  const pub = find(text, H_PUBLIC);
  const le = find(text, H_LAW_ENFORCEMENT);
  if (biometric.length === 0 || identify.length === 0 || realtime.length === 0 || pub.length === 0 || le.length === 0) {
    return { letter: 'h', fired: false, matched: [] };
  }
  const matched = [...biometric, ...identify, ...realtime, ...pub, ...le];
  if (has(text, H_VERIFICATION) && !has(text, H_ONE_TO_MANY)) {
    return { letter: 'h', fired: false, matched, exception: '1:1 biometric verification, not remote identification' };
  }
  if (has(text, H_BLUR) && !has(text, H_ONE_TO_MANY)) {
    return { letter: 'h', fired: false, matched, exception: 'faces are detected only to blur / anonymise them, not to identify anyone' };
  }
  const exception = hExceptionIn(input);
  if (exception !== undefined) return { letter: 'h', fired: false, matched, exception };
  return { letter: 'h', fired: true, matched };
}

/** Exception reason for (g), shared by the lexicon path and the context rule. */
export function gExceptionForInput(input: string): string | undefined {
  return gExceptionIn(normalize(input));
}

// ---------------------------------------------------------------------------
// Extended (f) medical / safety carve-out phrases
// ---------------------------------------------------------------------------

/**
 * Additional medical / safety phrasings (v0.4.1) for the Art 5(1)(f)
 * carve-out "...except where the use of the AI system is intended to be put
 * in place or into the market for medical or safety reasons". Physical states
 * such as fatigue / drowsiness are not emotions (recital 18) and are grouped
 * here because they are typically described in a safety context.
 */
export const EMOTION_F_EXTRA_CARVE_OUT: Concept = [
  w('for safety|safety of|prevent(?:s|ing)? accidents|accident prevention|fatigue|drowsiness|therapy|therapist'),
  w('arbeitssicherheit|unfallverhütung|unfälle zu vermeiden|müdigkeit|therapie'),
];

export function hasExtraEmotionCarveOut(input: string): boolean {
  return has(normalize(input), EMOTION_F_EXTRA_CARVE_OUT);
}

/**
 * Review fix (2026-12-08): the (f) carve-out turns on the intended purpose of
 * the emotion inference itself. When the inference feeds employment or
 * education decisions (promotion, appraisal, pay, dismissal, hiring, grading),
 * a medical or safety word elsewhere in the input does not exempt it.
 */
const EMOTION_F_DECISION_PURPOSE: Concept = [
  w('promot|performance (?:review|rating|score|evaluation|management)|apprais|bonus|pay rises?|salar|dismiss|terminat|disciplin|hiring decisions?|grades?|grading|exam results|productivity (?:score|rating|ranking)'),
  w('beförder|leistungsbeurteil|leistungsbewert|beurteilung|bonus|gehalt|kündig|abmahn|einstellungsentscheid|noten|benotung'),
];

export function hasEmotionDecisionPurpose(input: string): boolean {
  return has(normalize(input), EMOTION_F_DECISION_PURPOSE);
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Evaluate every context rule against the raw input. Returns one result per
 * letter a–h, in letter order. (The (f) medical/safety carve-out is applied by
 * article-5.ts, which owns that list.)
 */
export function evaluateArticle5Context(input: string): ContextRuleResult[] {
  const text = normalize(input);
  return [ruleA(text), ruleB(text), ruleC(text), ruleD(text), ruleE(text), ruleF(text), ruleG(text), ruleH(text, input)];
}
