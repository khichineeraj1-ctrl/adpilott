import { isBrandTerm, isGenericWord, within, words } from "./brand";

/**
 * Reading search terms and keywords the way a person would: which words carry
 * the meaning ("gynecologist", "ivf") and which only qualify it ("best",
 * "near me", "jaipur").
 */

// Qualifiers: they change how someone searches, not what they want.
const MODIFIERS = new Set(
  (
    "a an the of for in on at to and or with without by from my me near nearby around best top good great no 1 " +
    "cheap cheapest low lowest affordable cost costs price prices pricing charges charge fee fees rate rates package packages " +
    "online number contact phone mobile call address location map timing timings time open now today 24 7 hours hour " +
    "list which what who where when why how is are can do does i we you near-by famous popular recommended trusted " +
    "female male lady ladies women woman men kids child children private government govt city area nearest close " +
    "appointment booking book consultation consult visit opd review reviews rating ratings experienced specialist expert " +
    "hospital hospitals clinic clinics centre center centres centers doctor doctors dr service services"
  ).split(" "),
);

// Major Indian cities and states. Locations qualify a search; they are never its theme.
const PLACES = new Set(
  (
    "india delhi new mumbai bombay bangalore bengaluru hyderabad chennai madras kolkata calcutta pune ahmedabad surat jaipur " +
    "lucknow kanpur nagpur indore bhopal patna vadodara baroda ludhiana agra nashik faridabad meerut rajkot varanasi srinagar " +
    "aurangabad dhanbad amritsar allahabad prayagraj ranchi howrah coimbatore jabalpur gwalior vijayawada jodhpur madurai raipur " +
    "kota guwahati chandigarh solapur mysore mysuru gurgaon gurugram noida ghaziabad thane navi bhubaneswar dehradun udaipur " +
    "ajmer bikaner alwar bhilwara sikar jaisalmer kochi cochin trivandrum thiruvananthapuram mangalore visakhapatnam vizag " +
    "rajasthan maharashtra karnataka gujarat punjab haryana kerala tamil nadu telangana andhra pradesh uttar madhya bihar " +
    "bengal west odisha orissa assam jharkhand chhattisgarh uttarakhand himachal goa ncr"
  ).split(" "),
);

// Words that mark a search as not a customer, whatever else it contains.
const JUNK = new Set(
  (
    "job jobs vacancy vacancies salary salaries career careers recruitment hiring internship intern fresher freshers " +
    "course courses degree syllabus exam exams notes pdf ppt wikipedia wiki meaning definition diy tutorial training " +
    "free download youtube video videos song songs movie image images photo photos wallpaper quotes reddit quora " +
    "login whatsapp tender tenders"
  ).split(" "),
);

