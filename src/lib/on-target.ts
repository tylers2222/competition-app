/**
 * Whether one of the member's own days is on target, decided the way the
 * server decides it.
 *
 * N-4: "On target" before a game starts uses the same test as the score, so a
 * square on Home and a bar on the item screen agree with the points the day
 * would earn once counting begins. That test is the `'day'` branch of
 * `score_input` in `supabase/migrations/20261130120000_home_scoring.sql`: put
 * the value on the item's grid, refuse anything past the safe floor or the
 * safe ceiling, then compare against the band when the target has one and
 * against the target alone when it does not.
 *
 * Nothing here holds a target, a limit or a grid. Every number comes from
 * `scoring_config`, which is why an item the member has no target for answers
 * null and no screen draws a line for it (N-3, N-5).
 *
 * The units line up with no conversion: `scoring_items.unit` is minutes,
 * steps, metres or kcal, and `readGameTotals` reads sleep in minutes, walk in
 * steps, gym in minutes, run in metres and eat in kcal.
 */
import type { ItemKey } from './scoring';

/**
 * An item's no-drift grid. `scoring_config` sends `rounding_step` with every
 * item and the column is `not null`, but `ScoringItem` in `src/lib/scoring.ts`
 * does not transcribe it, so it is optional here: a config that carries no
 * grid for the item has none to round to.
 */
export type GridItem = {
  key: ItemKey;
  rounding_step?: number;
};

/**
 * One of the member's own targets, with the safe floor and the safe ceiling
 * that `Target` in `src/lib/scoring.ts` does not transcribe. Either is null
 * for an item with no limit on that side, as the column reads.
 */
export type SafeTarget = {
  target: number;
  target_max: number | null;
  safe_min?: number | null;
  safe_max?: number | null;
};

/**
 * What this test reads of `scoring_config`. A `ScoringConfig` is one of
 * these, so a screen passes what `scoringConfig(gameId)` returned.
 */
export type DayScoringConfig = {
  items: readonly GridItem[];
  my_targets: Partial<Record<ItemKey, SafeTarget>>;
};

/**
 * True when the day's value would score as on target, false when it would
 * not, and null when the member has no target for this item.
 *
 * A food day over the band is not on target, and neither is a day past a safe
 * limit, however far it beats the target (DM step 3).
 */
export function dayOnTarget(
  config: DayScoringConfig,
  item: ItemKey,
  value: number,
): boolean | null {
  const target = config.my_targets[item];

  if (!target) return null;

  const rounded = onGrid(value, config.items.find(entry => entry.key === item)?.rounding_step);

  if (target.safe_min != null && rounded < target.safe_min) return false;

  if (target.safe_max != null && rounded > target.safe_max) return false;

  // A band, which is how eat is set from goal and weight. Over it counts the
  // same as under it.
  if (target.target_max != null) {
    return rounded >= target.target && rounded <= target.target_max;
  }

  return rounded >= target.target;
}

/**
 * The value on the item's grid, as `score_input` puts it there: 6 h 02 and
 * 6 h 04 are the same input (DM "No drift", step 1).
 *
 * Postgres rounds a numeric half away from zero and divides it exactly. Both
 * a Health value and `rounding_step`, a `numeric(10,2)`, are whole hundredths
 * of their unit, so this counts in hundredths and compares two integers
 * rather than trusting a float division to land exactly on a half.
 */
function onGrid(value: number, step: number | undefined): number {
  if (step === undefined || step <= 0) return value;

  const grid = Math.round(step * 100);
  const units = Math.round(value * 100);
  const whole = Math.floor(Math.abs(units) / grid);
  const over = Math.abs(units) - whole * grid;
  const steps = over * 2 >= grid ? whole + 1 : whole;

  return (Math.sign(units) * steps * grid) / 100;
}
