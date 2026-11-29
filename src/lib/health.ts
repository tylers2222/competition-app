/**
 * Screen 7's one job: ask Apple Health to read four types, and nothing else.
 *
 * S7-8: no Health data leaves the phone in this build, and SPEC section 9
 * puts reading Health out of scope entirely. So this file requests
 * authorization and never queries a sample. Keeping the whole HealthKit
 * surface behind these three functions is also what makes the library
 * swappable, which matters while its native dependency is unsettled (see
 * eng-notes.md).
 */
import {
  isHealthDataAvailable,
  requestAuthorization,
} from '@kingstinct/react-native-healthkit';
import { Platform } from 'react-native';

/**
 * S7-2: exactly four read types, and nothing to write. These are the four
 * the spec names: sleep, steps, workouts and the calories eaten.
 *
 * Note this is NOT active energy burned. Screen 7's "Food" row is dietary
 * energy, the calories a food app records, which is what the crew's game
 * scores (SPEC screen 7, "From your food app").
 */
export const HEALTH_READ_TYPES = [
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKQuantityTypeIdentifierStepCount',
  'HKWorkoutTypeIdentifier',
  'HKQuantityTypeIdentifierDietaryEnergyConsumed',
] as const;

/** S7-6: some phones cannot use Health at all, and then Continue just moves on. */
export function isHealthAvailable(): boolean {
  if (Platform.OS !== 'ios') return false;

  try {
    return isHealthDataAvailable();
  } catch {
    return false;
  }
}

/**
 * What came of asking. A refusal is not one of these: Apple does not tell an
 * app whether a read was granted, and a refused type looks exactly like a
 * type with no data (S7-4). That is why the account column means "asked".
 *
 * `failed` is the sheet never opening, which is not the same as asking. S7-5
 * stores the time the request finished, so an account that was never asked
 * must not be marked, or it is never asked again.
 */
export type HealthRequest = 'asked' | 'unavailable' | 'failed';

/**
 * S7-4: whatever the person allows or turns off, closing the sheet goes to
 * screen 8 with no message and no second request. So this resolves either
 * way and never reports a refusal.
 */
export async function requestHealthAccess(): Promise<HealthRequest> {
  if (!isHealthAvailable()) return 'unavailable';

  try {
    await requestAuthorization({ toRead: HEALTH_READ_TYPES });

    return 'asked';
  } catch {
    return 'failed';
  }
}
