/**
 * Home SPEC journey 3, R-1 to R-7: asking to see one of another player's
 * numbers.
 *
 * Points are public and numbers are private, so this is the one path that
 * opens a number to somebody else — one owner, one item, one period, fixed at
 * the moment of asking, and only because the owner said yes. The decline is
 * the public half: the crew sees that it happened and no points change.
 */
import { afterAll, describe, expect, it } from 'vitest';

import {
  addDays,
  boardTotal,
  closeDueDays,
  endGameNow,
  expireDataRequest,
  makeScoringGame,
  putMetrics,
  resetSlice2Settings,
  setSlice2Settings,
  sql,
} from './helpers/stack';

afterAll(async () => {
  await resetSlice2Settings();
});

/** Three players, with four nights of sleep on the second seat. */
async function gameWithNights() {
  const game = await makeScoringGame({ players: 3 });
  const [requester, owner, third] = game.players;

  await putMetrics(
    [-3, -2, -1, 0].map(offset => ({
      userId: owner!.userId,
      item: 'sleep',
      localDate: addDays(game.today, offset),
      value: 370 + offset * -5,
    })),
    game.timeZone,
  );
  await closeDueDays(game.gameId);

  return { game, requester: requester!, owner: owner!, third: third! };
}

describe('R-1: one open request, and one answer per period', () => {
  it('a second open request for the same item is refused', async () => {
    const { game, requester, owner } = await gameWithNights();

    const { data: first } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'game_so_far',
    });

    expect(first.status).toBe('ok');

    const { data: again } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'today',
    });

    expect(again.status).toBe('already_open');

    // Another item is another question.
    const { data: otherItem } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'walk',
      p_period: 'today',
    });

    expect(otherItem.status).toBe('ok');

    const [count] = await sql<{ count: number }>(
      `select count(*)::int as count from public.data_requests
        where game_id = $1::uuid and requester_user_id = $2::uuid`,
      [game.gameId, requester.userId],
    );

    expect(count!.count).toBe(2);
  });

  it('asking again for the same item and period after an answer is refused', async () => {
    const { game, requester, owner } = await gameWithNights();

    const { data: opened } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'game_so_far',
    });

    await owner.client.rpc('answer_data_request', {
      p_request_id: opened.request_id,
      p_answer: 'declined',
    });

    const { data: same } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'game_so_far',
    });

    expect(same.status).toBe('already_answered');

    // A different period is a different question, and it is allowed.
    const { data: other } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'today',
    });

    expect(other.status).toBe('ok');

    // And J3.1 says so before the person taps: the item carries the periods
    // that are already answered.
    const { data: options } = await requester.client.rpc('request_options', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
    });

    const sleep = options.items.find((i: { item: string }) => i.item === 'sleep');

    expect(sleep.answered_periods).toEqual(['game_so_far']);
    expect(sleep.open_request_id).toBe(other.request_id);
    expect(options.answer_window_hours).toBe(24);
    expect(options.can_ask).toBe(true);
    expect(options.items).toHaveLength(6);
  });

  it('you cannot ask yourself, or somebody who is not in the game', async () => {
    const { game, requester } = await gameWithNights();
    const outsider = await makeScoringGame();

    const { data: own } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: requester.userId,
      p_item: 'sleep',
      p_period: 'today',
    });

    expect(own.status).toBe('not_allowed');

    const { data: stranger } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: outsider.me.userId,
      p_item: 'sleep',
      p_period: 'today',
    });

    expect(stranger.status).toBe('not_allowed');
  });
});

describe('R-2, R-3, R-5: showing it', () => {
  it('the owner s preview is exactly what the requester gets, and never a target', async () => {
    const { game, requester, owner, third } = await gameWithNights();

    const { data: opened } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'game_so_far',
    });

    const { data: preview } = await owner.client.rpc('request_preview', {
      p_request_id: opened.request_id,
    });

    expect(preview.requester.user_id).toBe(requester.userId);
    expect(preview.period).toBe('game_so_far');
    expect(preview.first_day).toBe(game.firstDay);
    expect(preview.last_day).toBe(game.today);
    expect(preview.rows).toHaveLength(7);
    expect(Object.keys(preview.rows[0]).sort()).toEqual([
      'local_date',
      'points',
      'scored_item_id',
      'status',
      'value',
    ]);

    // The requester cannot read it before the owner has answered.
    const { error: tooEarly } = await requester.client.rpc('shown_data', {
      p_request_id: opened.request_id,
    });

    expect(tooEarly).not.toBeNull();

    const { data: answered } = await owner.client.rpc('answer_data_request', {
      p_request_id: opened.request_id,
      p_answer: 'shown',
    });

    expect(answered.status).toBe('ok');

    const { data: shown } = await requester.client.rpc('shown_data', {
      p_request_id: opened.request_id,
    });

    // R-2: the same rows, to the row.
    expect(shown.rows).toEqual(preview.rows);
    expect(shown.owner.user_id).toBe(owner.userId);
    // R-5: never the owner's target.
    expect(JSON.stringify(shown)).not.toContain('target');

    // R-5: and nobody else, the owner included, reads the requester's copy.
    for (const other of [third, owner]) {
      const { error } = await other.client.rpc('shown_data', {
        p_request_id: opened.request_id,
      });

      expect(error).not.toBeNull();
    }

    // R-3: showing cannot be undone, and there is no second answer.
    const { data: takeItBack } = await owner.client.rpc('answer_data_request', {
      p_request_id: opened.request_id,
      p_answer: 'declined',
    });

    expect(takeItBack.status).toBe('already_answered');

    const [row] = await sql<{ answer: string }>(
      'select answer from public.data_requests where id = $1::uuid',
      [opened.request_id],
    );

    expect(row!.answer).toBe('shown');

    // R-5: for good — it still reads after the game has ended, with the same
    // days and the same values.
    //
    // Not the same points: the game end is also the deadline of every day
    // that was still open, so the close it brings settles them — a day that
    // was "so far" becomes final with its miss penalty, and a value that
    // arrived after the end does not count at all (SPEC 5.5, SC-16, E-1).
    // What R-5 holds open is the access, and what R-2 fixes is the rows the
    // owner agreed to, which is the pair compared above.
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const { data: afterwards } = await requester.client.rpc('shown_data', {
      p_request_id: opened.request_id,
    });

    const days = (view: { rows: { local_date: string; value: number | null }[] }) =>
      view.rows.map(row => [row.local_date, row.value]);

    expect(afterwards.rows).toHaveLength(preview.rows.length);
    expect(days(afterwards)).toEqual(days(preview));
    expect(afterwards.first_day).toBe(preview.first_day);
    expect(afterwards.last_day).toBe(preview.last_day);
  });

  it('a shown night can be challenged from the rows it came with (R-6)', async () => {
    const { game, requester, owner } = await gameWithNights();

    const { data: opened } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'game_so_far',
    });

    await owner.client.rpc('answer_data_request', {
      p_request_id: opened.request_id,
      p_answer: 'shown',
    });

    const { data: shown } = await requester.client.rpc('shown_data', {
      p_request_id: opened.request_id,
    });

    const night = shown.rows.find(
      (r: { scored_item_id: string | null; points: number | null }) =>
        r.scored_item_id !== null && (r.points ?? 0) > 0,
    );

    expect(night).toBeDefined();

    const { data: preview } = await requester.client.rpc('challenge_preview', {
      p_scored_item_id: night.scored_item_id,
    });

    expect(preview.item).toBe('sleep');
    expect(preview.challengeable).toBe(true);
  });
});

