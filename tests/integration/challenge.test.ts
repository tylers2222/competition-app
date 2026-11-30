/**
 * Home SPEC journey 2, the three-step challenge: C-1 to C-7 and C-11 to C-17,
 * and G-5 and G-6 on the member's game.
 *
 * The vote arithmetic is the whole point of this file. "Yes outnumbers no
 * among the votes cast, the asker counts as a yes, a tie fails" (C-4) and
 * "strike wins only with more strike votes than keep votes, a tie or no votes
 * keeps the points" (C-14) are four different endings, and a crew of three
 * reaches a tie where a crew of four cannot.
 *
 * Every check runs as real signed-in accounts against the real local stack.
 * The clock cannot be moved, so a deadline moves instead, the way
 * game-end.test.ts moves the data deadline.
 */
import { afterAll, describe, expect, it } from 'vitest';

import {
  addDays,
  boardTotal,
  challengeRow,
  closeDueDays,
  endGameNow,
  expireChallengeStage,
  gameResults,
  makeScoringGame,
  putMetrics,
  resetSlice2Settings,
  scoredDay,
  setSlice2Settings,
  sql,
  type ScoringGame,
  type TestAccount,
} from './helpers/stack';

afterAll(async () => {
  await resetSlice2Settings();
});

/**
 * A walk day of 9,400 steps against a 9,000 target: base 6 of the item's max
 * 6, on target, and closed, because its deadline was noon yesterday. That is a
 * score with points behind it, which is what G-5 says can be challenged.
 */
async function scoredWalk(game: ScoringGame, who: TestAccount, day: string, value = 9400) {
  await putMetrics([{ userId: who.userId, item: 'walk', localDate: day, value }], game.timeZone);
  await closeDueDays(game.gameId);

  const scored = await scoredDay(game.gameId, who.userId, 'walk', day);

  expect(scored).not.toBeNull();

  return scored!;
}

/** A game of `players` people, with one scored day on the second seat. */
async function gameWithAScore(players: number) {
  const game = await makeScoringGame({ players });
  const day = addDays(game.today, -2);
  const [asker, challenged] = game.players;
  const scored = await scoredWalk(game, challenged!, day);

  return { game, day, asker: asker!, challenged: challenged!, scored };
}

