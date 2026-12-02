/**
 * Home SPEC journey 4: E-1 to E-3, P-1 to P-4, N-1, N-2, Y-1, Y-3 and B-13.
 *
 * The end of a game is the one moment this schema freezes something, and the
 * pot is the one place it does arithmetic with money. Both are the server's:
 * a member sets their own pot choice, marks their own debt paid and confirms
 * their own, and nothing else (B-13).
 *
 * The pot choice window is a rule in the settings, so these tests set it
 * rather than waiting for a clock, and put it back afterwards.
 */
import { afterAll, describe, expect, it } from 'vitest';

import {
  addDays,
  boardTotal,
  closeDueDays,
  debtsOf,
  endGameNow,
  gameResults,
  makeScoringGame,
  nextGameOf,
  potChoiceOf,
  putMetrics,
  resetSlice2Settings,
  setBuyIn,
  setRepeats,
  setSlice2Settings,
  sql,
  type ScoringGame,
  type TestAccount,
} from './helpers/stack';

afterAll(async () => {
  await resetSlice2Settings();
});

/**
 * A game with `wins` on-target walk days per seat. The seeded days are two
 * apart, so no streak multiplies anything: each one earns the item's six
 * points instead of the two-point penalty a day with no data takes, and a
 * seat with more of them is ahead of a seat with fewer by a fixed amount.
 * Every other item and day is the same for everybody, so the order of the
 * board is the order of `wins`.
 */
async function gameWithTotals(wins: number[], buyInCents = 1000) {
  const game = await makeScoringGame({
    players: wins.length,
    firstDayOffset: -6,
    lastDayOffset: 1,
  });

  await setBuyIn(game.gameId, buyInCents);

  const rows = wins.flatMap((days, seat) =>
    Array.from({ length: days }, (_, index) => ({
      userId: game.players[seat]!.userId,
      item: 'walk',
      localDate: addDays(game.today, -6 + index * 2),
      value: 9400,
    })),
  );

  await putMetrics(rows, game.timeZone);
  await closeDueDays(game.gameId);

  return game;
}

/** Everybody in, while the window is open. */
async function allIn(game: ScoringGame, seats?: number[]) {
  for (const [seat, player] of game.players.entries()) {
    if (seats && !seats.includes(seat)) continue;

    const { data } = await player.client.rpc('set_pot_choice', {
      p_game_id: game.gameId,
      p_in_pot: true,
    });

    expect(data.status).toBe('ok');
  }
}

/** The points one seat has, so a test can read the places it expects. */
async function totalsOf(game: ScoringGame) {
  return Promise.all(game.players.map(player => boardTotal(game.gameId, player.userId)));
}

