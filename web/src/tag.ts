// #732: ONE label component, `.tag` (style.css), in five tones and two forms. The views name a
// tone, never a colour; the tones of style.css and this list are kept in step by tokens.test.ts,
// which also measures the contrast of each tone in each theme.

/** The five tones: neutral (no class), info, good, warn (« attention »), bad. */
export const TAG_TONES = ['neutral', 'info', 'good', 'warn', 'bad'] as const;
export type TagTone = (typeof TAG_TONES)[number];

/** The classes of a label in `tone`; `state` gives the « pastille d'état » form (a round dot). */
export const tagClass = (tone: TagTone, state = false): string => ['tag', state ? 'tag-state' : '', tone === 'neutral' ? '' : `tag-${tone}`].filter(Boolean).join(' ');

/** A state 'ok' | 'warn' | 'bad' (freshness of the data, comfort of a room) in its tone. */
export const stateTone = (level: 'ok' | 'warn' | 'bad'): TagTone => (level === 'ok' ? 'good' : level);
