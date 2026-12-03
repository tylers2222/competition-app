/**
 * Home SPEC 8, B-8 to B-10: the database is the only thing keeping one
 * member's numbers away from another, and the only thing stopping a member
 * writing points. The repo is public and the app holds a public key, so these
 * rules are the whole protection.
 *
 * Every check runs as a real signed-in account against the real local stack.
 */
import { describe, expect, it } from 'vitest';

import {
  addDays,
  closeDueDays,
  makeScoringGame,
  putMetrics,
  scoredDay,
  sql,
} from './helpers/stack';
import { privateNumberIn } from './helpers/privacy';

/**
 * The twenty-five tables the home migrations add: fifteen for scoring, nine
 * for the challenges, the data requests and the pot, and one for the studies
 * behind a target rule.
 */
const SCORING_TABLES = [
  'scoring_settings',
  'multiplier_steps',
  'scoring_items',
  'rubrics',
  'rubric_levels',
  'target_rules',
  'target_rule_citations',
  'health_workout_types',
  'game_participants',
  'game_targets',
  'baselines',
  'daily_metrics',
  'tasks',
  'task_proofs',
  'scored_items',
  'score_entries',
  'challenges',
  'challenge_votes',
  'challenge_proofs',
  'challenge_views',
  'data_requests',
  'game_results',
  'pot_choices',
  'pot_choice_views',
  'debts',
];

/** What the app may call. Anything else in the schema is the owner's. */
const APP_CALLABLE = [
  'open_invite',
  'decline_invitation',
  'join_crew',
  'my_invitations',
  'my_crews',
  'crew_faces',
  'is_crew_member',
  'has_open_invitation',
  'can_see_face',
  'storage_owner_id',
  'submit_daily_totals',
  'log_task',
  'scoring_config',
  'game_board',
  'my_day',
  'my_item_detail',
  'my_multipliers',
  'task_result',
  'member_game',
  // Slice 2: twelve writes, eleven reads, and the two predicates the storage
  // rules of the challenge window are written in.
  'ask_challenge',
  'cast_challenge_vote',
  'send_challenge_proof',
  'mark_challenge_result_seen',
  'ask_data_request',
  'answer_data_request',
  'mark_game_result_seen',
  'set_pot_choice',
  'mark_pot_choice_seen',
  'mark_debt_paid',
  'confirm_debt',
  'set_my_profile',
  'what_waits',
  'challenge_preview',
  'challenge_view',
  'request_options',
  'request_preview',
  'shown_data',
  'game_result',
  'debt_view',
  'pot_choice_view',
  'my_profile_view',
  'past_games',
  'challenge_proof_readable',
  'task_proof_readable',
  // Game setup: five writes and one read. The halves of start_game
  // (add_players, freeze_targets), the shared profile write and
  // crew_live_game are not here on purpose: they are the owner's, and
  // crew_live_game granted to the app would have told any account whether
  // any crew has a game (B-6).
  'create_crew',
  'set_up_game',
  'cancel_game',
  'set_game_repeats',
  'replace_crew_invite',
  'setup_view',
];

const SECRET_STEPS = 6543;
const SECRET_WORDS = 'The counter-offer spreadsheet, and I am not telling the crew about it';

/**
 * A game with two players, one of whom has something private: a daily total,
 * a target, a baseline, a described task with its words, and a ledger reason.
 */
async function gameWithASecret() {
  const game = await makeScoringGame({ players: 2 });
  const [owner, nosy] = game.players;

  await putMetrics([
    { userId: owner!.userId, item: 'walk', localDate: addDays(game.today, -2), value: SECRET_STEPS },
  ]);
  await closeDueDays(game.gameId);

  const { data: logged } = await owner!.client.rpc('log_task', {
    p_item: 'side_project',
    p_kind: 'described',
    p_description: SECRET_WORDS,
    p_proof: [{ kind: 'link', url: 'https://example.test/private' }],
  });

  return { game, owner: owner!, nosy: nosy!, taskId: logged.task_id };
}