describe('E-1, E-2: the final points, places and outcomes', () => {
  it('are the ledger sums at the end, and nothing moves after', async () => {
    const game = await gameWithTotals([3, 2, 1, 0]);
    const before = await totalsOf(game);

    // One more on-target walk day is one fewer day with no data, so each seat
    // is clear of the next.
    expect(before[0]!).toBeGreaterThan(before[1]!);
    expect(before[1]!).toBeGreaterThan(before[2]!);
    expect(before[2]!).toBeGreaterThan(before[3]!);

    // Nothing is frozen while it runs.
    expect(await gameResults(game.gameId)).toEqual([]);

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const results = await gameResults(game.gameId);

    expect(results).toHaveLength(4);
    expect(results.map(row => row.place)).toEqual([1, 2, 3, 4]);
    expect(results.map(row => row.outcome)).toEqual(['winner', 'neither', 'neither', 'loser']);
    expect(results[0]!.user_id).toBe(game.players[0]!.userId);
    expect(results[3]!.user_id).toBe(game.players[3]!.userId);

    // E-1: the frozen points are the ledger's, as they stood at the end.
    const after = await totalsOf(game);

    for (const [index, row] of results.entries()) {
      const seat = game.players.findIndex(player => player.userId === row.user_id);

      expect(row.final_points).toBe(after[seat]);
      expect(index).toBeLessThan(4);
    }

    // Idempotent: a second close freezes nothing again.
    const frozenAt = await sql<{ at: string }>(
      'select results_frozen_at::text as at from public.games where id = $1::uuid',
      [game.gameId],
    );

    expect(await closeDueDays(game.gameId)).toBe(0);

    const again = await sql<{ at: string }>(
      'select results_frozen_at::text as at from public.games where id = $1::uuid',
      [game.gameId],
    );

    expect(again[0]!.at).toBe(frozenAt[0]!.at);
    expect(await gameResults(game.gameId)).toEqual(results);
  });

  it('ties share a place, and joint winners each get the outcome', async () => {
    const game = await gameWithTotals([2, 2, 1]);

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const results = await gameResults(game.gameId);

    expect(results.map(row => row.place)).toEqual([1, 1, 2]);
    expect(results.filter(row => row.outcome === 'winner')).toHaveLength(2);
    expect(results.filter(row => row.outcome === 'loser')).toHaveLength(1);
  });

  it('a game everybody tied has joint winners and no last place', async () => {
    const game = await gameWithTotals([1, 1, 1]);

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const results = await gameResults(game.gameId);

    expect(results.map(row => row.place)).toEqual([1, 1, 1]);
    expect(results.every(row => row.outcome === 'winner')).toBe(true);
  });

  it('J4.1 reads the places, and is shown once per player', async () => {
    const game = await gameWithTotals([2, 1, 0]);

    await setSlice2Settings({ potWindow: 'game_end' });
    await allIn(game);
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const { data: result } = await game.players[2]!.client.rpc('game_result', {
      p_game_id: game.gameId,
    });

    expect(result.game.state).toBe('ended');
    expect(result.game.results_frozen_at).not.toBeNull();
    expect(result.players).toHaveLength(3);
    expect(result.players[0].outcome).toBe('winner');
    expect(result.players[0].in_pot).toBe(true);
    expect(result.pot.players_in_pot).toBe(3);
    expect(result.pot.total_cents).toBe(3000);
    expect(result.seen_at).toBeNull();
    expect(result.my_debts.owing).toHaveLength(1);
    expect(result.next_game).toBeNull();

    const { data: marked } = await game.players[2]!.client.rpc('mark_game_result_seen', {
      p_game_id: game.gameId,
    });

    expect(marked.status).toBe('ok');

    const { data: again } = await game.players[2]!.client.rpc('game_result', {
      p_game_id: game.gameId,
    });

    expect(again.seen_at).not.toBeNull();

    // Each player has their own copy of that fact.
    const { data: theirs } = await game.players[0]!.client.rpc('game_result', {
      p_game_id: game.gameId,
    });

    expect(theirs.seen_at).toBeNull();
  });
});

