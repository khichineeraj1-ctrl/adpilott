import { isBrandTerm, isGenericWord, words } from "./brand";
import { contentWords, isJunk, sameWord, stem, themeLabel, themes, vocabularyOf } from "./keywords";
import { money } from "./metrics";
import type { KeywordIdea, KeywordStat, ProposedGroup } from "./types";

/**
 * Turning Keyword Planner research into a campaign structure, and matching
 * Google's audience segments to what an account sells. Pure functions, so the
 * same logic runs on live and sample data.
 */

const norm = (t: string) => words(t).join(" ");
// Bids in whole currency units: "₹18–₹64" rather than "₹18.00–₹64.00".
const whole = (n: number) => money(Math.round(n)).replace(/\.00$/, "");

const median = (xs: number[]) => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

type Item = { text: string; cost: number; kw?: KeywordStat; idea?: KeywordIdea };

/**
 * Group the campaign's keywords and the researched ideas into themes (one per
 * product or service), then say for each theme whether the campaign already
 * covers it, covers it but misses searched keywords, or does not cover it.
 *
 * Research seeded from a landing page also returns other businesses' names
 * ("<competitor> hospital jaipur"). A theme is kept only when its word is one
 * the campaign already uses, or when several ideas share it and they are
 * about something (not just the word plus a place or "near me").
 */
export function proposeStructure(kws: KeywordStat[], ideas: KeywordIdea[], brand: string[]) {
  const byText = new Map(ideas.map((i) => [norm(i.text), i]));
  const existing = new Set(kws.map((k) => norm(k.text)));
  const vocabulary = vocabularyOf(kws.map((k) => k.text), "");

  const items: Item[] = [
    ...kws.map((k) => ({ text: k.text, kw: k, idea: byText.get(norm(k.text)), cost: byText.get(norm(k.text))?.searches ?? Math.max(10, k.impressions) })),
    ...ideas
      .filter((i) => !existing.has(norm(i.text)) && i.searches >= 10 && !isJunk(i.text))
      .map((i) => ({ text: i.text, idea: i, cost: i.searches })),
  ];

  // Searches for another business's name cost far less to bid on than searches for a service.
  const typicalBid = median(ideas.map((i) => i.bidHigh ?? 0).filter((b) => b > 0));
  const groups: ProposedGroup[] = [];
  for (const t of themes(items, brand)) {
    if (t.name === "general" && !t.keywords.some((i) => i.kw)) continue;
    const have = t.keywords.filter((i) => i.kw);
    const fresh = t.keywords.filter((i) => !i.kw).sort((a, b) => b.cost - a.cost);
    const known = vocabulary.some((v) => sameWord(v, t.name));
    if (t.name !== "brand" && !have.length && !known) {
      // "<name> dental", "<name> properties pune": a business name plus the kind of business it is.
      const nameLike = fresh.filter((i) => {
        const rest = contentWords(i.text, brand).filter((w) => !sameWord(w, t.name));
        return rest.length > 0 && rest.every(isGenericWord);
      }).length;
      // Bids tell the two apart best ("clove dental" is cheap, "dental implants" is not); the wording is the fallback.
      const themeBid = median(fresh.map((i) => i.idea?.bidHigh ?? 0).filter((b) => b > 0));
      const business = typicalBid && themeBid ? themeBid < typicalBid * 0.4 : nameLike >= fresh.length * 0.5;
      if (fresh.length < 3 || business) continue;
    }
    const searches = Math.round(t.cost);
    const addSearches = fresh.reduce((a, i) => a + i.cost, 0);
    const priced = [...have, ...fresh].map((i) => i.idea).filter((i): i is KeywordIdea => Boolean(i?.bidHigh)).slice(0, 10);
    const lo = median(priced.map((i) => i.bidLow ?? 0).filter((v) => v > 0));
    const hi = median(priced.map((i) => i.bidHigh ?? 0));
    groups.push({
      name: themeLabel(t),
      status: t.name === "brand" ? "brand" : !have.length ? "new" : fresh.length >= 2 && addSearches >= searches * 0.3 ? "expand" : "keep",
      searches,
      bid: hi ? `${lo ? whole(lo) : "?"}–${whole(hi)}` : undefined,
      from: [...new Set(have.map((i) => i.kw!.adGroup))],
      existing: have.sort((a, b) => b.cost - a.cost).slice(0, 10).map((i) => i.text),
      add: fresh.slice(0, 10).map((i) => i.text),
    });
  }

  // Drop small new themes: they are long tail, not ad groups.
  const total = groups.filter((g) => g.status !== "brand").reduce((a, g) => a + g.searches, 0);
  const kept = groups
    .filter((g) => g.status === "keep" || g.status === "brand" || g.searches >= Math.max(50, total * 0.02))
    .sort((a, b) => (a.status === "brand" ? 1 : 0) - (b.status === "brand" ? 1 : 0) || b.searches - a.searches)
    .slice(0, 10);
  const researched = kept.filter((g) => g.status !== "brand").reduce((a, g) => a + g.searches, 0);
  const covered = kept.filter((g) => g.status === "keep" || g.status === "expand").reduce((a, g) => a + g.searches, 0);
  return { groups: kept, researched, coverage: researched > 0 ? covered / researched : 1 };
}

// Words in segment names that say nothing about the topic.
const SEGMENT_STOP = new Set("and the for with new used other general products product services service goods supplies accessories equipment care personal".split(" "));