describe('C-2, C-3, G-5: which scores can be challenged', () => {
  it('a second ask is refused, and the first challenge stands', async () => {
    const { game, asker, scored } = await gameWithAScore(4);

    const { data: first } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    expect(first.status).toBe('ok');

    const { data: second } = await game.players[2]!.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    expect(second.status).toBe('already_challenged');

    const [count] = await sql<{ count: number }>(
      'select count(*)::int as count from public.challenges where scored_item_id = $1::uuid',
      [scored.id],
    );

    expect(count!.count).toBe(1);
  });

  it('you cannot challenge your own score', async () => {
    const { challenged, scored } = await gameWithAScore(3);

    const { data } = await challenged.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    expect(data.status).toBe('own_score');
  });

  it('a day with no data and a day that scored nothing cannot be challenged', async () => {
    const game = await makeScoringGame({ players: 3 });
    const emptyDay = addDays(game.today, -2);
    const thinDay = addDays(game.today, -3);
    const [asker, challenged] = game.players;

    // Both days are seeded before anything closes. A day that has closed is
    // final, and a row written straight into daily_metrics is not the phone's
    // path through submit_daily_totals, so nothing would rescore it (SC-16).
    await putMetrics(
      [{ userId: challenged!.userId, item: 'walk', localDate: thinDay, value: 100 }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    // Nothing was sent for the empty day, so the close gave it the penalty
    // and no base row at all (Tyler, Q2).
    const noData = await scoredDay(game.gameId, challenged!.userId, 'walk', emptyDay);

    expect(noData!.no_data).toBe(true);
    expect(noData!.base_points).toBeNull();

    const { data: refusedNoData } = await asker!.client.rpc('ask_challenge', {
      p_scored_item_id: noData!.id,
    });

    expect(refusedNoData.status).toBe('no_points');

    // A day far under the target scores a zero base, which is not a claim.
    const thin = await scoredDay(game.gameId, challenged!.userId, 'walk', thinDay);

    expect(thin!.base_points).toBe(0);
    expect(thin!.no_data).toBe(false);

    const { data: refusedThin } = await asker!.client.rpc('ask_challenge', {
      p_scored_item_id: thin!.id,
    });

    expect(refusedThin.status).toBe('no_points');
  });

  it('a score in a game that has ended cannot be challenged', async () => {
    const { game, asker, scored } = await gameWithAScore(3);

    await endGameNow(game.gameId);

    const { data } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    expect(data.status).toBe('game_not_running');
  });

  it('a struck score cannot be challenged again', async () => {
    const { asker, scored } = await gameWithAScore(3);

    await sql(
      'update public.scored_items set struck_at = now(), total_points = 0 where id = $1::uuid',
      [scored.id],
    );

    const { data } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    expect(data.status).toBe('struck');
  });

  it('G-5 and G-6: the member s game says which rows can be tapped, and whether the button shows', async () => {
    const { game, day, asker, challenged, scored } = await gameWithAScore(3);

    const { data: before } = await asker.client.rpc('member_game', {
      p_game_id: game.gameId,
      p_user_id: challenged.userId,
    });

    const dayRow = before.days.find((d: { local_date: string }) => d.local_date === day);
    const walk = dayRow.items.find((i: { item: string }) => i.item === 'walk');

    expect(walk.scored_item_id).toBe(scored.id);
    expect(walk.challengeable).toBe(true);
    expect(walk.challenge).toBeNull();
    expect(walk.struck).toBe(false);
    expect(before.can_ask_data).toBe(true);

    // A row with no points is not a tap target.
    const sleep = dayRow.items.find((i: { item: string }) => i.item === 'sleep');

    expect(sleep.challengeable).toBe(false);

    // Your own game: nothing of yours is challengeable and the button is gone.
    const { data: mine } = await challenged.client.rpc('member_game', {
      p_game_id: game.gameId,
      p_user_id: challenged.userId,
    });

    expect(mine.can_ask_data).toBe(false);
    expect(
      mine.days
        .flatMap((d: { items: { challengeable: boolean }[] }) => d.items)
        .some((i: { challengeable: boolean }) => i.challengeable),
    ).toBe(false);

    await asker.client.rpc('ask_challenge', { p_scored_item_id: scored.id });

    const { data: after } = await asker.client.rpc('member_game', {
      p_game_id: game.gameId,
      p_user_id: challenged.userId,
    });

    const challengedWalk = after.days
      .find((d: { local_date: string }) => d.local_date === day)
      .items.find((i: { item: string }) => i.item === 'walk');

    expect(challengedWalk.challengeable).toBe(false);
    expect(challengedWalk.challenge.stage).toBe('asking');
    expect(challengedWalk.challenge.outcome).toBeNull();
  });
});

describe('C-1, SC-12: the stage lengths come from the settings', () => {
  it('the preview reads them, and changing a row changes the words', async () => {
    const { asker, scored } = await gameWithAScore(3);

    const { data: samples } = await asker.client.rpc('challenge_preview', {
      p_scored_item_id: scored.id,
    });

    expect(samples.steps).toEqual({ asking_hours: 24, proof_hours: 24, voting_hours: 24 });
    expect(samples.challengeable).toBe(true);
    expect(samples.refusal).toBeNull();
    expect(samples.points).toBe(6);

    try {
      await setSlice2Settings({ askingHours: 6, proofHours: 48, votingHours: 12 });

      const { data: changed } = await asker.client.rpc('challenge_preview', {
        p_scored_item_id: scored.id,
      });

      expect(changed.steps).toEqual({ asking_hours: 6, proof_hours: 48, voting_hours: 12 });

      // And the challenge itself carries them, so J2.3 can say how long the
      // proof stage is without reading the score as well.
      const { data: opened } = await asker.client.rpc('ask_challenge', {
        p_scored_item_id: scored.id,
      });

      const { data: view } = await asker.client.rpc('challenge_view', {
        p_challenge_id: opened.challenge_id,
      });

      expect(view.steps).toEqual({ asking_hours: 6, proof_hours: 48, voting_hours: 12 });
    } finally {
      await resetSlice2Settings();
    }
  });

  it('a stage ends at the length the settings gave, and never after the game', async () => {
    const { game, asker, scored } = await gameWithAScore(4);

    try {
      await setSlice2Settings({ askingHours: 1 });

      const { data: opened } = await asker.client.rpc('ask_challenge', {
        p_scored_item_id: scored.id,
      });

      const row = await challengeRow(opened.challenge_id);
      const ends = new Date(row!.stage_ends_at).getTime();

      // An hour from now, give or take the time the test took, and inside the
      // game either way (C-5).
      expect(ends - Date.now()).toBeGreaterThan(50 * 60 * 1000);
      expect(ends - Date.now()).toBeLessThan(70 * 60 * 1000);
      expect(ends).toBeLessThanOrEqual(new Date(game.endsAt).getTime());
    } finally {
      await resetSlice2Settings();
    }
  });
});

describe('C-4, C-5, C-6: the vote to challenge', () => {
  it('passes when yes outnumbers no, with the asker s own yes counted', async () => {
    const { game, asker, scored } = await gameWithAScore(3);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    // Three players, so two may vote: the asker and one other. The asker's yes
    // is already in, and the stage is not over until the other has voted.
    expect(opened.stage).toBe('asking');

    const { data: view } = await asker.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(view.eligible).toBe(2);
    expect(view.voted).toBe(1);
    expect(view.my_asking_vote).toBe('yes');
    expect(view.can_vote).toBe(false);
    // The split is not shown until it closes (J2.3).
    expect(view.result).toBeNull();

    const { data: cast } = await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    // Every eligible player has voted, so the stage closed at once (C-5).
    expect(cast.status).toBe('ok');
    expect(cast.stage).toBe('proof');

    const row = await challengeRow(opened.challenge_id);

    expect(row!.stage).toBe('proof');
    expect(row!.outcome).toBeNull();
  });

  it('a tie fails, the challenge closes as not challenged and the points stay', async () => {
    const { game, asker, challenged, scored } = await gameWithAScore(3);
    const before = await boardTotal(game.gameId, challenged.userId);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    const { data: cast } = await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'no',
    });

    // One yes (the asker) against one no, every eligible player voted: a tie,
    // and a tie fails (C-4).
    expect(cast.stage).toBe('closed');

    const row = await challengeRow(opened.challenge_id);

    expect(row!.outcome).toBe('not_challenged');
    expect(await boardTotal(game.gameId, challenged.userId)).toBe(before);

    const { data: view } = await asker.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    // Now the counts show (J2.7), and the number is private again (C-18).
    expect(view.result).toEqual({ yes: 1, no: 1, keep: 0, strike: 0 });
    expect(view.evidence).toBeNull();
    expect(view.points).toBe(6);
  });

  it('more no than yes fails as well', async () => {
    const { game, asker, scored } = await gameWithAScore(4);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'no',
    });

    const { data: last } = await game.players[3]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'no',
    });

    expect(last.stage).toBe('closed');
    expect((await challengeRow(opened.challenge_id))!.outcome).toBe('not_challenged');
  });

  it('the stage closes at its end time with the votes that were cast', async () => {
    const { game, asker, scored } = await gameWithAScore(4);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    // Nobody else voted, and the clock ran out: one yes, no noes, so it passes
    // and the proof stage opens.
    await expireChallengeStage(opened.challenge_id);
    await closeDueDays(game.gameId);

    const row = await challengeRow(opened.challenge_id);

    expect(row!.stage).toBe('proof');
    // The proof stage's own clock starts where the asking stage ended, not
    // when the close happened to run.
    expect(new Date(row!.stage_ends_at).getTime()).toBeGreaterThan(Date.now());
  });

  it('C-7: one vote per player per stage, and it cannot be changed', async () => {
    const { game, asker, scored } = await gameWithAScore(4);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    const voter = game.players[2]!;

    const { data: first } = await voter.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    expect(first.status).toBe('ok');

    const { data: second } = await voter.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'no',
    });

    expect(second.status).toBe('already_voted');

    const [votes] = await sql<{ count: number; vote: string }>(
      `select count(*)::int as count, min(vote) as vote from public.challenge_votes
        where challenge_id = $1::uuid and voter_user_id = $2::uuid`,
      [opened.challenge_id, voter.userId],
    );

    expect(votes!.count).toBe(1);
    expect(votes!.vote).toBe('yes');

    // Not even the owner of the database may change a cast vote.
    await expect(
      sql('update public.challenge_votes set vote = $2 where challenge_id = $1::uuid', [
        opened.challenge_id,
        'no',
      ]),
    ).rejects.toThrow();
  });
});

