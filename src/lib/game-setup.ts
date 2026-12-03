/**
 * Game setup: the shapes and the calls the game screens make.
 *
 * Contract only. Every function below throws until the slice that owns it
 * fills in the body against `supabase/migrations/20261203120000_game_setup.sql`.
 * The rules are in ~/scratch/game-setup/SPEC.md, sections 4 and 6.
 *
 * Why a module of its own and not `backend.ts`: four slices build this
 * feature at the same time, and `backend.ts` is one file they would all have
 * to edit. The crew and invite calls are in `crew-setup.ts` for the same
 * reason. SPEC 7.5 still holds: no screen imports `supabase` or names a
 * table, it calls one of these.
 *
 * Refusals are a discriminated union rather than a status string, so a
 * screen that reads `result.gameId` has to have narrowed to `ok` first, and
 * a refusal the copy does not answer yet is a typecheck failure rather than
 * a blank alert.
 */

// ------------------------------------------------------------------- shapes

/** `public.setup_view(p_crew_id)`, one jsonb object. */
export type SetupView = {
  /** Null when the caller is not a current member of this crew. */
  crew: SetupCrew | null;
  /** Null when the crew has no upcoming or running game (SPEC 9.3). */
  game: SetupGame | null;
  /** C-3: the crew's one working link. Null when the caller may not see it. */
  invite: SetupInvite | null;
  /** 3a: any member, when there is no game. */
  i_may_set_up: boolean;
};

export type SetupCrew = {
  id: string;
  name: string;
  member_count: number;
  i_am_owner: boolean;
};

export type SetupGame = {
  id: string;
  state: 'upcoming' | 'running';
  /** G-2: local dates in `time_zone`, never times. */
  first_day: string;
  last_day: string;
  time_zone: string;
  /** G-5. Zero means no pot. */
  buy_in_cents: number;
  /** ISO 4217. */
  currency: string;
  repeats: boolean;
  /** Null for a game a script or the repeat made (SPEC 9.2). */
  created_by_first_name: string | null;
  /** 3a: the creator or the crew's owner, before the start. */
  i_may_cancel: boolean;
  /** G-6: any member, until the game ends. */
  i_may_set_repeats: boolean;
};

export type SetupInvite = {
  code: string;
  created_at: string;
};

/**
 * What the four rows on Home send. There is no default buy-in here: the
 * amount the screen opens on ($0 or $10) is still open with Tyler, so the
 * screen decides it and always sends one.
 */
export type GameSetupInput = {
  crewId: string;
  /** Local dates, `YYYY-MM-DD`, in `timeZone`. */
  firstDay: string;
  lastDay: string;
  buyInCents: number;
  currency: string;
  repeats: boolean;
  /** 3d: the creator's phone zone. */
  timeZone: string;
};

// ------------------------------------------------------------------ results

/** SPEC section 6, the refusals `set_up_game` can answer with. */
export type SetUpGameRefusal =
  | 'not_member'
  | 'game_exists'
  | 'start_passed'
  | 'invalid_dates'
  | 'invalid_buy_in'
  | 'unknown_time_zone';

export type SetUpGameResult =
  | { status: 'ok'; gameId: string }
  /** `game_exists` carries the game that won, so Home can show it. */
  | { status: 'game_exists'; gameId: string }
  | { status: Exclude<SetUpGameRefusal, 'game_exists'> };

export type CancelGameResult =
  | { status: 'ok' }
  | { status: 'not_found' | 'not_allowed' | 'already_started' };

export type SetRepeatsResult =
  | { status: 'ok' }
  | { status: 'not_found' | 'not_allowed' | 'game_over' };

// -------------------------------------------------------------------- calls

/** `public.setup_view`. Never raises for a stale crew id; `crew` is null. */
export async function setupView(_crewId: string): Promise<SetupView> {
  throw new Error('not implemented: setupView');
}

/** `public.set_up_game`. One tap on "Set the game" (frame screen 1). */
export async function setUpGame(_input: GameSetupInput): Promise<SetUpGameResult> {
  throw new Error('not implemented: setUpGame');
}

/** `public.cancel_game`. "Cancel this game" on the crew screen (G-8). */
export async function cancelGame(_gameId: string): Promise<CancelGameResult> {
  throw new Error('not implemented: cancelGame');
}

/** `public.set_game_repeats`. The "Go again" switch (G-6). */
export async function setGameRepeats(
  _gameId: string,
  _repeats: boolean,
): Promise<SetRepeatsResult> {
  throw new Error('not implemented: setGameRepeats');
}
