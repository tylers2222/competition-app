/**
 * Home SPEC 6.6 and W-1: each "what waits" row shows exactly while its
 * condition holds, and disappears when it ends.
 *
 * There is no "dismissed" column anywhere, so each row ends because the thing
 * it was waiting for happened: the vote was cast, the stage closed, the result
 * was opened, the request was answered and read, the debt was marked and
 * confirmed, the pot was chosen.
 */
import { afterAll, describe, expect, it } from 'vitest';

import {
  addDays,
  closeDueDays,
  debtsOf,
  endGameNow,
  expireChallengeStage,
  makeScoringGame,
  putMetrics,
  resetSlice2Settings,
  scoredDay,
  setBuyIn,
  setSlice2Settings,
  type TestAccount,
} from './helpers/stack';

afterAll(async () => {
  await resetSlice2Settings();
});

type Row = { kind: string; deadline_at: string | null };

type Waits = { rows: Row[]; result_unseen: boolean; pot_choice_unseen: boolean };

async function whatWaits(player: TestAccount, gameId: string): Promise<Waits> {
  const { data, error } = await player.client.rpc('what_waits', { p_game_id: gameId });

  expect(error).toBeNull();

  // SAFETY: what_waits answers one object with a `rows` array and the two
  // flags, and the error was null, so the call reached it.
  return data as Waits;
}

async function waiting(player: TestAccount, gameId: string): Promise<Row[]> {
  return (await whatWaits(player, gameId)).rows;
}

function kinds(rows: Row[]): string[] {
  return rows.map(row => row.kind);
}

describe('W-1: the challenge rows', () => {
  it('each one is there for the player it waits on, and goes when it is answered', async () => {
    const game = await makeScoringGame({ players: 3 });
    const day = addDays(game.today, -2);
    const [asker, challenged, third] = game.players;

    await putMetrics(
      [{ userId: challenged!.userId, item: 'walk', localDate: day, value: 9400 }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const scored = await scoredDay(game.gameId, challenged!.userId, 'walk', day);

    // Nothing waits for anybody yet: no challenge, no request, no buy-in.
    expect(await waiting(asker!, game.gameId)).toEqual([]);

    const { data: opened } = await asker!.client.rpc('ask_challenge', {
      p_scored_item_id: scored!.id,
    });

    // The asker has already voted, so only the third player is waited on, and
    // the challenged person has no vote at all (C-8).
    expect(kinds(await waiting(asker!, game.gameId))).toEqual([]);
    expect(kinds(await waiting(challenged!, game.gameId))).toEqual([]);

    const theirRows = await waiting(third!, game.gameId);

    expect(kinds(theirRows)).toEqual(['challenge_vote']);
    expect(theirRows[0]!.deadline_at).not.toBeNull();

    await third!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    // Both voted, so the asking stage closed and the proof stage opened: now
    // the challenged person is the one being waited on (J2.4).
    expect(kinds(await waiting(third!, game.gameId))).toEqual([]);
    expect(kinds(await waiting(challenged!, game.gameId))).toEqual(['challenge_proof']);

    await challenged!.client.rpc('send_challenge_proof', {
      p_challenge_id: opened.challenge_id,
      p_body: 'It was a real walk.',
      p_photo_path: null,
    });

    // And the vote on the proof waits on everybody but them (J2.6).
    expect(kinds(await waiting(challenged!, game.gameId))).toEqual([]);
    expect(kinds(await waiting(asker!, game.gameId))).toEqual(['challenge_proof_vote']);
    expect(kinds(await waiting(third!, game.gameId))).toEqual(['challenge_proof_vote']);

    await expireChallengeStage(opened.challenge_id);
    await closeDueDays(game.gameId);

    // Closed: the result waits for every player, once, until they open it
    // (J2.7).
    for (const player of [asker!, challenged!, third!]) {
      const rows = await waiting(player, game.gameId);

      expect(kinds(rows)).toEqual(['challenge_result']);
      expect(rows[0]!.deadline_at).toBeNull();
    }

    await asker!.client.rpc('mark_challenge_result_seen', {
      p_challenge_id: opened.challenge_id,
    });

    expect(kinds(await waiting(asker!, game.gameId))).toEqual([]);
    expect(kinds(await waiting(third!, game.gameId))).toEqual(['challenge_result']);

    // And it is gone for everybody once the game has ended.
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    expect(kinds(await waiting(third!, game.gameId))).toEqual([]);
  });
});

describe('W-1: the data request rows', () => {
  it('wait on the owner, then on the requester, and end when each is read', async () => {
    const game = await makeScoringGame({ players: 3 });
    const [requester, owner, third] = game.players;

    await putMetrics(
      [{ userId: owner!.userId, item: 'sleep', localDate: game.today, value: 400 }],
      game.timeZone,
    );

    const { data: opened } = await requester!.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner!.userId,
      p_item: 'sleep',
      p_period: 'today',
    });

    expect(opened.status).toBe('ok');

    const ownerRows = await waiting(owner!, game.gameId);

    expect(kinds(ownerRows)).toEqual(['data_request']);
    expect(ownerRows[0]!.deadline_at).not.toBeNull();
    expect(kinds(await waiting(requester!, game.gameId))).toEqual([]);
    expect(kinds(await waiting(third!, game.gameId))).toEqual([]);

    await owner!.client.rpc('answer_data_request', {
      p_request_id: opened.request_id,
      p_answer: 'shown',
    });

    // Answered: nothing waits on the owner, and the answer waits on the
    // requester until they open it.
    expect(kinds(await waiting(owner!, game.gameId))).toEqual([]);
    expect(kinds(await waiting(requester!, game.gameId))).toEqual(['data_request_answered']);

    await requester!.client.rpc('shown_data', { p_request_id: opened.request_id });

    expect(kinds(await waiting(requester!, game.gameId))).toEqual([]);
  });

  it('a decline is read by opening the owner s game', async () => {
    const game = await makeScoringGame({ players: 3 });
    const [requester, owner] = game.players;

    const { data: opened } = await requester!.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner!.userId,
      p_item: 'walk',
      p_period: 'today',
    });

    await owner!.client.rpc('answer_data_request', {
      p_request_id: opened.request_id,
      p_answer: 'declined',
    });

    expect(kinds(await waiting(requester!, game.gameId))).toEqual(['data_request_answered']);

    await requester!.client.rpc('member_game', {
      p_game_id: game.gameId,
      p_user_id: owner!.userId,
    });

    expect(kinds(await waiting(requester!, game.gameId))).toEqual([]);
  });
});