describe('P-1, P-2, N-2: the pot, split to the cent', () => {
  it('three joint winners split a $10 buy-in and the leftover cent goes by name', async () => {
    // Priya, Tyler and Jonas tie for first; Dan is last and in the pot.
    const game = await gameWithTotals([1, 1, 1, 0]);

    await setSlice2Settings({ potWindow: 'game_end' });
    await allIn(game);
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const debts = await debtsOf(game.gameId);
    const names = new Map(game.players.map((player, seat) => [player.userId, seat]));

    // Only the one non-winner pays, and they pay each winner a share.
    expect(debts).toHaveLength(3);
    expect(new Set(debts.map(debt => debt.payer_user_id))).toEqual(
      new Set([game.players[3]!.userId]),
    );
    expect(debts.reduce((sum, debt) => sum + debt.amount_cents, 0)).toBe(1000);

    // 1000 over three is 333 each with one cent left, and the leftover goes to
    // the winners in name order: Jonas, Priya, Tyler.
    const bySeat = new Map(debts.map(debt => [names.get(debt.payee_user_id), debt.amount_cents]));

    expect(bySeat.get(2)).toBe(334);
    expect(bySeat.get(0)).toBe(333);
    expect(bySeat.get(1)).toBe(333);
    expect(debts.every(debt => debt.currency === 'USD')).toBe(true);
  });

  it('one winner takes the whole pot, and a player out of it owes nothing', async () => {
    const game = await gameWithTotals([2, 1, 1]);

    await setSlice2Settings({ potWindow: 'game_end' });
    // Priya and Tyler are in; Jonas plays for the title only.
    await allIn(game, [0, 1]);

    const { data: out } = await game.players[2]!.client.rpc('set_pot_choice', {
      p_game_id: game.gameId,
      p_in_pot: false,
    });

    expect(out.status).toBe('ok');

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const debts = await debtsOf(game.gameId);

    expect(debts).toHaveLength(1);
    expect(debts[0]!.payer_user_id).toBe(game.players[1]!.userId);
    expect(debts[0]!.payee_user_id).toBe(game.players[0]!.userId);
    expect(debts[0]!.amount_cents).toBe(1000);

    // J4.2's card: the winner takes their own stake plus what is owed to them.
    const { data: view } = await game.players[1]!.client.rpc('debt_view', {
      p_debt_id: debts[0]!.id,
    });

    expect(view.i_am).toBe('payer');
    expect(view.pot.players).toBe(3);
    expect(view.pot.players_in_pot).toBe(2);
    expect(view.pot.payee_takes_cents).toBe(2000);
    expect(view.amount_cents).toBe(1000);
    // P-4: nothing on this screen holds or moves money.
    expect(Object.keys(view.pot).sort()).toEqual([
      'buy_in_cents',
      'currency',
      'payee_takes_cents',
      'players',
      'players_in_pot',
    ]);
  });

  it('P-2: with no winner in the pot, the best-placed players in it take it', async () => {
    const game = await gameWithTotals([3, 2, 1]);

    await setSlice2Settings({ potWindow: 'game_end' });
    // The winner stays out; second and third place are in.
    await allIn(game, [1, 2]);

    const { data: out } = await game.players[0]!.client.rpc('set_pot_choice', {
      p_game_id: game.gameId,
      p_in_pot: false,
    });

    expect(out.status).toBe('ok');

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const debts = await debtsOf(game.gameId);

    // Third place owes second place the whole buy-in, and the winner is not
    // in it at all.
    expect(debts).toHaveLength(1);
    expect(debts[0]!.payer_user_id).toBe(game.players[2]!.userId);
    expect(debts[0]!.payee_user_id).toBe(game.players[1]!.userId);
    expect(debts[0]!.amount_cents).toBe(1000);
  });

  it('N-2: the amount is the game s, and a game with no buy-in has no pot', async () => {
    const game = await gameWithTotals([2, 1], 2500);

    await setSlice2Settings({ potWindow: 'game_end' });
    await allIn(game);
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const debts = await debtsOf(game.gameId);

    expect(debts).toHaveLength(1);
    expect(debts[0]!.amount_cents).toBe(2500);

    const free = await gameWithTotals([2, 1], 0);

    const { data: noPot } = await free.players[0]!.client.rpc('set_pot_choice', {
      p_game_id: free.gameId,
      p_in_pot: true,
    });

    expect(noPot.status).toBe('no_pot');

    await endGameNow(free.gameId);
    await closeDueDays(free.gameId);

    expect(await debtsOf(free.gameId)).toEqual([]);
  });
});