describe('C-11, C-12: the proof', () => {
  /** A challenge sitting in its proof stage, in a crew of four. */
  async function inProofStage() {
    const made = await gameWithAScore(4);

    const { data: opened } = await made.asker.client.rpc('ask_challenge', {
      p_scored_item_id: made.scored.id,
    });

    await made.game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    const { data: last } = await made.game.players[3]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    expect(last.stage).toBe('proof');

    // SAFETY: ask_challenge answered ok above, so it returned the uuid of the
    // challenge it opened.
    return { ...made, challengeId: opened.challenge_id as string };
  }

  it('words alone, a photo alone and both are enough; neither is not', async () => {
    const { challenged, challengeId } = await inProofStage();

    const { data: nothing } = await challenged.client.rpc('send_challenge_proof', {
      p_challenge_id: challengeId,
      p_photo_path: null,
      p_body: '   ',
    });

    expect(nothing.status).toBe('invalid_input');

    const { data: tooLong } = await challenged.client.rpc('send_challenge_proof', {
      p_challenge_id: challengeId,
      p_photo_path: null,
      p_body: 'x'.repeat(501),
    });

    expect(tooLong.status).toBe('invalid_input');

    const { data: sent } = await challenged.client.rpc('send_challenge_proof', {
      p_challenge_id: challengeId,
      p_photo_path: null,
      p_body: 'River loop and back through the park before work.',
    });

    // Sending ends the proof stage at once and opens the vote (C-12).
    expect(sent.status).toBe('ok');
    expect(sent.stage).toBe('voting');
    expect((await challengeRow(challengeId))!.stage).toBe('voting');
  });

  it('a photo must be in your own folder, and proof cannot be changed', async () => {
    const { game, challenged, challengeId } = await inProofStage();

    const { data: theirFolder } = await challenged.client.rpc('send_challenge_proof', {
      p_challenge_id: challengeId,
      p_photo_path: `${game.players[2]!.userId}/sneaky.jpg`,
      p_body: null,
    });

    expect(theirFolder.status).toBe('invalid_input');

    const { data: sent } = await challenged.client.rpc('send_challenge_proof', {
      p_challenge_id: challengeId,
      p_photo_path: `${challenged.userId}/proof.jpg`,
      p_body: 'And a photo.',
    });

    expect(sent.status).toBe('ok');

    const { data: again } = await challenged.client.rpc('send_challenge_proof', {
      p_challenge_id: challengeId,
      p_photo_path: null,
      p_body: 'Actually, let me rewrite that.',
    });

    expect(again.status).toBe('already_sent');

    await expect(
      sql('update public.challenge_proofs set body = $2 where challenge_id = $1::uuid', [
        challengeId,
        'rewritten',
      ]),
    ).rejects.toThrow();
  });

  it('with no proof the vote on the proof opens anyway, at the stage s end time', async () => {
    const { game, challengeId, asker } = await inProofStage();

    await expireChallengeStage(challengeId);
    await closeDueDays(game.gameId);

    const row = await challengeRow(challengeId);

    expect(row!.stage).toBe('voting');

    const { data: view } = await asker.client.rpc('challenge_view', {
      p_challenge_id: challengeId,
    });

    expect(view.has_proof).toBe(false);
    expect(view.can_vote).toBe(true);
    // From the proof stage on, the crew sees the number (C-13).
    expect(view.evidence.value).toBe(9400);
  });

  it('the proof stage takes no votes', async () => {
    const { game, challengeId } = await inProofStage();

    const { data } = await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: challengeId,
      p_vote: 'strike',
    });

    expect(data.status).toBe('stage_closed');
  });
});