describe('W-1: the pot and the debts', () => {
  it('the pot choice waits while its window is open and nothing is chosen', async () => {
    const game = await makeScoringGame({ players: 2 });

    try {
      await setSlice2Settings({ potWindow: 'game_end' });
      await setBuyIn(game.gameId, 1000);

      const rows = await waiting(game.me, game.gameId);

      expect(kinds(rows)).toEqual(['pot_choice']);
      expect(rows[0]!.deadline_at).not.toBeNull();

      await game.me.client.rpc('set_pot_choice', { p_game_id: game.gameId, p_in_pot: false });

      expect(kinds(await waiting(game.me, game.gameId))).toEqual([]);

      // The other player still has to choose.
      expect(kinds(await waiting(game.players[1]!, game.gameId))).toEqual(['pot_choice']);

      // And once the window has closed, nobody is asked again (N-1).
      await setSlice2Settings({ potWindow: 'first_day_end' });

      expect(kinds(await waiting(game.players[1]!, game.gameId))).toEqual([]);
    } finally {
      await resetSlice2Settings();
    }
  });

  it('J4.3 opens itself once per player and per game, and that outlives a run', async () => {
    const game = await makeScoringGame({ players: 2 });
    const [me, other] = game.players;

    try {
      await setSlice2Settings({ potWindow: 'game_end' });
      await setBuyIn(game.gameId, 1000);

      const first = await whatWaits(me!, game.gameId);

      expect(first.pot_choice_unseen).toBe(true);

      const { data: marked } = await me!.client.rpc('mark_pot_choice_seen', {
        p_game_id: game.gameId,
      });

      expect(marked.status).toBe('ok');

      const second = await whatWaits(me!, game.gameId);

      expect(second.pot_choice_unseen).toBe(false);
      // The row itself stays until the choice is made: the screen showing
      // once is not the same fact as something waiting (W-1).
      expect(kinds(second.rows)).toEqual(['pot_choice']);

      const { data: view } = await me!.client.rpc('pot_choice_view', {
        p_game_id: game.gameId,
      });

      expect(view.seen_at).not.toBeNull();

      // Idempotent: marking it again keeps the first time.
      await me!.client.rpc('mark_pot_choice_seen', { p_game_id: game.gameId });

      const { data: again } = await me!.client.rpc('pot_choice_view', {
        p_game_id: game.gameId,
      });

      expect(again.seen_at).toBe(view.seen_at);

      // Each player has their own copy of that fact, and a choice made is a
      // screen that has no reason to open either.
      expect((await whatWaits(other!, game.gameId)).pot_choice_unseen).toBe(true);

      await other!.client.rpc('set_pot_choice', { p_game_id: game.gameId, p_in_pot: false });

      expect((await whatWaits(other!, game.gameId)).pot_choice_unseen).toBe(false);

      // And nothing opens once the window has closed.
      await setSlice2Settings({ potWindow: 'first_day_end' });

      const closed = await whatWaits(other!, game.gameId);

      expect(closed.pot_choice_unseen).toBe(false);
      expect(kinds(closed.rows)).toEqual([]);
    } finally {
      await resetSlice2Settings();
    }
  });

  it('a debt waits on the payer, then on the payee', async () => {
    const game = await makeScoringGame({ players: 2 });

    try {
      await setSlice2Settings({ potWindow: 'game_end' });
      await setBuyIn(game.gameId, 1000);
      await putMetrics(
        [{ userId: game.me.userId, item: 'walk', localDate: addDays(game.today, -2), value: 9400 }],
        game.timeZone,
      );
      await closeDueDays(game.gameId);

      for (const player of game.players) {
        await player.client.rpc('set_pot_choice', { p_game_id: game.gameId, p_in_pot: true });
      }

      await endGameNow(game.gameId);
      await closeDueDays(game.gameId);

      const [debt] = await debtsOf(game.gameId);
      const [winner, payer] = game.players;

      expect(debt!.payer_user_id).toBe(payer!.userId);

      const payerRows = await waiting(payer!, game.gameId);

      expect(kinds(payerRows)).toEqual(['debt_owed']);
      expect(payerRows[0]!.deadline_at).toBeNull();
      expect(kinds(await waiting(winner!, game.gameId))).toEqual([]);

      await payer!.client.rpc('mark_debt_paid', { p_debt_id: debt!.id });

      // Now it waits on the person who was paid, to say they got it.
      expect(kinds(await waiting(payer!, game.gameId))).toEqual([]);
      expect(kinds(await waiting(winner!, game.gameId))).toEqual(['debt_confirm']);

      await winner!.client.rpc('confirm_debt', { p_debt_id: debt!.id });

      expect(kinds(await waiting(winner!, game.gameId))).toEqual([]);
    } finally {
      await resetSlice2Settings();
    }
  });
});

