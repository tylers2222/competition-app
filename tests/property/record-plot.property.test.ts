/**
 * The record chart's geometry.
 *
 * R-2 puts days below zero on this chart, and the one thing that must hold
 * for every record is that no bar leaves the plot: a bar that overflows is
 * drawn over the captions under it. The property here drives that over any
 * mix of days, and the cases name the shapes that broke it.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { barHeight, plotOf } from '../../src/lib/record-plot';

const HEIGHT = 120;

describe('a record with a day below zero', () => {
  it('leaves room under the line for it', () => {
    // +60 and −20 scaled by the highest day alone put the line on the floor
    // and drew the −20 bar over whatever came next.
    const plot = plotOf([60, -20], HEIGHT);

    expect(plot.zero).toBe((60 / 80) * HEIGHT);
    expect(barHeight(plot, 60)).toBe(plot.zero);
    expect(barHeight(plot, -20)).toBe(HEIGHT - plot.zero);
  });

  it('puts the line on the ceiling when every day is below zero', () => {
    const plot = plotOf([-10, -40], HEIGHT);

    expect(plot.zero).toBe(0);
    expect(barHeight(plot, -40)).toBe(HEIGHT);
  });

  it('puts the line on the floor when no day is below zero', () => {
    const plot = plotOf([10, 40], HEIGHT);

    expect(plot.zero).toBe(HEIGHT);
    expect(barHeight(plot, 40)).toBe(HEIGHT);
  });
});

describe('a record with nothing in it', () => {
  it('still has a scale, rather than dividing by zero', () => {
    expect(Number.isFinite(plotOf([], HEIGHT).perPoint)).toBe(true);
    expect(Number.isFinite(plotOf([0, 0], HEIGHT).zero)).toBe(true);
  });

  it('draws a day worth nothing as the thinnest mark', () => {
    const plot = plotOf([0, 40], HEIGHT);

    expect(barHeight(plot, 0)).toBe(2);
  });
});

describe('every bar', () => {
  const aDay = fc.integer({ min: -400, max: 900 });

  it('stays inside the plot, on its own side of the line', () => {
    fc.assert(
      fc.property(fc.array(aDay, { maxLength: 60 }), fc.integer({ min: 1, max: 400 }), (days, height) => {
        const plot = plotOf(days, height);

        expect(plot.zero).toBeGreaterThanOrEqual(0);
        expect(plot.zero).toBeLessThanOrEqual(height);

        for (const day of days) {
          const drawn = barHeight(plot, day);

          expect(drawn).toBeGreaterThanOrEqual(0);

          // The room on this day's own side of the line, which it never
          // leaves: that is what was drawing a bar over the captions.
          const room = day < 0 ? height - plot.zero : plot.zero;

          expect(drawn).toBeLessThanOrEqual(room);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('shares the whole plot between the highest day and the deepest', () => {
    // Staying inside the plot is not enough on its own: a chart that scaled
    // by the highest day and then clipped the rest would also pass that.
    // This pins the scale, so the two ends of the record fill the height.
    fc.assert(
      fc.property(fc.array(aDay, { minLength: 2, maxLength: 40 }), days => {
        const highest = Math.max(...days);
        const deepest = Math.min(...days);

        if (highest <= 0 || deepest >= 0) return;

        const plot = plotOf(days, HEIGHT);

        expect(barHeight(plot, highest) + barHeight(plot, deepest)).toBeCloseTo(HEIGHT, 9);
      }),
      { numRuns: 400 },
    );
  });

  it('is taller for a bigger day, on either side of the line', () => {
    fc.assert(
      fc.property(fc.array(aDay, { minLength: 1, maxLength: 20 }), days => {
        const plot = plotOf(days, HEIGHT);
        const sorted = [...days].sort((left, right) => Math.abs(left) - Math.abs(right));

        for (let index = 1; index < sorted.length; index += 1) {
          const smaller = sorted[index - 1]!;
          const bigger = sorted[index]!;

          // Only comparable on the same side: the two sides have different
          // room, which is the whole point of the line's position.
          if (smaller < 0 !== bigger < 0) continue;

          expect(barHeight(plot, bigger)).toBeGreaterThanOrEqual(barHeight(plot, smaller));
        }
      }),
      { numRuns: 300 },
    );
  });
});