// Topic words a keyword vocabulary implies, so "gynecologist" finds "Health" segments.
const TOPICS: [string[], string[]][] = [
  [["hospital", "clinic", "doctor", "gyne", "gyno", "pregnan", "ivf", "fertil", "matern", "deliver", "dental", "dentist", "surg", "ortho", "urolog", "cardi", "derma", "skin", "eye", "lasik", "cancer", "onco", "neuro", "pediatr", "physio", "treatment", "medical", "health", "kidney", "liver", "knee", "spine"], ["health", "medical", "healthcare", "hospital", "clinic"]],
  [["lady", "ladies", "female", "gyne", "gyno", "pregnan", "matern", "obstet"], ["women", "maternity"]],
  [["flat", "bhk", "apartment", "villa", "plot", "propert", "house", "residential", "realty", "builder"], ["real", "estate", "residential", "property", "properties"]],
  [["course", "college", "school", "mba", "coaching", "admission", "university", "degree", "education", "class"], ["education", "college", "degree", "courses", "tutoring", "preparation"]],
  [["loan", "credit", "insurance", "invest", "mutual", "bank", "emi"], ["financial", "loans", "insurance", "banking", "investment"]],
  [["car", "cars", "bike", "bikes", "scooter", "suv", "motorcycle", "vehicle"], ["autos", "vehicles", "motor"]],
  [["beauty", "cosmetic", "makeup", "hair", "salon", "skincare"], ["beauty", "cosmetics", "hair"]],
  [["holiday", "tour", "travel", "hotel", "resort", "flight"], ["travel", "hotels", "trips"]],
];

/** An account's topic words: those its keywords, research and campaign names use, and those they imply. */
export interface TopicVocabulary {
  direct: string[];
  implied: string[];
}

export function topicVocabulary(texts: string[]): TopicVocabulary {
  // Direct words are what the account sells: qualifiers and places ("near", "jaipur") are left out,
  // so "Trips to Jaipur" never matches a Jaipur hospital. Cues are read from every word.
  const direct = new Set<string>();
  const raw = new Set<string>();
  for (const t of texts) {
    for (const w of contentWords(t)) direct.add(w);
    for (const w of words(t)) if (w.length >= 3) raw.add(stem(w));
  }
  // Cues of four letters or more match as prefixes ("cardi" → "cardiologist"); shorter ones only whole ("car", not "care").
  const cued = (w: string, c: string) => w === c || (c.length >= 4 && w.startsWith(c));
  const implied = new Set<string>();
  for (const [cues, topics] of TOPICS) if ([...raw].some((w) => cues.some((c) => cued(w, c)))) for (const t of topics) implied.add(stem(t));
  return { direct: [...direct], implied: [...implied].filter((w) => !direct.has(w)) };
}

// Words that put a segment in a different context ("Health & Medical Jobs", "Health Insurance",
// "Domain Registration"): such a segment fits only when the account itself uses that word.
const CONTEXT = new Set(
  "job jobs employment career education training course courses insurance rental rentals rent registration ticket tickets trip trips travel shopping supplies".split(" ").map(stem),
);

// Stricter than search-term matching: no typo tolerance, prefixes only for longer words.
const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));

/** In-market segments whose name matches the account's topics, best match first. Words the account uses count more than implied ones. */
export function matchSegments(names: string[], vocab: TopicVocabulary, limit = 6): string[] {
  const scored = names.flatMap((name) => {
    const ws = words(name).filter((w) => w.length >= 3 && !SEGMENT_STOP.has(w)).map(stem);
    // A short one-word name is usually a brand ("Mini", "Audi"), not a topic.
    if (!ws.length || (words(name).length === 1 && name.length <= 4)) return [];
    const known = (w: string) => vocab.direct.some((v) => same(v, w)) || vocab.implied.some((v) => same(v, w));
    if (ws.some((w) => CONTEXT.has(w) && !known(w))) return [];
    let score = 0;
    for (const w of ws) score += vocab.direct.some((v) => same(v, w)) ? 1.1 : vocab.implied.some((v) => same(v, w)) ? 0.5 : 0;
    // Half-matches like "Health Insurance" for a clinic stay out.
    return score / ws.length >= 0.3 ? [{ name, score: score / ws.length }] : [];
  });
  return scored.sort((a, b) => b.score - a.score || a.name.length - b.name.length).slice(0, limit).map((s) => s.name);
}

/** The searches to build a custom segment from: the most searched non-brand ideas, else the costliest keywords. */
export function customSegmentTerms(ideas: KeywordIdea[], kws: { text: string; cost: number }[], brand: string[], limit = 10): string[] {
  // Leave out searches for other businesses: they bid far below the category.
  const typical = median(ideas.map((i) => i.bidHigh ?? 0).filter((b) => b > 0)) ?? 0;
  const pool = ideas.length
    ? ideas.filter((i) => !i.bidHigh || i.bidHigh >= typical * 0.4).sort((a, b) => b.searches - a.searches).map((i) => i.text)
    : [...kws].sort((a, b) => b.cost - a.cost).map((k) => k.text);
  const seen = new Set<string>();
  return pool.filter((t) => !isBrandTerm(t, brand) && !isJunk(t) && !seen.has(norm(t)) && seen.add(norm(t))).slice(0, limit);
}
