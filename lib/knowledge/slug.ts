/**
 * Turn arbitrary text into a url-safe slug: lowercase, strip diacritics,
 * collapse non-alphanumerics to single hyphens, trim hyphens, cap length.
 * Falls back to 'section' when nothing usable remains. Pure and deterministic.
 *
 * Shared by the handbook ingest script and the AI draft-entry pipeline so id
 * generation stays consistent across both.
 */
export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'section'
  );
}