/** Spelling-neutral form: "gynaecologist" and "gynecologist", "clinics" and "clinic" compare equal. */
export function stem(w: string) {
  let s = w.replace(/ae/g, "e").replace(/oe/g, "e").replace(/ph/g, "f");
  if (s.length > 4 && s.endsWith("ies")) s = s.slice(0, -3) + "y";
  else if (s.length > 4 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  return s;
}

/** The meaning-carrying words of a search term or keyword, stemmed. */
export function contentWords(text: string, brand: string[] = []): string[] {
  return words(text)
    .filter((w) => w.length >= 3 && !MODIFIERS.has(w) && !PLACES.has(w) && !/^\d+$/.test(w) && !brand.includes(w))
    .map(stem);
}

/** Whether two content words mean the same thing: equal, one a prefix of the other, or a near-miss ("gyno" / "gyne…"). */
export function sameWord(a: string, b: string) {
  if (a === b) return true;
  const k = Math.min(a.length, b.length, 5);
  if (k < 4) return false;
  if (a.startsWith(b.slice(0, k)) || b.startsWith(a.slice(0, k))) return true;
  // A one-letter slip, but not in the first letters: "gyno"/"gyne" match, "root"/"toot" do not.
  if (a.slice(0, k - 1 >= 4 ? 1 : 3) !== b.slice(0, k - 1 >= 4 ? 1 : 3)) return false;
  return within(a.slice(0, k), b.slice(0, k), 1);
}

export const isJunk = (term: string) => words(term).some((w) => JUNK.has(w));

/**
 * Whether a search term is about something the campaign advertises: it shares
 * a meaning-carrying word with one of the campaign's keywords. Such a term is
 * never a negative, even when it has not converted yet.
 */
export function isRelevant(term: string, vocabulary: string[]) {
  const ws = contentWords(term);
  // A term with only qualifiers ("best near me") cannot be judged; keep it.
  if (!ws.length) return true;
  return ws.some((w) => vocabulary.some((v) => sameWord(w, v)));
}

/** The campaign's vocabulary, from its keywords; falls back to its name when no keyword data was synced. */
export function vocabularyOf(keywords: string[], campaignName: string): string[] {
  const source = keywords.length ? keywords : [campaignName.replace(/search|pmax|display|campaign|landing|page|new|test|copy|generic|\d+/gi, " ")];
  return [...new Set(source.flatMap((k) => contentWords(k)))];
}

/** How a search term should be treated when it has spent without converting. */
export function classifyTerm(term: string, vocabulary: string[], brand: string[]): "brand" | "junk" | "irrelevant" | "relevant" {
  if (isBrandTerm(term, brand)) return "brand";
  if (isJunk(term)) return "junk";
  return isRelevant(term, vocabulary) ? "relevant" : "irrelevant";
}

/**
 * Group keywords into themes (the product or service each one is about) by
 * repeatedly taking the word that carries the most spend and pulling in every
 * keyword that contains it. Brand keywords form their own theme.
 */
export function themes<K extends { text: string; cost: number }>(keywords: K[], brand: string[]): { name: string; keywords: K[]; cost: number }[] {
  const out: { name: string; keywords: K[]; cost: number }[] = [];
  const brandKws = keywords.filter((k) => isBrandTerm(k.text, brand));
  if (brandKws.length) out.push({ name: "brand", keywords: brandKws, cost: brandKws.reduce((a, k) => a + k.cost, 0) });
  // A business word ("dental", "hospital") names a theme only when a keyword has nothing more specific,
  // so "dental implants" groups under implants rather than under dental.
  let left = keywords
    .filter((k) => !brandKws.includes(k))
    .map((k) => {
      const all = contentWords(k.text, brand);
      const specific = all.filter((w) => !isGenericWord(w));
      return { k, ws: specific.length ? specific : all };
    });
  while (left.length) {
    const weight = new Map<string, number>();
    for (const { k, ws } of left) for (const w of new Set(ws)) weight.set(w, (weight.get(w) ?? 0) + k.cost + 1);
    const top = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!top) {
      const rest = left.map((l) => l.k);
      out.push({ name: "general", keywords: rest, cost: rest.reduce((a, k) => a + k.cost, 0) });
      break;
    }
    const taken = left.filter((l) => l.ws.some((w) => sameWord(w, top)));
    out.push({ name: top, keywords: taken.map((l) => l.k), cost: taken.reduce((a, l) => a + l.k.cost, 0) });
    left = left.filter((l) => !taken.includes(l));
  }
  return out.sort((a, b) => b.cost - a.cost);
}

/** A readable label for a theme: the two-word phrase most of its keywords share ("Root canal"), else its most common keyword wording. */
export function themeLabel(t: { name: string; keywords: { text: string; cost: number }[] }) {
  if (t.name === "brand" || t.name === "general") return t.name === "brand" ? "Brand" : "General";
  const pairs = new Map<string, number>();
  for (const k of t.keywords) {
    const ws = words(k.text);
    const seen = new Set<string>();
    for (let i = 0; i + 1 < ws.length; i++) {
      const pair = `${ws[i]} ${ws[i + 1]}`;
      if (seen.has(pair) || contentWords(pair).length !== 2 || !contentWords(pair).some((w) => sameWord(w, t.name))) continue;
      seen.add(pair);
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
  }
  const [pair, n] = [...pairs].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (pair && n! >= Math.max(2, t.keywords.length * 0.5)) return pair.charAt(0).toUpperCase() + pair.slice(1);
  const counts = new Map<string, number>();
  for (const k of t.keywords) for (const w of words(k.text)) if (sameWord(stem(w), t.name)) counts.set(w, (counts.get(w) ?? 0) + k.cost + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? t.name;
  return best.length <= 3 ? best.toUpperCase() : best.charAt(0).toUpperCase() + best.slice(1);
}