describe('B-8: a member cannot reach another member s numbers', () => {
  it('no new table answers an account at all, not even on its own rows', async () => {
    const game = await makeScoringGame();

    for (const table of SCORING_TABLES) {
      const { data, error } = await game.me.client.from(table).select('*').limit(1);

      // Either refused outright, or row rules with no policy answer nothing.
      // A row would mean a query path to a number the reads do not hand out.
      expect(error === null ? data : []).toEqual([]);
    }
  });

  it('a crew-mate s game shows points, multipliers and streaks, and nothing behind them', async () => {
    const { game, owner, nosy, taskId } = await gameWithASecret();

    const { data: view, error } = await nosy.client.rpc('member_game', {
      p_game_id: game.gameId,
      p_user_id: owner.userId,
    });

    expect(error).toBeNull();

    const text = JSON.stringify(view);

    expect(privateNumberIn(view, SECRET_STEPS)).toBeNull();
    expect(text).not.toContain(SECRET_WORDS);
    expect(text).not.toContain('example.test');
    // No reason, no value, no target: a reason can hold a raw number.
    expect(text).not.toContain('"value"');
    expect(text).not.toContain('"reason"');
    expect(text).not.toContain('"target"');
    expect(text).not.toContain('"description"');

    // What it does show.
    expect(view.total).toEqual(expect.any(Number));
    expect(view.days[0].items.length).toBe(6);
    // Slice 2 adds the challenge tap: the parent row's id, whether this caller
    // may challenge it, the challenge on it and whether it was struck. Still
    // no value, target, reason or task words (B-8, G-1).
    expect(Object.keys(view.days[0].items[0]).sort()).toEqual([
      'at',
      'challenge',
      'challengeable',
      'item',
      'multiplier',
      'points',
      'scored_item_id',
      'status',
      'streak',
      'struck',
    ]);

    const { data: board } = await nosy.client.rpc('game_board', { p_crew_id: game.crewId });
    const boardText = JSON.stringify(board);

    expect(privateNumberIn(board, SECRET_STEPS)).toBeNull();
    expect(boardText).not.toContain(SECRET_WORDS);

    // And the task's own screen belongs to its owner.
    const { error: stolen } = await nosy.client.rpc('task_result', { p_task_id: taskId });

    expect(stolen).not.toBeNull();
  });

  it('the caller-only reads answer about the caller, whatever game id they are given', async () => {
    const { game, owner, nosy } = await gameWithASecret();

    const { data: mine } = await nosy.client.rpc('my_day', {
      p_game_id: game.gameId,
      p_local_date: addDays(game.today, -2),
    });

    const walk = mine.items.find((item: { item: string }) => item.item === 'walk');

    expect(walk.value).toBeNull();

    const { data: detail } = await nosy.client.rpc('my_item_detail', {
      p_game_id: game.gameId,
      p_item: 'walk',
      p_local_date: addDays(game.today, -2),
    });

    expect(privateNumberIn(detail, SECRET_STEPS)).toBeNull();

    const { data: config } = await nosy.client.rpc('scoring_config', {
      p_game_id: game.gameId,
    });

    // Their own targets only, and the owner's are not in there.
    expect(Object.keys(config.my_targets).sort()).toEqual([
      'eat',
      'gym',
      'rest',
      'run',
      'sleep',
      'walk',
    ]);

    const [targets] = await sql<{ count: number }>(
      'select count(*)::int as count from public.game_targets where game_id = $1::uuid',
      [game.gameId],
    );

    expect(targets!.count).toBe(12);
    expect(owner.userId).not.toBe(nosy.userId);
  });

  it('an outsider cannot read a game at all, and learns nothing about it', async () => {
    const game = await makeScoringGame();
    const outsider = await makeScoringGame();

    for (const call of [
      outsider.me.client.rpc('scoring_config', { p_game_id: game.gameId }),
      outsider.me.client.rpc('game_board', { p_crew_id: game.crewId }),
      outsider.me.client.rpc('my_day', { p_game_id: game.gameId, p_local_date: game.today }),
      outsider.me.client.rpc('my_multipliers', { p_game_id: game.gameId }),
      outsider.me.client.rpc('member_game', {
        p_game_id: game.gameId,
        p_user_id: game.me.userId,
      }),
    ]) {
      const { error } = await call;

      expect(error).not.toBeNull();
    }
  });

  it('a proof photo stays in its own folder, and a crew-mate cannot read it', async () => {
    const game = await makeScoringGame({ players: 2 });
    const [owner, nosy] = game.players;
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03, 0xff, 0xd9]);

    const { error: upload } = await owner!.client.storage
      .from('task-proofs')
      .upload(`${owner!.userId}/proof.jpg`, jpeg, { contentType: 'image/jpeg', upsert: true });

    expect(upload).toBeNull();

    const { error: intoAnotherFolder } = await nosy!.client.storage
      .from('task-proofs')
      .upload(`${owner!.userId}/sneaky.jpg`, jpeg, { contentType: 'image/jpeg' });

    expect(intoAnotherFolder).not.toBeNull();

    const { error: download } = await nosy!.client.storage
      .from('task-proofs')
      .download(`${owner!.userId}/proof.jpg`);

    expect(download).not.toBeNull();

    // The bucket row is Storage's own, so it is read over the direct
    // connection: no API key holds any privilege on that table.
    const [row] = await sql<{ is_public: boolean; size_limit: string; types: string[] }>(
      `select public as is_public, file_size_limit::text as size_limit,
              allowed_mime_types as types
       from storage.buckets where id = 'task-proofs'`,
    );

    expect(row!.is_public).toBe(false);
    expect(row!.size_limit).toBe('5242880');
    expect(row!.types).toEqual(['image/jpeg', 'image/png']);
  });
});