describe('C-14, C-15, C-17: the vote on the proof', () => {
  /** A challenge in its voting stage, with proof sent, in a crew of `players`. */
  async function inVotingStage(players: number) {
    const made = await gameWithAScore(players);

    const { data: opened } = await made.asker.client.rpc('ask_challenge', {
      p_scored_item_id: made.scored.id,
    });

    for (let seat = 2; seat < players; seat += 1) {
      await made.game.players[seat]!.client.rpc('cast_challenge_vote', {
        p_challenge_id: opened.challenge_id,
        p_vote: 'yes',
      });
    }

    const { data: sent } = await made.challenged.client.rpc('send_challenge_proof', {
      p_challenge_id: opened.challenge_id,
      p_body: 'It was a real run.',
      p_photo_path: null,
    });

    expect(sent.stage).toBe('voting');

    // SAFETY: ask_challenge answered ok above, so it returned the uuid of the
    // challenge it opened.
    return { ...made, challengeId: opened.challenge_id as string };
  }

  it('strikes with more strike votes than keep votes, and rescores the days after it', async () => {
    const game = await makeScoringGame({ players: 4 });
    const first = addDays(game.today, -3);
    const second = addDays(game.today, -2);
    const [asker, challenged] = game.players;

    await putMetrics(
      [
        { userId: challenged!.userId, item: 'walk', localDate: first, value: 9400 },
        { userId: challenged!.userId, item: 'walk', localDate: second, value: 9400 },
      ],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const firstDay = await scoredDay(game.gameId, challenged!.userId, 'walk', first);
    const secondBefore = await scoredDay(game.gameId, challenged!.userId, 'walk', second);
    const boardBefore = await boardTotal(game.gameId, challenged!.userId);

    // Two days in a row, so the second carries the first multiplier step.
    expect(secondBefore!.streak_days).toBe(2);
    expect(Number(secondBefore!.multiplier)).toBe(1.25);

    const { data: opened } = await asker!.client.rpc('ask_challenge', {
      p_scored_item_id: firstDay!.id,
    });

    await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });
    await game.players[3]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });
    await challenged!.client.rpc('send_challenge_proof', {
      p_challenge_id: opened.challenge_id,
      p_body: 'I walked it.',
      p_photo_path: null,
    });

    await asker!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'strike',
    });
    await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'strike',
    });

    const { data: last } = await game.players[3]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'keep',
    });

    // Two strikes against one keep, every eligible player voted (C-15).
    expect(last.stage).toBe('closed');
    expect((await challengeRow(opened.challenge_id))!.outcome).toBe('struck');

    // C-17: the struck day loses every row it had, and the day after it is
    // scored again with the streak restarting (SC-8).
    const struck = await scoredDay(game.gameId, challenged!.userId, 'walk', first);
    const secondAfter = await scoredDay(game.gameId, challenged!.userId, 'walk', second);

    expect(struck!.struck).toBe(true);
    expect(struck!.total_points).toBe(0);
    expect(secondAfter!.streak_days).toBe(1);
    expect(Number(secondAfter!.multiplier)).toBe(1);
    expect(secondAfter!.total_points).toBe(6);

    // The board loses the struck day's six and the two the multiplier had
    // added to the day after it. Every other day of theirs is untouched.
    expect(await boardTotal(game.gameId, challenged!.userId)).toBe(boardBefore - 8);
  });

  it('a tie keeps the points', async () => {
    const { game, challenged, asker, challengeId } = await inVotingStage(3);
    const before = await boardTotal(game.gameId, challenged.userId);

    await asker.client.rpc('cast_challenge_vote', {
      p_challenge_id: challengeId,
      p_vote: 'strike',
    });

    const { data: last } = await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: challengeId,
      p_vote: 'keep',
    });

    expect(last.stage).toBe('closed');

    const row = await challengeRow(challengeId);

    expect(row!.outcome).toBe('kept');
    expect(await boardTotal(game.gameId, challenged.userId)).toBe(before);
  });

  it('no votes at all keeps the points when the stage runs out', async () => {
    const { game, challenged, asker, challengeId } = await inVotingStage(4);
    const before = await boardTotal(game.gameId, challenged.userId);

    await expireChallengeStage(challengeId);
    await closeDueDays(game.gameId);

    const row = await challengeRow(challengeId);

    expect(row!.outcome).toBe('kept');
    expect(await boardTotal(game.gameId, challenged.userId)).toBe(before);

    const { data: view } = await asker.client.rpc('challenge_view', {
      p_challenge_id: challengeId,
    });

    expect(view.result).toEqual({ yes: 3, no: 0, keep: 0, strike: 0 });
    // C-18: closed, so the number and the proof are private again.
    expect(view.evidence).toBeNull();
  });

  it('the asker votes like anyone else in this stage', async () => {
    const { asker, challengeId } = await inVotingStage(4);

    const { data: view } = await asker.client.rpc('challenge_view', {
      p_challenge_id: challengeId,
    });

    // Their yes in the asking stage is not a vote in this one.
    expect(view.my_asking_vote).toBe('yes');
    expect(view.my_voting_vote).toBeNull();
    expect(view.can_vote).toBe(true);

    const { data: cast } = await asker.client.rpc('cast_challenge_vote', {
      p_challenge_id: challengeId,
      p_vote: 'keep',
    });

    expect(cast.status).toBe('ok');
  });
});

