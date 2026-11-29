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
 * S7-4: whatever the person allows or turns off, closing the sheet goes to
 * screen 8 with no message and no second request. So this resolves either
 * way and never reports a refusal.
 *
 * It could not report one honestly in any case: Apple does not tell an app
 * whether a read was granted. A refused type looks exactly like a type with
 * no data, which is why the account column means "asked", not "allowed".
 */
export async function requestHealthAccess(): Promise<void> {
  if (!isHealthAvailable()) return;

  try {
    await requestAuthorization({ toRead: HEALTH_READ_TYPES });
  } catch {
    // The sheet failing to open must not strand the person on screen 7.
  }
}
