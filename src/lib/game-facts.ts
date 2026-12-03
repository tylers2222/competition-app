/**
 * What a pre-game screen may read from the game `game_board` hands it.
 *
 * `game_board` sends the game that is running, else the one starting next,
 * else **the one that ended last**. The third is a game whose dates are
 * behind us and whose targets are spent, and a screen that read it as if it
 * were next would say "Counting starts Monday 7 Dec." about a Monday that
 * has gone, draw a target line from a finished game, and offer a pot choice
 * that closed weeks ago.
 *
 * So the state decides what is readable, in one place rather than in four
 * screens:
 *
 * - Dates are a promise about a day ahead, so only an upcoming game has any.
 * - Targets are what a day is scored against, so a running game has them too
 *   and only an ended one has none.
 * - The pot is a choice before the start and nothing afterwards.
 * - The time zone and the Health settings are how the phone reads its own
 *   days. They are right whatever the game is doing, and with no game at all
 *   the health task falls back to the device's (the contract).
 */
import type { HealthWindow } from './health-history';
import type { Game, GameBoard } from './scoring';

export type GameAhead = { firstDay: string; lastDay: string };

export type GameFacts = {
  /** The days of the game still to come. Null once one has started. */
  ahead: GameAhead | null;
  /** Whether this game's targets are the ones a day counts against. */
  hasTargets: boolean;
  /** Whether being in or out of the pot is still a choice. */
  potOpen: boolean;
  /** What the phone reads Apple Health with. Null with no game. */
  window: HealthWindow | null;
};

export function gameFacts(game: Game | null): GameFacts {
  if (!game) {
    return { ahead: null, hasTargets: false, potOpen: false, window: null };
  }

  const upcoming = game.state === 'upcoming';

  return {
    ahead: upcoming ? { firstDay: game.first_day, lastDay: game.last_day } : null,
    hasTargets: game.state !== 'ended',
    potOpen: upcoming,
    window: { timeZone: game.time_zone, settings: game.health },
  };
}

/**
 * Whether the caller is a player in the game `game_board` sent.
 *
 * `scoring_config` and `pot_choice_view` both refuse a caller who is not
 * (`plays_game`), and a refusal throws, which would take the whole screen
 * down. The member who is not a player is exactly the one this feature is
 * for: they joined after `start_game()` ran, so they have no targets and no
 * pot, and the screens have to draw them plain numbers rather than an error.
 */
export function playsGame(board: GameBoard): boolean {
  return board.game !== null && board.players.some(player => player.user_id === board.me);
}