describe('P-3, P-4, B-13: settling up', () => {
  it('only the payer marks it paid, and only the payee confirms, and only then', async () => {
    const game = await gameWithTotals([2, 1]);

    await setSlice2Settings({ potWindow: 'game_end' });
    await allIn(game);
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const [debt] = await debtsOf(game.gameId);
    const [winner, payer] = game.players;

    // The payee cannot confirm before it is marked (P-3).
    const { data: early } = await winner!.client.rpc('confirm_debt', { p_debt_id: debt!.id });

    expect(early.status).toBe('not_marked');

    // And cannot mark it on the payer's behalf.
    const { data: notMine } = await winner!.client.rpc('mark_debt_paid', {
      p_debt_id: debt!.id,
    });

    expect(notMine.status).toBe('not_allowed');

    const { data: marked } = await payer!.client.rpc('mark_debt_paid', { p_debt_id: debt!.id });

    expect(marked.status).toBe('ok');

    // The payer cannot confirm their own payment.
    const { data: ownConfirm } = await payer!.client.rpc('confirm_debt', {
      p_debt_id: debt!.id,
    });

    expect(ownConfirm.status).toBe('not_allowed');

    const { data: confirmed } = await winner!.client.rpc('confirm_debt', {
      p_debt_id: debt!.id,
    });

    expect(confirmed.status).toBe('ok');

    const [settled] = await debtsOf(game.gameId);

    expect(settled!.marked_paid_at).not.toBeNull();
    expect(settled!.confirmed_at).not.toBeNull();

    // Marking again changes nothing.
    const first = settled!.marked_paid_at;

    await payer!.client.rpc('mark_debt_paid', { p_debt_id: debt!.id });

    const [twice] = await debtsOf(game.gameId);

    expect(twice!.marked_paid_at).toBe(first);
  });

  it('B-13: results, debts and outcomes are the server s to write', async () => {
    const game = await gameWithTotals([2, 1]);

    await setSlice2Settings({ potWindow: 'game_end' });
    await allIn(game);
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const [debt] = await debtsOf(game.gameId);
    const [winner, payer] = game.players;

    const writes = [
      payer!.client.from('game_results').insert({
        game_id: game.gameId,
        user_id: payer!.userId,
        final_points: 9999,
        place: 1,
        outcome: 'winner',
      }),
      payer!.client.from('game_results').update({ place: 1 }).eq('game_id', game.gameId),
      payer!.client.from('debts').insert({
        game_id: game.gameId,
        payer_user_id: winner!.userId,
        payee_user_id: payer!.userId,
        amount_cents: 1000,
        currency: 'USD',
      }),
      payer!.client
        .from('debts')
        .update({ confirmed_at: new Date().toISOString() })
        .eq('id', debt!.id),
      payer!.client.from('pot_choices').insert({
        game_id: game.gameId,
        user_id: winner!.userId,
        in_pot: false,
      }),
    ];

    for (const write of writes) {
      const { error } = await write;

      expect(error).not.toBeNull();
    }

    // And no table path reads them either: row rules with no policy answer
    // nothing even to a player of the game.
    for (const table of ['challenges', 'game_results', 'debts', 'pot_choices']) {
      const { data, error } = await payer!.client.from(table).select('*').limit(1);

      expect(error === null ? data : []).toEqual([]);
    }

    const results = await gameResults(game.gameId);

    // The loser is still the loser, and the debt is still unconfirmed.
    expect(results.find(row => row.user_id === payer!.userId)!.outcome).toBe('loser');
    expect((await debtsOf(game.gameId))[0]!.confirmed_at).toBeNull();
  });

  it('P-4: the debts table holds no payment detail', async () => {
    const columns = await sql<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'debts'
        order by column_name`,
    );

    expect(columns.map(row => row.column_name)).toEqual([
      'amount_cents',
      'confirmed_at',
      'created_at',
      'currency',
      'game_id',
      'id',
      'marked_paid_at',
      'payee_user_id',
      'payer_user_id',
      'updated_at',
    ]);
  });
});

describe('N-1: the pot choice window', () => {
  it('can be changed while it is open, and is closed afterwards', async () => {
    const game = await gameWithTotals([2, 1]);

    try {
      await setSlice2Settings({ potWindow: 'game_end' });

      const { data: view } = await game.me.client.rpc('pot_choice_view', {
        p_game_id: game.gameId,
      });

      expect(view.window_open).toBe(true);
      expect(view.my_choice).toBeNull();
      expect(view.game.buy_in_cents).toBe(1000);
      expect(view.is_first_game).toBe(true);

      await game.me.client.rpc('set_pot_choice', { p_game_id: game.gameId, p_in_pot: true });
      expect(await potChoiceOf(game.gameId, game.me.userId)).toBe(true);

      // Changeable until the window closes.
      await game.me.client.rpc('set_pot_choice', { p_game_id: game.gameId, p_in_pot: false });
      expect(await potChoiceOf(game.gameId, game.me.userId)).toBe(false);

      // The sample rule closes it at the end of the game's first day, which
      // for this game was six days ago.
      await setSlice2Settings({ potWindow: 'first_day_end' });

      const { data: closed } = await game.me.client.rpc('pot_choice_view', {
        p_game_id: game.gameId,
      });

      expect(closed.window_open).toBe(false);

      const { data: refused } = await game.me.client.rpc('set_pot_choice', {
        p_game_id: game.gameId,
        p_in_pot: true,
      });

      expect(refused.status).toBe('window_closed');
      expect(await potChoiceOf(game.gameId, game.me.userId)).toBe(false);
    } finally {
      await resetSlice2Settings();
    }
  });

  it('a player who never chose is out of the pot', async () => {
    const game = await gameWithTotals([2, 1]);

    try {
      await setSlice2Settings({ potWindow: 'game_end' });

      // Only the winner is in; the other never chose at all.
      await allIn(game, [0]);
      await endGameNow(game.gameId);
      await closeDueDays(game.gameId);

      // One player in the pot and nobody to pay them, so no debt exists.
      expect(await debtsOf(game.gameId)).toEqual([]);

      const { data: result } = await game.me.client.rpc('game_result', {
        p_game_id: game.gameId,
      });

      expect(result.pot.players_in_pot).toBe(1);
      expect(result.players.find((p: { in_pot: boolean; place: number }) => p.place === 2).in_pot)
        .toBe(false);
    } finally {
      await resetSlice2Settings();
    }
  });
});

describe('E-3: when games repeat', () => {
  it('the next game exists at the end time, with the same length and buy-in', async () => {
    const game = await gameWithTotals([2, 1], 1500);

    await setRepeats(game.gameId);
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const next = await nextGameOf(game.gameId);

    expect(next).not.toBeNull();
    expect(next!.buy_in_cents).toBe(1500);

    // It starts where the one before it ended, and runs for the same length.
    // Compared in Postgres: timestamptz keeps microseconds, and a JS Date
    // truncates each end to milliseconds, so lengths measured in JS could
    // differ by 1 ms when the database's are equal.
    const [check] = await sql<{ starts_at_end: boolean; same_length: boolean }>(
      `select n.starts_at = p.ends_at as starts_at_end,
              n.ends_at - n.starts_at = p.ends_at - p.starts_at as same_length
         from public.games p, public.games n
        where p.id = $1::uuid and n.id = $2::uuid`,
      [game.gameId, next!.id],
    );

    expect(check).toEqual({ starts_at_end: true, same_length: true });

    // start_game has run on it: it has dates and every player's targets.
    expect(next!.first_day).not.toBeNull();
    expect(next!.last_day).not.toBeNull();

    const [frozen] = await sql<{ participants: number; targets: number }>(
      `select (select count(*)::int from public.game_participants where game_id = $1::uuid)
                as participants,
              (select count(*)::int from public.game_targets where game_id = $1::uuid)
                as targets`,
      [next!.id],
    );

    expect(frozen!.participants).toBe(2);
    expect(frozen!.targets).toBe(12);

    // And only one, however often the close runs.
    await closeDueDays(game.gameId);
    await closeDueDays();

    const [count] = await sql<{ count: number }>(
      'select count(*)::int as count from public.games where previous_game_id = $1::uuid',
      [game.gameId],
    );

    expect(count!.count).toBe(1);

    // J4.1's "Go to the new game".
    const { data: result } = await game.me.client.rpc('game_result', {
      p_game_id: game.gameId,
    });

    expect(result.next_game.id).toBe(next!.id);
  });

  it('a game that does not repeat starts nothing', async () => {
    const game = await gameWithTotals([1, 1]);

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    expect(await nextGameOf(game.gameId)).toBeNull();
  });
});

describe('Y-1, Y-3: You', () => {
  it('a goal or weight change leaves this game s targets alone and sets the next one s', async () => {
    const game = await gameWithTotals([1, 1]);

    const eatTarget = async (gameId: string, who: TestAccount) => {
      const [row] = await sql<{ target: string }>(
        `select t.target::text as target
         from public.game_targets t
         join public.scoring_items i on i.id = t.scoring_item_id
         where t.game_id = $1::uuid and t.user_id = $2::uuid and i.key = 'eat'`,
        [gameId, who.userId],
      );

      return Number(row!.target);
    };

    // 82.4 kg while cutting: 28 kcal per kg, rounded to the 50 grid.
    expect(await eatTarget(game.gameId, game.me)).toBe(2300);

    const { data: saved } = await game.me.client.rpc('set_my_profile', {
      p_goal: 'bulk',
      p_weight_kg: 100,
    });

    expect(saved.status).toBe('ok');

    const { data: profile } = await game.me.client.rpc('my_profile_view', {
      p_crew_id: game.crewId,
    });

    expect(profile.profile.goal).toBe('bulk');
    expect(Number(profile.profile.weight_kg)).toBe(100);
    expect(profile.sources).toHaveLength(5);
    expect(profile.past_games).toBe(0);
    expect(profile.me.user_id).toBe(game.me.userId);

    // Y-1: the running game's targets were frozen when it started.
    expect(await eatTarget(game.gameId, game.me)).toBe(2300);

    await setRepeats(game.gameId);
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const next = await nextGameOf(game.gameId);

    // 100 kg while bulking: 35 kcal per kg.
    expect(await eatTarget(next!.id, game.me)).toBe(3500);

    // Y-3: the game that ended is a past game now, with its winner.
    const { data: past } = await game.me.client.rpc('past_games', { p_crew_id: game.crewId });

    expect(past.games).toHaveLength(1);
    expect(past.games[0].game_id).toBe(game.gameId);
    expect(past.games[0].my_place).toBe(1);
    expect(past.games[0].winners).toHaveLength(2);

    const { data: afterwards } = await game.me.client.rpc('my_profile_view', {
      p_crew_id: game.crewId,
    });

    expect(afterwards.past_games).toBe(1);
  });

  it('a profile write refuses nonsense and reaches nobody else s row', async () => {
    const game = await gameWithTotals([1, 1]);
    const [me, other] = game.players;

    for (const bad of [
      { p_goal: 'ripped', p_weight_kg: null },
      { p_goal: null, p_weight_kg: 10 },
      { p_goal: null, p_weight_kg: 400 },
      { p_goal: null, p_weight_kg: null },
    ]) {
      const { data } = await me!.client.rpc('set_my_profile', bad);

      expect(data.status).toBe('invalid_input');
    }

    await me!.client.rpc('set_my_profile', { p_goal: 'maintain', p_weight_kg: null });

    const [mine] = await sql<{ goal: string; weight_kg: string }>(
      'select goal, weight_kg::text as weight_kg from public.user_profiles where user_id = $1::uuid',
      [me!.userId],
    );

    // The goal changed and the weight the first-run flow saved is still there.
    expect(mine!.goal).toBe('maintain');
    expect(Number(mine!.weight_kg)).toBe(82.4);

    const [theirs] = await sql<{ goal: string }>(
      'select goal from public.user_profiles where user_id = $1::uuid',
      [other!.userId],
    );

    expect(theirs!.goal).toBe('cut');

    // The table itself is still closed to the app (X-7).
    const { error } = await me!.client.from('user_profiles').update({ goal: 'bulk' }).eq('user_id', me!.userId);

    expect(error).not.toBeNull();
  });
});
