/**
 * The approved frame's design tokens, read from the Doop canvas "Competition"
 * (canvas iOCklQOPuL, frame PFmq8ImixM, round 4).
 *
 * These are the --color-ios-*, --text-ios-* and radius tokens the frame names.
 * Keep them in step with the canvas: `get_tokens` on that canvas is the source.
 */

/** X-1: the app is dark whatever the phone is set to, so there is one palette. */
export const color = {
  /** Page background. */
  ground: '#000000',
  /** A card or a row sitting on the ground. */
  cell: '#1C1C1E',
  /** A control or an avatar sitting on a cell. */
  raised: '#2C2C2E',
  separator: '#3A3A3C',
  label: '#FFFFFF',
  /** Secondary text. */
  label2: '#A1A1A8',
  /**
   * X-2: the one yellow. Only the main button, the chosen answer, the ticks,
   * the progress bar and the ring on screens 8 and P.
   */
  tint: '#FFD60A',
  /** Text and glyphs drawn on the yellow. */
  onTint: '#1A1500',
  sleep: '#5E5CE6',
  steps: '#FF9F0A',
  workout: '#30D158',
  food: '#FF375F',
  /** The home frame's two further item tiles: rest's sofa and a task's `</>`. */
  rest: '#64D2FF',
  task: '#48484A',
  /** The red a missing day and its "Fix" are drawn in (X-15). */
  alert: '#FF453A',
} as const;

export const radius = {
  sm: 8,
  md: 10,
  xl: 14,
  cell: 22,
  capsule: 999,
} as const;

export const space = {
  x1: 4,
  x2: 8,
  x3: 12,
  x4: 16,
  x6: 24,
  x8: 32,
  x14: 56,
} as const;

/**
 * iOS text sizes from the frame. The family is San Francisco, which is what
 * React Native uses on iOS when no fontFamily is set, so nothing sets one.
 */
export const text = {
  /** The smallest the frame writes: the hours and multipliers under a chart. */
  caption: 12,
  footnote: 13,
  subhead: 15,
  body: 17,
  title2: 22,
  large: 34,
} as const;

/** The line height the frame sets on a paragraph of body text. */
export const LINE_BODY = 24;

/** The screen gutter the frame draws. */
export const GUTTER = 20;

/** X-10: every control people tap is at least 44 pt high. */
export const MIN_TAP = 44;

/** The frame's capsule buttons. */
export const BUTTON_HEIGHT = 52;

/** The frame's invitation and crew cards, which are rounder than a row. */
export const CARD_RADIUS = 30;

export const CARD_PADDING = 20;
