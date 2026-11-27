/**
 * Country matching for the search combobox (pure functions; easy to test).
 *
 * Tolerant by design: case-, accent- and punctuation-insensitive, partial input,
 * ISO3 codes and aliases. Results are ranked so the most likely intent comes
 * first (and is pre-highlighted):
 *   0 exact ISO3 code or exact name/alias   ("nld", "uk")
 *   1 name starts with the query            ("neth")
 *   2 alias starts with the query           ("holl")
 *   3 a word in the name starts with query  ("korea" → North Korea, South Korea)
 *   4 name or alias contains the query      ("land" → Finland, Iceland …)
 * Ties: countries with plant data first, then alphabetical.
 */
import { ALIASES } from './aliases.js';

export const normalize = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Build the search index once per country list. */
export function buildIndex(countries) {
  return countries.map((c) => {
    const names = [c.name, c.sourceName].filter(Boolean).map(normalize);
    const aliases = (ALIASES[c.iso3] ?? []).map((a) => ({ raw: a, norm: normalize(a) }));
    return { country: c, code: c.iso3.startsWith('_') ? null : c.iso3.toLowerCase(), names, aliases };
  });
}

function scoreOf(entry, q) {
  if (entry.code === q) return { score: 0 };
  if (entry.names.includes(q)) return { score: 0 };
  const exactAlias = entry.aliases.find((a) => a.norm === q);
  if (exactAlias) return { score: 0, alias: exactAlias.raw };
  if (entry.names.some((n) => n.startsWith(q))) return { score: 1 };
  const prefixAlias = entry.aliases.find((a) => a.norm.startsWith(q));
  if (prefixAlias) return { score: 2, alias: prefixAlias.raw };
  if (entry.names.some((n) => n.split(' ').some((w) => w.startsWith(q)))) return { score: 3 };
  if (entry.names.some((n) => n.includes(q))) return { score: 4 };
  const containsAlias = q.length >= 3 && entry.aliases.find((a) => a.norm.includes(q));
  if (containsAlias) return { score: 4, alias: containsAlias.raw };
  return null;
}

export function search(index, query, limit = 8) {
  const q = normalize(query);
  if (!q) return [];
  const hits = [];
  for (const entry of index) {
    const s = scoreOf(entry, q);
    if (s) hits.push({ ...s, country: entry.country });
  }
  hits.sort(
    (a, b) =>
      a.score - b.score ||
      (b.country.plants > 0) - (a.country.plants > 0) ||
      a.country.name.localeCompare(b.country.name, 'en'),
  );
  return hits.slice(0, limit);
}
