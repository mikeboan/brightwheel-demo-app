/** Untrusted label JSON for one cluster. */
export type RawLabel = { label?: string; topic?: string };

/** Untrusted batch label JSON: one entry per cluster, in input order. */
export type RawLabels = { labels?: RawLabel[] };

/** A human-readable theme label and a suggested handbook topic for a cluster. */
export type ClusterLabel = { label: string; topic: string };

/**
 * A cluster handed to the labeler: its member phrasings plus a representative
 * phrasing used as the per-cluster fallback when the model omits an entry.
 */
export type LabelRequest = { questions: string[]; representative: string };

/**
 * Port for labeling clusters of paraphrased questions, each with a short theme
 * and a suggested handbook topic. Faked in tests; implemented by the Gemini
 * adapter. `labelAll` names MANY clusters in a single call so a dashboard load
 * costs one request regardless of how many themes are open (rate-limit budget).
 */
export type ClusterLabeler = {
  /** Label many clusters in one call. Returns labels aligned to input order. */
  labelAll(clusters: LabelRequest[]): Promise<ClusterLabel[]>;
};

/**
 * Build one prompt that names the shared theme of EACH cluster of paraphrased
 * parent questions, returning a short label (2–4 words) and a suggested handbook
 * topic per cluster, as a JSON array in input order. Pure string builder.
 */
export function buildLabelPrompt(clusters: LabelRequest[]): string {
  const groups = clusters
    .map((c, i) =>
      [`Group ${i + 1}:`, c.questions.map((q) => `- ${q}`).join('\n')].join('\n'),
    )
    .join('\n\n');

  return [
    'Each group below is a set of parent questions that paraphrase the same',
    'underlying need. The groups are unrelated to each other.',
    '',
    groups,
    '',
    'For EACH group, give a short human-readable theme label (2-4 words, e.g.',
    '"Veterans Day hours") and a suggested handbook topic that would answer it.',
    '',
    'Respond as JSON: { labels: [ { label, topic }, ... ] } with exactly one',
    'entry per group, in the same order as the groups above.',
  ].join('\n');
}

/**
 * Validate an untrusted RawLabel into a ClusterLabel. Empty/whitespace fields
 * fall back sensibly: label -> the representative question, topic -> the label.
 * Pure.
 */
export function interpretLabel(
  raw: RawLabel,
  representative: string,
): ClusterLabel {
  const label = isNonEmpty(raw.label) ? raw.label.trim() : representative;
  const topic = isNonEmpty(raw.topic) ? raw.topic.trim() : label;
  return { label, topic };
}

/**
 * Validate an untrusted batch RawLabels into one ClusterLabel per request,
 * aligned by index. A missing/short/absent entry falls back to that cluster's
 * representative (via interpretLabel), so a malformed batch never drops a
 * cluster. Pure.
 */
export function interpretLabels(
  raw: RawLabels,
  clusters: LabelRequest[],
): ClusterLabel[] {
  return clusters.map((c, i) => interpretLabel(raw.labels?.[i] ?? {}, c.representative));
}

function isNonEmpty(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