describe('B-9: a member cannot write points', () => {
  it('no insert or update of a scoring table is allowed', async () => {
    const game = await makeScoringGame({ players: 2 });
    const [me, other] = game.players;

    const [item] = await sql<{ id: string }>(
      "select id::text as id from public.scoring_items where key = 'sleep' and scoring_version = 1",
    );

    const refusals = [
      me!.client.from('score_entries').insert({ factor: 'base', points: 99, reason: 'mine' }),
      me!.client.from('scored_items').insert({
        game_id: game.gameId,
        user_id: me!.userId,
        scoring_item_id: item!.id,
        local_date: game.today,
        total_points: 99,
      }),
      me!.client.from('game_targets').insert({
        game_id: game.gameId,
        user_id: me!.userId,
        scoring_item_id: item!.id,
        target: 1,
      }),
      me!.client.from('baselines').insert({
        game_id: game.gameId,
        user_id: me!.userId,
        scoring_item_id: item!.id,
        value: 1,
      }),
      me!.client.from('multiplier_steps').insert({ scoring_version: 1, days: 3, multiplier: 9 }),
      me!.client.from('scoring_items').update({ max_points: 99 }).eq('id', item!.id),
      me!.client.from('scoring_settings').update({ data_deadline_hours: 999 }).eq('scoring_version', 1),
      me!.client.from('daily_metrics').insert({
        user_id: me!.userId,
        scoring_item_id: item!.id,
        local_date: game.today,
        value: 480,
      }),
      me!.client.from('daily_metrics').insert({
        user_id: other!.userId,
        scoring_item_id: item!.id,
        local_date: game.today,
        value: 480,
      }),
      me!.client.from('tasks').insert({
        game_id: game.gameId,
        user_id: other!.userId,
        scoring_item_id: item!.id,
        local_date: game.today,
        kind: 'minutes',
        minutes: 30,
      }),
      me!.client.from('game_participants').insert({
        game_id: game.gameId,
        user_id: me!.userId,
        time_zone: 'UTC',
      }),
    ];

    for (const refusal of refusals) {
      const { error } = await refusal;

      expect(error).not.toBeNull();
    }

    // Counted for this game and these two accounts only: the local stack is
    // shared by every test file in the run.
    const [written] = await sql<{ count: number }>(
      `select ((select count(*) from public.score_entries e
                join public.scored_items s on s.id = e.scored_item_id
                where s.game_id = $1::uuid)
             + (select count(*) from public.game_targets where game_id = $1::uuid and target = 1)
             + (select count(*) from public.baselines where game_id = $1::uuid)
             + (select count(*) from public.daily_metrics where user_id = any($2::uuid[]))
             + (select count(*) from public.tasks where game_id = $1::uuid))::int as count`,
      [game.gameId, [me!.userId, other!.userId]],
    );

    expect(written!.count).toBe(0);
  });

  it('the server s own calls are not granted to an account', async () => {
    const game = await makeScoringGame();

    for (const call of [
      game.me.client.rpc('start_game', { p_game_id: game.gameId }),
      game.me.client.rpc('close_due_days', { p_game_id: game.gameId }),
      game.me.client.rpc('strike_scored_item', { p_scored_item_id: game.gameId }),
      game.me.client.rpc('set_baseline', {
        p_game_id: game.gameId,
        p_user_id: game.me.userId,
        p_item: 'sleep',
        p_value: 1,
      }),
      game.me.client.rpc('score_input', { p_scoring_item_id: game.gameId, p_input: {} }),
      game.me.client.rpc('rescore_from', {
        p_game_id: game.gameId,
        p_user_id: game.me.userId,
        p_scoring_item_id: game.gameId,
        p_from_date: game.today,
      }),
      game.me.client.rpc('score_item_day', {
        p_game_id: game.gameId,
        p_user_id: game.me.userId,
        p_scoring_item_id: game.gameId,
        p_local_date: game.today,
        p_close: true,
      }),
      game.me.client.rpc('user_time_zone', { p_user_id: game.me.userId }),
      // Slice 2: the stage clock, the tally and the pot arithmetic are the
      // server's too (B-13).
      game.me.client.rpc('close_due_challenges', { p_game_id: game.gameId }),
      game.me.client.rpc('close_due_requests', { p_game_id: game.gameId }),
      game.me.client.rpc('finish_due_games', { p_game_id: game.gameId }),
      game.me.client.rpc('advance_challenge', { p_challenge_id: game.gameId }),
      game.me.client.rpc('challenge_tally', { p_challenge_id: game.gameId }),
      game.me.client.rpc('challengeable', {
        p_scored_item_id: game.gameId,
        p_user_id: game.me.userId,
      }),
      game.me.client.rpc('pot_takers', { p_game_id: game.gameId }),
      game.me.client.rpc('close_challenge', {
        p_challenge_id: game.gameId,
        p_outcome: 'struck',
        p_at: new Date().toISOString(),
      }),
    ]) {
      const { error } = await call;

      expect(error).not.toBeNull();
    }
  });

  it('submit_daily_totals and log_task write the caller s rows and nobody else s', async () => {
    const game = await makeScoringGame({ players: 2 });
    const [me, other] = game.players;

    await me!.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'walk', local_date: game.today, value: 9400 }],
    });
    await me!.client.rpc('log_task', {
      p_item: 'rest',
      p_kind: 'minutes',
      p_minutes: 60,
    });

    const [mine] = await sql<{ count: number }>(
      'select count(*)::int as count from public.daily_metrics where user_id = $1::uuid',
      [me!.userId],
    );

    const [theirs] = await sql<{ count: number }>(
      'select count(*)::int as count from public.daily_metrics where user_id = $1::uuid',
      [other!.userId],
    );

    // Walk, and the rest day the logged minutes made.
    expect(mine!.count).toBe(2);
    expect(theirs!.count).toBe(0);

    // One bad row in a batch writes none of them.
    const { data: refused } = await me!.client.rpc('submit_daily_totals', {
      p_rows: [
        { item: 'sleep', local_date: game.today, value: 480 },
        { item: 'not_an_item', local_date: game.today, value: 1 },
      ],
    });

    expect(refused.status).toBe('invalid_input');

    const [afterwards] = await sql<{ count: number }>(
      'select count(*)::int as count from public.daily_metrics where user_id = $1::uuid',
      [me!.userId],
    );

    expect(afterwards!.count).toBe(2);
  });

  it('a task cannot be logged for another day, another item or with somebody else s proof', async () => {
    const game = await makeScoringGame({ players: 2 });
    const [me, other] = game.players;

    // Only an item a person logs, and only a kind that item takes.
    const { data: health } = await me!.client.rpc('log_task', {
      p_item: 'sleep',
      p_kind: 'minutes',
      p_minutes: 60,
    });

    expect(health.status).toBe('invalid_input');

    const { data: wrongKind } = await me!.client.rpc('log_task', {
      p_item: 'rest',
      p_kind: 'described',
      p_description: 'An hour with no screens',
    });

    expect(wrongKind.status).toBe('invalid_input');

    const { data: theirFolder } = await me!.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'described',
      p_description: 'Wrote the proof into their folder',
      p_proof: [{ kind: 'photo', path: `${other!.userId}/proof.jpg` }],
    });

    expect(theirFolder.status).toBe('invalid_input');

    const { data: fourProofs } = await me!.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'described',
      p_description: 'Four pieces of proof',
      p_proof: [
        { kind: 'link', url: 'https://example.test/1' },
        { kind: 'link', url: 'https://example.test/2' },
        { kind: 'link', url: 'https://example.test/3' },
        { kind: 'link', url: 'https://example.test/4' },
      ],
    });

    expect(fourProofs.status).toBe('invalid_input');

    const [tasks] = await sql<{ count: number }>(
      'select count(*)::int as count from public.tasks where user_id = $1::uuid',
      [me!.userId],
    );

    expect(tasks!.count).toBe(0);

    // The day a task counts for is the caller's own today, never an argument.
    const { data: logged } = await me!.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'described',
      p_description: 'A real one',
    });

    expect(logged.status).toBe('ok');

    const [day] = await sql<{ local_date: string }>(
      "select to_char(local_date, 'YYYY-MM-DD') as local_date from public.tasks where id = $1::uuid",
      [logged.task_id],
    );

    expect(day!.local_date).toBe(game.today);
  });
});

