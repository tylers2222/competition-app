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

import type { DraftAnswers, PendingJoin, QuestionStep, WeightUnit } from './model';

const onboarding = new SQLiteStorage('first-run.db');

/** The session store Supabase writes to. It satisfies SupportedStorage as is. */
export const sessionStorage = new SQLiteStorage('auth.db');

const KEY = {
  answers: 'answers',
  unit: 'weight-unit',
  pendingJoin: 'pending-join',
  /** A code from a link tapped before sign-in, kept until sign-in finishes (S2-3). */
  pendingInviteCode: 'pending-invite-code',
} as const;

/**
 * Reads are synchronous so the first render already knows where to go. The
 * alternative is a loading flash on every launch, and an onboarding gate that
 * flickers is the one place it is most obvious.
 */
function readJson<T>(key: string): T | null {
  try {
    const raw = onboarding.getItemSync(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    // A value this app cannot parse is a value from an older build. Treat it
    // as absent rather than letting it break the launch.
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    onboarding.setItemSync(key, JSON.stringify(value));
  } catch {
    // Keeping an answer is best effort. Losing it costs one tap; throwing
    // here would lose the screen.
  }
}

function remove(key: string): void {
  try {
    onboarding.removeItemSync(key);
  } catch {
    // As above.
  }
}

export function readAnswers(): DraftAnswers {
  return readJson<DraftAnswers>(KEY.answers) ?? {};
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

export function readPendingJoin(): PendingJoin | null {
  return readJson<PendingJoin>(KEY.pendingJoin);
}

/**
 * S2-4: going back and joining a different crew keeps the answers, and the
 * last crew chosen is the one joined. So this overwrites rather than adds.
 */
export function writePendingJoin(pending: PendingJoin): void {
  writeJson(KEY.pendingJoin, pending);
}

export function clearPendingJoin(): void {
  remove(KEY.pendingJoin);
}

/**
 * X-5: the launch table reopens "the question they left", so each question
 * records itself as it is reached. It only means anything while a Join is
 * pending, which is the only time the launch table asks.
 */
export function rememberStep(step: QuestionStep): void {
  const pending = readPendingJoin();
  if (pending) writePendingJoin({ ...pending, step });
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