describe('R-4, R-7: the decline, and the answer that never came', () => {
  it('a decline is on the owner s game for every player, until the game ends', async () => {
    const { game, requester, owner, third } = await gameWithNights();
    const before = await boardTotal(game.gameId, owner.userId);

    const { data: opened } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'game_so_far',
    });

    await owner.client.rpc('answer_data_request', {
      p_request_id: opened.request_id,
      p_answer: 'declined',
    });

    for (const player of [requester, owner, third]) {
      const { data: view } = await player.client.rpc('member_game', {
        p_game_id: game.gameId,
        p_user_id: owner.userId,
      });

      expect(view.declines).toHaveLength(1);
      expect(view.declines[0].item).toBe('sleep');
      expect(view.declines[0].answer).toBe('declined');
      expect(view.declines[0].requester_first_name).toBe('Priya');
    }

    // R-7: no points change.
    expect(await boardTotal(game.gameId, owner.userId)).toBe(before);

    // The card is for the rest of the game, and no longer.
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const { data: afterwards } = await third.client.rpc('member_game', {
      p_game_id: game.gameId,
      p_user_id: owner.userId,
    });

    expect(afterwards.declines).toEqual([]);
  });

  it('R-4: no answer by the deadline closes it as not answered, shown like a decline', async () => {
    const { game, requester, owner, third } = await gameWithNights();

    const { data: opened } = await requester.client.rpc('ask_data_request', {
      p_game_id: game.gameId,
      p_owner_user_id: owner.userId,
      p_item: 'sleep',
      p_period: 'today',
    });

    await expireDataRequest(opened.request_id);
    await closeDueDays(game.gameId);

    const [row] = await sql<{ answer: string; answered_at: string; deadline: string }>(
      `select answer, answered_at::text as answered_at, answer_deadline::text as deadline
       from public.data_requests where id = $1::uuid`,
      [opened.request_id],
    );

    expect(row!.answer).toBe('not_answered');
    // The time it closed is its own deadline, not the moment the job ran.
    expect(row!.answered_at).toBe(row!.deadline);

    const { data: view } = await third.client.rpc('member_game', {
      p_game_id: game.gameId,
      p_user_id: owner.userId,
    });

    expect(view.declines[0].answer).toBe('not_answered');

    // The owner cannot answer it afterwards, and nothing opens the numbers.
    const { data: late } = await owner.client.rpc('answer_data_request', {
      p_request_id: opened.request_id,
      p_answer: 'shown',
    });

    expect(late.status).toBe('already_answered');

    const { error } = await requester.client.rpc('shown_data', {
      p_request_id: opened.request_id,
    });

    expect(error).not.toBeNull();
  });

  it('the answer window comes from the settings', async () => {
    const { game, requester, owner } = await gameWithNights();

    try {
      await setSlice2Settings({ requestHours: 3 });

      const { data: opened } = await requester.client.rpc('ask_data_request', {
        p_game_id: game.gameId,
        p_owner_user_id: owner.userId,
        p_item: 'sleep',
        p_period: 'today',
      });

      const { data: preview } = await owner.client.rpc('request_preview', {
        p_request_id: opened.request_id,
      });

      const hours = (new Date(preview.answer_deadline).getTime() - Date.now()) / 3_600_000;

      expect(hours).toBeGreaterThan(2.5);
      expect(hours).toBeLessThan(3.5);
    } finally {
      await resetSlice2Settings();
    }
  });

  it('a request cannot be written straight into the table', async () => {
    const { game, requester, owner } = await gameWithNights();

    const { error } = await requester.client.from('data_requests').insert({
      game_id: game.gameId,
      requester_user_id: requester.userId,
      owner_user_id: owner.userId,
      period: 'today',
      first_day: game.today,
      last_day: game.today,
      answer_deadline: new Date().toISOString(),
    });

    expect(error).not.toBeNull();
  });
});
