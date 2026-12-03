/**
 * The four Get ready checks, as a pure function of the two reads behind
 * them.
 *
 * The spec's table is four rows, and every one of them is something that
 * would cost points on the first day or a choice the member has to make
 * before it. There is no Notifications row: the app sends none (G-1).
 *
 * Apart from the hook that does the reading, which is `get-ready.ts`, so a
 * property test can drive the rules with no server and no framework
 * (docs/testing.md, Boundary Discipline).
 */
import type { HealthDay } from './health-history';

/** The thing that is missing also says which screen its "Fix" opens. */
export type GetReadyStep =
  | { row: 'sleep_and_steps'; missing: ('sleep' | 'walk')[] }
  | { row: 'food'; missing: 'eat'[] }
  | { row: 'pot'; missing: 'pot'[] }
  | { row: 'goal_and_weight'; missing: ('goal' | 'weight')[] };

/** A step is done when `missing` is empty. A row that does not apply is left out. */
export type GetReadyState =
  | { status: 'checking' }
  /** The server did not answer, so there is no list to show. */
  | { status: 'failed'; retry: () => void }
  | { status: 'ready'; steps: GetReadyStep[] };

/**
 * What the two reads come to. `pot` is null when there is nothing to choose,
 * which is no buy-in, no game (check 12), a game that has ended, or a game
 * this member is not a player in, and that row
 * is then left out rather than shown as done.
 */
export type GetReadyInput = {
  /** The days the phone read. A failed read is no days. */
  days: HealthDay[];
  pot: { in_pot: boolean | null } | null;
  goal: 'cut' | 'bulk' | 'maintain' | null;
  weightKg: number | null;
};

/** The spec's table, in its order. */
export function getReadySteps(input: GetReadyInput): GetReadyStep[] {
  const has = (item: 'sleep' | 'walk' | 'eat') =>
    input.days.some(day => day.values[item] !== undefined);

  const steps: GetReadyStep[] = [
    {
      row: 'sleep_and_steps',
      // Check 16: one of the two missing leaves the row not done, and the
      // row names which one.
      missing: (['sleep', 'walk'] as const).filter(item => !has(item)),
    },
    { row: 'food', missing: has('eat') ? [] : ['eat'] },
  ];

  if (input.pot) {
    steps.push({ row: 'pot', missing: input.pot.in_pot === null ? ['pot'] : [] });
  }

  steps.push({
    row: 'goal_and_weight',
    missing: [
      ...(input.goal === null ? (['goal'] as const) : []),
      ...(input.weightKg === null ? (['weight'] as const) : []),
    ],
  });

  return steps;
}