describe('W-1: the order of the rows', () => {
  it('soonest deadline first, and the rows with none last', async () => {
    const game = await makeScoringGame({ players: 3 });
    const day = addDays(game.today, -2);
    const [asker, challenged, third] = game.players;

    try {
      await setSlice2Settings({ potWindow: 'game_end', askingHours: 10, requestHours: 2 });
      await setBuyIn(game.gameId, 1000);

      await putMetrics(
        [{ userId: challenged!.userId, item: 'walk', localDate: day, value: 9400 }],
        game.timeZone,
      );
      await closeDueDays(game.gameId);

      const scored = await scoredDay(game.gameId, challenged!.userId, 'walk', day);

      // A vote closing in ten hours, a request for them closing in two, and
      // a pot choice open until the game ends in about a day.
      await asker!.client.rpc('ask_challenge', { p_scored_item_id: scored!.id });

      const { data: request } = await asker!.client.rpc('ask_data_request', {
        p_game_id: game.gameId,
        p_owner_user_id: challenged!.userId,
        p_item: 'sleep',
        p_period: 'today',
      });

      expect(request.status).toBe('ok');

      const rows = await waiting(third!, game.gameId);

      // The third player: the vote (10 h) and the pot choice (the game end).
      expect(kinds(rows)).toEqual(['challenge_vote', 'pot_choice']);

      const ordered = rows.map(row => row.deadline_at!);

      expect(new Date(ordered[0]!).getTime()).toBeLessThan(new Date(ordered[1]!).getTime());

      // The challenged person: the request for them (2 h) before their own
      // pot choice.
      expect(kinds(await waiting(challenged!, game.gameId))).toEqual([
        'data_request',
        'pot_choice',
      ]);
    } finally {
      await resetSlice2Settings();
    }
  });
});
