/**
 * The geometry of a chart whose bars stand on both sides of a zero line.
 *
 * R-2: a day of the record can be below zero, because a miss takes points
 * off. Scaling by the biggest day alone leaves no room underneath: a record
 * of +60 and −20 puts the zero line on the floor of the plot and draws the
 * −20 bar over whatever is below the chart.
 *
 * So the scale covers the whole span, from the deepest day to the highest,
 * and the zero line sits wherever that span puts it. Every bar then fits
 * between the line and its own edge of the plot, which is the property the
 * test drives.
 */
export type Plot = {
  /** The plot's own height, which no bar leaves. */
  height: number;
  /** Where the zero line sits, counted from the top. */
  zero: number;
  /** How far one point reaches. */
  perPoint: number;
};

/** The thinnest mark a bar can be, so a day worth nothing still shows. */
const THINNEST = 2;

export function plotOf(values: readonly number[], height: number): Plot {
  const above = Math.max(0, ...values);
  const below = Math.max(0, ...values.map(value => -value));
  // A record of nothing but zeroes still needs a scale to divide by.
  const span = Math.max(1, above + below);

  return { height, zero: (above / span) * height, perPoint: height / span };
}

/**
 * One bar's height. It is never taller than the room on its own side of the
 * line, so the thinnest mark cannot push a bar out of a plot that has no
 * space for it.
 */
export function barHeight(plot: Plot, value: number): number {
  const room = value < 0 ? plot.height - plot.zero : plot.zero;

  return Math.min(room, Math.max(THINNEST, Math.abs(value) * plot.perPoint));
}
