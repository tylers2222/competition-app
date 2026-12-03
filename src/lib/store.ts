/**
 * What the phone keeps for itself.
 *
 * X-5: if the app is closed on any screen, the next launch opens where the
 * launch table says, with the answers kept. SPEC section 3 is explicit that
 * the answers to screens 3 to 6 stay on the phone until Goal → Continue, so
 * they are here and not on the server until that one step.
 *
 * Onboarding lives in its own database file, separate from the auth session,
 * so signing out can clear the session without making someone answer the
 * four questions again.
 */
import { SQLiteStorage } from 'expo-sqlite/kv-store';

import { QUESTION_STEPS } from './model';
import type { DraftAnswers, PendingChoice, QuestionStep, WeightUnit } from './model';

const onboarding = new SQLiteStorage('first-run.db');

/** The session store Supabase writes to. It satisfies SupportedStorage as is. */
export const sessionStorage = new SQLiteStorage('auth.db');

const KEY = {
  answers: 'answers',
  unit: 'weight-unit',
  /**
   * Join and create share one slot, so the last choice wins. The key still
   * reads "join" because an older build wrote joins under it, and those
   * values are still decoded (as `kind: 'join'`).
   */
  pendingChoice: 'pending-join',
  /** A code from a link tapped before sign-in, kept until sign-in finishes (S2-3). */
  pendingInviteCode: 'pending-invite-code',
} as const;

/**
 * Reads are synchronous so the first render already knows where to go. The
 * alternative is a loading flash on every launch, and an onboarding gate that
 * flickers is the one place it is most obvious.
 */
function readJson<T>(key: string, decode: (value: Json) => T | null): T | null {
  try {
    const raw = onboarding.getItemSync(key);

    if (!raw) return null;

    const parsed: Json = JSON.parse(raw);

    return decode(parsed);
  } catch {
    // A value this app cannot parse is a value from an older build. Treat it
    // as absent rather than letting it break the launch.
    return null;
  }
}

function writeJson(key: string, value: DraftAnswers | PendingChoice): void {
  try {
    onboarding.setItemSync(key, JSON.stringify(value));
  } catch {
    // Keeping an answer is best effort. Losing it costs one tap; throwing
    // here would lose the screen.
  }
}

// ------------------------------------------------------------ decoding

/**
 * A saved value may come from an older build, so it is decoded field by
 * field on the way in. A field that does not fit is dropped, which the
 * launch table then treats as "not answered yet".
 */
type Json = string | number | boolean | null | Json[] | JsonObject;

type JsonObject = { [key: string]: Json };

function isJsonObject(value: Json): value is JsonObject {
  return value instanceof Object && !Array.isArray(value);
}

function isFiniteNumber(value: Json | undefined): value is number {
  return Number.isFinite(value);
}

function isText(value: Json | undefined): value is string {
  return String(value) === value;
}

function decodeAnswers(value: Json): DraftAnswers | null {
  if (!isJsonObject(value)) return null;

  const answers: DraftAnswers = {};

  const { birthYear, sex, weightKg, goal } = value;

  if (isFiniteNumber(birthYear)) answers.birthYear = birthYear;

  if (sex === 'female' || sex === 'male') answers.sex = sex;

  if (isFiniteNumber(weightKg)) answers.weightKg = weightKg;

  if (goal === 'cut' || goal === 'bulk') answers.goal = goal;

  return answers;
}

/**
 * A value with no `kind` was written by a build that only knew about
 * joining, so it is read as a join. Anything whose fields do not fit is
 * dropped, which the launch table then treats as "no choice made".
 */
function decodePendingChoice(value: Json): PendingChoice | null {
  if (!isJsonObject(value)) return null;

  const { kind, openingId, crewId, crewName, inviterFirstName, name, step } = value;

  const knownStep = QUESTION_STEPS.find(candidate => candidate === step);

  if (!knownStep) return null;

  if (kind === 'create') {
    return isText(name) ? { kind: 'create', name, step: knownStep } : null;
  }

  if (!isText(openingId) || !isText(crewId) || !isText(crewName)) return null;

  return {
    kind: 'join',
    openingId,
    crewId,
    crewName,
    // A join written by an older build has no name, and the message has a
    // sentence for that case.
    inviterFirstName: isText(inviterFirstName) ? inviterFirstName : null,
    step: knownStep,
  };
}

function remove(key: string): void {
  try {
    onboarding.removeItemSync(key);
  } catch {
    // As above.
  }
}

export function readAnswers(): DraftAnswers {
  return readJson(KEY.answers, decodeAnswers) ?? {};
}

export function writeAnswers(answers: DraftAnswers): void {
  writeJson(KEY.answers, answers);
}

export function patchAnswers(patch: DraftAnswers): DraftAnswers {
  const next = { ...readAnswers(), ...patch };
  writeAnswers(next);

  return next;
}

export function clearAnswers(): void {
  remove(KEY.answers);
}

/** S5-4: the chosen unit is kept on the phone to show weights later. */
export function readUnit(): WeightUnit | null {
  const raw = onboarding.getItemSync(KEY.unit);

  return raw === 'kg' || raw === 'lb' ? raw : null;
}

export function writeUnit(unit: WeightUnit): void {
  try {
    onboarding.setItemSync(KEY.unit, unit);
  } catch {
    // As above.
  }
}

export function readPendingChoice(): PendingChoice | null {
  return readJson(KEY.pendingChoice, decodePendingChoice);
}

/**
 * S2-4: going back and choosing a different crew keeps the answers, and the
 * last choice is the one that happens. So this overwrites rather than adds,
 * which is also what lets Start a crew replace a half-made join.
 */
export function writePendingChoice(pending: PendingChoice): void {
  writeJson(KEY.pendingChoice, pending);
}

export function clearPendingChoice(): void {
  remove(KEY.pendingChoice);
}

/**
 * X-5: the launch table reopens "the question they left", so each question
 * records itself as it is reached. It only means anything while a choice is
 * pending, which is the only time the launch table asks.
 */
export function rememberStep(step: QuestionStep): void {
  const pending = readPendingChoice();

  if (pending) writePendingChoice({ ...pending, step });
}

export function readPendingInviteCode(): string | null {
  return onboarding.getItemSync(KEY.pendingInviteCode);
}

export function writePendingInviteCode(code: string): void {
  try {
    onboarding.setItemSync(KEY.pendingInviteCode, code);
  } catch {
    // As above.
  }
}

export function clearPendingInviteCode(): void {
  remove(KEY.pendingInviteCode);
}