describe('B-10: every new table is in the write log', () => {
  it('each scoring table has the log trigger and a uuid id', async () => {
    const missing = await sql<{ table_name: string }>(
      `select c.relname as table_name
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relkind = 'r'
         and c.relname = any($1::text[])
         and not exists (
           select 1 from pg_trigger t
           join pg_proc p on p.oid = t.tgfoid
           where t.tgrelid = c.oid and not t.tgisinternal and p.proname = 'log_write')
       order by c.relname`,
      [SCORING_TABLES],
    );

    expect(missing.map(row => row.table_name)).toEqual([]);

    // The log records which row changed, so a logged table needs a uuid id.
    const wrongKey = await sql<{ table_name: string }>(
      `select c.relname as table_name
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and c.relname = any($1::text[])
         and not exists (
           select 1 from pg_attribute a
           join pg_type ty on ty.oid = a.atttypid
           where a.attrelid = c.oid and a.attname = 'id' and ty.typname = 'uuid'
             and a.attnum > 0 and not a.attisdropped)
       order by c.relname`,
      [SCORING_TABLES],
    );

    expect(wrongKey.map(row => row.table_name)).toEqual([]);
  });

  it('the server s own writes are logged as the server, and the app s as the account', async () => {
    const game = await makeScoringGame();
    const day = addDays(game.today, -2);

    await putMetrics([{ userId: game.me.userId, item: 'walk', localDate: day, value: 9400 }]);
    await closeDueDays(game.gameId);

    const scored = await scoredDay(game.gameId, game.me.userId, 'walk', day);

    const logged = await sql<{ actor: string; action: string }>(
      `select actor, action from public.write_log
       where table_name = 'scored_items' and row_id = $1::uuid order by id`,
      [scored!.id],
    );

    expect(logged.length).toBeGreaterThanOrEqual(1);
    expect(logged[0]!.action).toBe('insert');
    expect(logged[0]!.actor).toBe('server');

    const { data: task } = await game.me.client.rpc('log_task', {
      p_item: 'rest',
      p_kind: 'minutes',
      p_minutes: 45,
    });

    const taskLog = await sql<{ actor: string }>(
      `select actor from public.write_log
       where table_name = 'tasks' and row_id = $1::uuid order by id limit 1`,
      [task.task_id],
    );

    // The row was written by a SECURITY DEFINER function, and the log still
    // records the account that called it.
    expect(taskLog[0]!.actor).toBe(game.me.userId);
  });

  it('no function in the schema is callable by the app beyond the ones it needs', async () => {
    const extra = await sql<{ proname: string }>(
      `select distinct p.proname
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and (has_function_privilege('anon', p.oid, 'execute')
              or has_function_privilege('authenticated', p.oid, 'execute'))
         and not p.proname = any($1::text[])
       order by p.proname`,
      [APP_CALLABLE],
    );

    expect(extra.map(row => row.proname)).toEqual([]);
  });
});