describe('C-16: the game ends with a challenge open', () => {
  it('in the asking stage the points stay', async () => {
    const { game, day, asker, challenged, scored } = await gameWithAScore(4);

    expect(scored.total_points).toBe(6);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const row = await challengeRow(opened.challenge_id);

    expect(row!.stage).toBe('closed');
    expect(row!.outcome).toBe('not_challenged');

    // The challenged score keeps every point it had. The board of an ended
    // game also takes the last day's penalties, which is the day close and
    // not the challenge, so this reads the score itself.
    const after = await scoredDay(game.gameId, challenged.userId, 'walk', day);

    expect(after!.struck).toBe(false);
    expect(after!.total_points).toBe(6);
    expect(after!.entries).toEqual(scored.entries);
  });

  it('in the proof stage the points stay', async () => {
    const { game, day, asker, challenged, scored } = await gameWithAScore(4);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });
    await game.players[3]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    expect((await challengeRow(opened.challenge_id))!.stage).toBe('proof');

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const row = await challengeRow(opened.challenge_id);

    expect(row!.outcome).toBe('not_challenged');

    const after = await scoredDay(game.gameId, challenged.userId, 'walk', day);

    expect(after!.struck).toBe(false);
    expect(after!.total_points).toBe(scored.total_points);
  });

  it('in the voting stage the votes cast so far decide', async () => {
    const { game, day, asker, challenged, scored } = await gameWithAScore(4);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });
    await game.players[3]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });
    await challenged.client.rpc('send_challenge_proof', {
      p_challenge_id: opened.challenge_id,
      p_body: 'Here it is.',
      p_photo_path: null,
    });

    // One strike, no keeps, and then the game ends with the stage open.
    await asker.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'strike',
    });

    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    const row = await challengeRow(opened.challenge_id);

    expect(row!.outcome).toBe('struck');

    const struck = await scoredDay(game.gameId, challenged.userId, 'walk', day);

    expect(struck!.struck).toBe(true);
    expect(struck!.id).toBe(scored.id);
    expect(struck!.total_points).toBe(0);

    // The challenge closed before the result was frozen, so the struck points
    // are not on the final board either (C-16 with E-1).
    const results = await gameResults(game.gameId);
    const theirs = results.find(row => row.user_id === challenged.userId);

    expect(theirs!.final_points).toBe(await boardTotal(game.gameId, challenged.userId));
  });

  it('a challenge closed at the game end does not keep the close busy', async () => {
    const { game, asker, scored } = await gameWithAScore(4);

    await asker.client.rpc('ask_challenge', { p_scored_item_id: scored.id });
    await endGameNow(game.gameId);
    await closeDueDays(game.gameId);

    // Idempotent, like the day close: a second run has nothing left to move.
    const [open] = await sql<{ count: number }>(
      `select count(*)::int as count from public.challenges
        where game_id = $1::uuid and stage <> 'closed'`,
      [game.gameId],
    );

    expect(open!.count).toBe(0);
    expect(await closeDueDays(game.gameId)).toBe(0);
  });
});

describe('C-13 and J2.7: the result, and marking it seen', () => {
  it('the result is waiting until the player opens it', async () => {
    const { game, asker, challenged, scored } = await gameWithAScore(3);

    const { data: opened } = await asker.client.rpc('ask_challenge', {
      p_scored_item_id: scored.id,
    });

    await game.players[2]!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'no',
    });

    const { data: before } = await asker.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(before.seen).toBe(false);

    const { data: marked } = await asker.client.rpc('mark_challenge_result_seen', {
      p_challenge_id: opened.challenge_id,
    });

    expect(marked.status).toBe('ok');

    const { data: after } = await asker.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(after.seen).toBe(true);

    // The challenged person has their own copy of that fact.
    const { data: theirs } = await challenged.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(theirs.seen).toBe(false);
  });
});
