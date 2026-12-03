/**
 * Home SPEC C-8, C-13, C-18, B-11 and B-12: the one window in this schema
 * whose answer changes with time.
 *
 * From the proof stage until the challenge closes, every player in the game
 * may read the challenged day's total — or the task's words and the proof it
 * was logged with — and the challenge proof. Before the proof stage and after
 * the close, nobody but the owner can. The storage rules have to say the same
 * thing about the photos themselves, or the window would be a label on a
 * screen rather than a rule (first-run SPEC 7.2).
 */
import { describe, expect, it } from 'vitest';

import {
  addDays,
  challengeRow,
  closeDueDays,
  expireChallengeStage,
  JPEG_BYTES,
  makeScoringGame,
  putMetrics,
  scoredDay,
  scoredTask,
  sql,
} from './helpers/stack';
import { privateNumberIn } from './helpers/privacy';

const SECRET_STEPS = 9444;
const TASK_WORDS = 'The counter-offer spreadsheet, and the crew must not read this yet';

describe('B-12: who may vote', () => {
  it('the challenged person, a non-player and a second vote are all refused', async () => {
    const game = await makeScoringGame({ players: 3 });
    const outsiderGame = await makeScoringGame();
    const day = addDays(game.today, -2);
    const [asker, challenged, third] = game.players;

    await putMetrics(
      [{ userId: challenged!.userId, item: 'walk', localDate: day, value: 9400 }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const scored = await scoredDay(game.gameId, challenged!.userId, 'walk', day);

    const { data: opened } = await asker!.client.rpc('ask_challenge', {
      p_scored_item_id: scored!.id,
    });

    // The person being challenged has no vote in either stage (C-8).
    const { data: theirs } = await challenged!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    expect(theirs.status).toBe('not_allowed');

    // Somebody who does not play this game is refused outright, and learns
    // nothing about the challenge, not even that it exists.
    const { error: outsider } = await outsiderGame.me.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    expect(outsider).not.toBeNull();

    const { error: peek } = await outsiderGame.me.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(peek).not.toBeNull();

    const { data: first } = await third!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    expect(first.status).toBe('ok');

    const [votes] = await sql<{ count: number }>(
      'select count(*)::int as count from public.challenge_votes where challenge_id = $1::uuid',
      [opened.challenge_id],
    );

    // The asker's yes and the one other player's. Nothing from the challenged
    // person and nothing from the outsider.
    expect(votes!.count).toBe(2);
  });

  it('a vote cannot be written straight into the table', async () => {
    const game = await makeScoringGame({ players: 3 });

    const { error } = await game.me.client.from('challenge_votes').insert({
      challenge_id: game.gameId,
      stage: 'asking',
      voter_user_id: game.me.userId,
      vote: 'yes',
    });

    expect(error).not.toBeNull();
  });
});

describe('C-13, C-18, B-11: the challenged day s total', () => {
  it('is hidden in the asking stage, shown from the proof stage, and private again at the close', async () => {
    const game = await makeScoringGame({ players: 4 });
    const day = addDays(game.today, -2);
    const [asker, challenged, third, fourth] = game.players;

    await putMetrics(
      [{ userId: challenged!.userId, item: 'walk', localDate: day, value: SECRET_STEPS }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const scored = await scoredDay(game.gameId, challenged!.userId, 'walk', day);

    const { data: opened } = await asker!.client.rpc('ask_challenge', {
      p_scored_item_id: scored!.id,
    });

    // The vote to challenge shows the points and not the number (J2.3).
    const { data: asking } = await asker!.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(asking.stage).toBe('asking');
    expect(asking.evidence).toBeNull();
    expect(privateNumberIn(asking, SECRET_STEPS)).toBeNull();

    // The owner's own number is theirs at every stage (J2.4).
    const { data: mine } = await challenged!.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(mine.i_am_challenged).toBe(true);
    expect(mine.evidence.value).toBe(SECRET_STEPS);

    await third!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });
    await fourth!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    expect((await challengeRow(opened.challenge_id))!.stage).toBe('proof');

    // From the proof stage, every player in the game sees it (C-13).
    for (const player of [asker!, third!, fourth!]) {
      const { data: proofStage } = await player.client.rpc('challenge_view', {
        p_challenge_id: opened.challenge_id,
      });

      expect(proofStage.evidence.value).toBe(SECRET_STEPS);
    }

    await challenged!.client.rpc('send_challenge_proof', {
      p_challenge_id: opened.challenge_id,
      p_body: 'I walked to the next town and back.',
      p_photo_path: null,
    });

    const { data: voting } = await third!.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(voting.stage).toBe('voting');
    expect(voting.evidence.value).toBe(SECRET_STEPS);
    expect(voting.evidence.proof.body).toBe('I walked to the next town and back.');

    // And when it closes they cannot (C-18).
    await expireChallengeStage(opened.challenge_id);
    await closeDueDays(game.gameId);

    expect((await challengeRow(opened.challenge_id))!.stage).toBe('closed');

    const { data: closed } = await third!.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(closed.evidence).toBeNull();
    expect(privateNumberIn(closed, SECRET_STEPS)).toBeNull();
    expect(JSON.stringify(closed)).not.toContain('next town');

    // The member's game never carried the number at any stage (G-1, B-8).
    const { data: theirGame } = await third!.client.rpc('member_game', {
      p_game_id: game.gameId,
      p_user_id: challenged!.userId,
    });

    expect(privateNumberIn(theirGame, SECRET_STEPS)).toBeNull();
  });

  it('a challenged task shows its words and its own proof, in the same window', async () => {
    const game = await makeScoringGame({ players: 3 });
    const [asker, challenged, third] = game.players;

    const path = `${challenged!.userId}/task-proof.jpg`;

    const { error: upload } = await challenged!.client.storage
      .from('task-proofs')
      .upload(path, JPEG_BYTES, { contentType: 'image/jpeg', upsert: true });

    expect(upload).toBeNull();

    const { data: logged } = await challenged!.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'described',
      p_description: TASK_WORDS,
      p_proof: [{ kind: 'photo', path }],
      p_game_id: game.gameId,
    });

    expect(logged.status).toBe('ok');

    const scored = await scoredTask(logged.task_id);

    expect(scored!.base_points).toBeGreaterThan(0);

    // Before any challenge, a crew-mate cannot read the object (slice 1).
    const { error: tooEarly } = await third!.client.storage.from('task-proofs').download(path);

    expect(tooEarly).not.toBeNull();

    const { data: opened } = await asker!.client.rpc('ask_challenge', {
      p_scored_item_id: scored!.id,
    });

    expect(opened.status).toBe('ok');

    // Still the asking stage, so still nothing: not the words, not the photo.
    const { data: asking } = await third!.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(asking.evidence).toBeNull();

    const { error: stillEarly } = await third!.client.storage.from('task-proofs').download(path);

    expect(stillEarly).not.toBeNull();

    // Three players, so the asker's yes plus one more closes the stage.
    const { data: cast } = await third!.client.rpc('cast_challenge_vote', {
      p_challenge_id: opened.challenge_id,
      p_vote: 'yes',
    });

    expect(cast.stage).toBe('proof');

    const proofPath = `${challenged!.userId}/challenge-proof.jpg`;

    const { error: proofUpload } = await challenged!.client.storage
      .from('challenge-proofs')
      .upload(proofPath, JPEG_BYTES, { contentType: 'image/jpeg', upsert: true });

    expect(proofUpload).toBeNull();

    // Nobody may write into somebody else's folder of the new bucket either.
    const { error: wrongFolder } = await third!.client.storage
      .from('challenge-proofs')
      .upload(`${challenged!.userId}/sneaky.jpg`, JPEG_BYTES, { contentType: 'image/jpeg' });

    expect(wrongFolder).not.toBeNull();

    await challenged!.client.rpc('send_challenge_proof', {
      p_challenge_id: opened.challenge_id,
      p_photo_path: proofPath,
      p_body: null,
    });

    const { data: voting } = await third!.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(voting.stage).toBe('voting');
    expect(voting.evidence.description).toBe(TASK_WORDS);
    expect(voting.evidence.task_proofs[0].path).toBe(path);
    expect(voting.evidence.proof.photo_path).toBe(proofPath);

    // B-11: and now the objects themselves are readable by a player.
    const { error: taskProofOk } = await third!.client.storage.from('task-proofs').download(path);

    expect(taskProofOk).toBeNull();

    const { error: challengeProofOk } = await third!.client.storage
      .from('challenge-proofs')
      .download(proofPath);

    expect(challengeProofOk).toBeNull();

    // An account outside the game never reads either one.
    const outsider = await makeScoringGame();

    const { error: outsiderTask } = await outsider.me.client.storage
      .from('task-proofs')
      .download(path);

    expect(outsiderTask).not.toBeNull();

    const { error: outsiderProof } = await outsider.me.client.storage
      .from('challenge-proofs')
      .download(proofPath);

    expect(outsiderProof).not.toBeNull();

    // The close shuts the window again, for the rows and for the objects.
    await expireChallengeStage(opened.challenge_id);
    await closeDueDays(game.gameId);

    expect((await challengeRow(opened.challenge_id))!.outcome).toBe('kept');

    const { data: closed } = await third!.client.rpc('challenge_view', {
      p_challenge_id: opened.challenge_id,
    });

    expect(closed.evidence).toBeNull();

    const { error: taskProofShut } = await third!.client.storage
      .from('task-proofs')
      .download(path);

    expect(taskProofShut).not.toBeNull();

    const { error: challengeProofShut } = await third!.client.storage
      .from('challenge-proofs')
      .download(proofPath);

    expect(challengeProofShut).not.toBeNull();

    // The owner keeps both for ever.
    const { error: ownTask } = await challenged!.client.storage
      .from('task-proofs')
      .download(path);

    expect(ownTask).toBeNull();

    const { error: ownProof } = await challenged!.client.storage
      .from('challenge-proofs')
      .download(proofPath);

    expect(ownProof).toBeNull();
  });

  it('the challenge-proofs bucket is private, with the same limits as the others', async () => {
    const [row] = await sql<{ is_public: boolean; size_limit: string; types: string[] }>(
      `select public as is_public, file_size_limit::text as size_limit,
              allowed_mime_types as types
       from storage.buckets where id = 'challenge-proofs'`,
    );

    expect(row!.is_public).toBe(false);
    expect(row!.size_limit).toBe('5242880');
    expect(row!.types).toEqual(['image/jpeg', 'image/png']);
  });
});
