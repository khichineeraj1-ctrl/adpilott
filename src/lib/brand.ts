/**
 * Telling brand searches apart from the rest. A search for the advertiser's own
 * name is never waste: blocking it hands those clicks to competitors.
 */

// Words that describe the business rather than name it, so they never count as brand on their own.
const GENERIC = new Set(
  (
    "the and of for in at by co company corp corporation inc llc llp ltd limited pvt private group india indian " +
    "hospital hospitals clinic clinics healthcare health medical care centre center centres centers multispeciality " +
    "multispecialty speciality specialty superspeciality dental eye heart institute college school university academy " +
    "services service solutions solution systems technologies technology tech digital media marketing ads advertising " +
    "agency global international industries enterprises store stores shop shops mart online official account accounts " +
    "motors motor auto autos cars car bikes realty real estate homes properties developers builders hotel hotels resort " +
    "foods food restaurant cafe travel travels tours finance financial bank insurance labs lab pharmacy pharma new"
  ).split(" "),
);

/** Whether a (stemmed) word only describes a kind of business, like "hospital" or "properties". */
export const isGenericWord = (w: string) => GENERIC.has(w) || GENERIC.has(`${w}s`) || GENERIC.has(w.replace(/y$/, "ies"));

export const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Distinctive words of an advertiser's name, e.g. "Rungta Hospital Pvt Ltd" → ["rungta"]. */
export function brandTokens(...names: string[]): string[] {
  const out = new Set<string>();
  for (const name of names) for (const w of words(name)) if (w.length >= 3 && !GENERIC.has(w) && !/^\d+$/.test(w)) out.add(w);
  return [...out];
}

/** Levenshtein distance, stopping early once it passes `max`. */
export function within(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

/**
 * Whether a search term names the brand: a brand word on its own, run together
 * with other words ("rungtahospital"), or misspelt by one letter ("runta").
 */
export function isBrandTerm(term: string, tokens: string[]): boolean {
  if (!tokens.length) return false;
  const ws = words(term);
  const joined = ws.join("");
  return tokens.some(
    (t) => ws.includes(t) || (t.length >= 4 && joined.includes(t)) || (t.length >= 5 && ws.some((w) => within(w, t, 1))),
  );
}
