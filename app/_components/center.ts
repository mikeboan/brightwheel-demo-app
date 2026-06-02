/**
 * Center identity, grounded in data/handbook.md (the real public family
 * handbook the answers are sourced from): the City of Albuquerque Division of
 * Child and Family Development. The phone is the real Main Office number from
 * the handbook preamble (line 10 / "Main Office" line 36–37: 505-767-6500), so
 * the escalation/unsure/error fallbacks route a worried parent to a real human
 * desk rather than a fabricated line.
 *
 * NOTE: this is a DEMO prototype, not a live childcare line — see DEMO_NOTICE.
 */
export const CENTER = {
  name: 'City of Albuquerque · Division of Child & Family Development',
  shortName: 'the DCFD front desk',
  phone: '505-767-6500',
} as const;

/** Short, reusable demo disclaimer shown in both the parent and operator UIs. */
export const DEMO_NOTICE =
  'Demo prototype — sample answers grounded in a public family handbook. Not a live childcare line.';

export const SUGGESTED_QUESTIONS = [
  'What are your hours?',
  'Are you open on holidays?',
  'My child has a fever — can they come in?',
  'Do you offer Spanish immersion?',
] as const;
