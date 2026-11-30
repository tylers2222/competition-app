/**
 * The approved evidence-based targets (write-up "Approved targets", risk T2,
 * DM step 3), loaded as scoring version 2 by
 * 20261130150000_approved_targets.sql.
 *
 * Each test makes real accounts and a real game on the local stack and lets
 * start_game() freeze the targets from the rules, so what is checked is the
 * rows and the function together, never a copy of the arithmetic.
 */
import { describe, expect, it } from 'vitest';

import { admin, makeAccount, makeScoringGame, sql } from './helpers/stack';

type Profile = {
  sex: 'female' | 'male' | null;
  goal: 'cut' | 'bulk' | 'maintain' | null;
  weightKg: number | null;
  birthYear?: number;
};

type Frozen = {
  key: string;
  target: number;
  target_max: number | null;
  safe_min: number | null;
  safe_max: number | null;
};

/** A one-player game on version 2, started the way the owner script starts one. */
async function startVersion2Game(profile: Profile): Promise<{ gameId: string; userId: string }> {
  const player = await makeAccount('Priya', 'Test');

  const { data: crew, error: crewError } = await admin
    .from('crews')
    .insert({ name: 'Northside' })
    .select('id')
    .single();

  if (crewError) throw crewError;

  const startsAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const endsAt = new Date(Date.now() + 5 * 86_400_000).toISOString();

  const { data: game, error: gameError } = await admin
    .from('games')
    .insert({ crew_id: crew.id, starts_at: startsAt, ends_at: endsAt, time_zone: 'UTC', scoring_version: 2 })
    .select('id')
    .single();

  if (gameError) throw gameError;

  const { error: memberError } = await admin
    .from('crew_members')
    .insert({ crew_id: crew.id, user_id: player.userId, joined_at: startsAt });

  if (memberError) throw memberError;

  const { error: profileError } = await admin.from('user_profiles').insert({
    user_id: player.userId,
    birth_year: profile.birthYear ?? 1990,
    sex: profile.sex,
    weight_kg: profile.weightKg,
    goal: profile.goal,
  });

  if (profileError) throw profileError;

  await startGame(game.id);

  return { gameId: game.id, userId: player.userId };
}

async function startGame(gameId: string): Promise<void> {
  const { data, error } = await admin.rpc('start_game', { p_game_id: gameId, p_time_zone: 'UTC' });

  if (error) throw error;

  if (data.status !== 'ok') throw new Error(`start_game said ${data.status}`);
}

async function frozenTargets(gameId: string, userId: string): Promise<Record<string, Frozen>> {
  const rows = await sql<{
    key: string;
    target: string;
    target_max: string | null;
    safe_min: string | null;
    safe_max: string | null;
  }>(
    `select i.key, t.target::text, t.target_max::text, t.safe_min::text, t.safe_max::text
       from public.game_targets t
       join public.scoring_items i on i.id = t.scoring_item_id
      where t.game_id = $1::uuid and t.user_id = $2::uuid`,
    [gameId, userId],
  );

  const toNumber = (value: string | null) => (value === null ? null : Number(value));

  return Object.fromEntries(
    rows.map(row => [
      row.key,
      {
        key: row.key,
        target: Number(row.target),
        target_max: toNumber(row.target_max),
        safe_min: toNumber(row.safe_min),
        safe_max: toNumber(row.safe_max),
      },
    ]),
  );
}

/** The same for everyone: sleep, steps and rest (R1, R2, R15). */
function expectSharedTargets(targets: Record<string, Frozen>) {
  expect(targets.sleep).toMatchObject({ target: 420, target_max: 540, safe_min: 420, safe_max: null });
  expect(targets.walk).toMatchObject({ target: 8000, target_max: null, safe_min: 4000, safe_max: null });
  expect(targets.rest).toMatchObject({ target: 30, target_max: null, safe_min: null, safe_max: null });
}

describe('the approved rules as loaded', () => {
  it('are 18 daily rules for adults, approved at Tyler\'s OK, each with its studies', async () => {
    const rules = await sql<{ key: string; rules: number; citations: number; approved_at: string }>(
      `select i.key, count(distinct t.id)::int as rules, count(c.id)::int as citations,
              min(to_char(t.approved_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) as approved_at
         from public.target_rules t
         join public.scoring_items i on i.id = t.scoring_item_id
         left join public.target_rule_citations c on c.target_rule_id = t.id
        where t.scoring_version = 2 and t.status = 'approved'
          and t.period = 'day' and t.age_min = 18 and t.age_max is null
        group by i.key order by i.key`,
    );

    // Rules per item, and studies per item times its rules (write-up 4.4).
    expect(rules).toEqual([
      { key: 'drink', rules: 3, citations: 3 * 6, approved_at: '2026-11-30T09:38:03Z' },
      { key: 'eat', rules: 9, citations: 9 * 7, approved_at: '2026-11-30T09:38:03Z' },
      { key: 'protein', rules: 3, citations: 3 * 6, approved_at: '2026-11-30T09:38:03Z' },
      { key: 'rest', rules: 1, citations: 1 * 4, approved_at: '2026-11-30T09:38:03Z' },
      { key: 'sleep', rules: 1, citations: 1 * 8, approved_at: '2026-11-30T09:38:03Z' },
      { key: 'walk', rules: 1, citations: 1 * 6, approved_at: '2026-11-30T09:38:03Z' },
    ]);

    const [counts] = await sql<{ all_v2: number; weekly: number; v1_not_sample: number }>(
      `select (select count(*)::int from public.target_rules where scoring_version = 2) as all_v2,
              (select count(*)::int from public.target_rules where period = 'week') as weekly,
              (select count(*)::int from public.target_rules
                where scoring_version = 1 and status <> 'sample') as v1_not_sample`,
    );

    // No weekly rule until the scorer reads the period (D3), and version 1's
    // samples are still samples (contract: a new version, not an edit).
    expect(counts).toEqual({ all_v2: 18, weekly: 0, v1_not_sample: 0 });
  });

  it('gives version 2 the write-up\'s items: no Run, Gym labelled Strength, Protein and Drinks new', async () => {
    const items = await sql<{ key: string; name: string; unit: string }>(
      `select key, name, unit from public.scoring_items
        where scoring_version = 2 order by sort_order`,
    );

    expect(items.map(item => item.key)).toEqual([
      'sleep', 'walk', 'gym', 'eat', 'protein', 'drink', 'rest', 'side_project', 'overtime',
    ]);
    expect(items.find(item => item.key === 'gym')!.name).toBe('Strength');
    expect(items.find(item => item.key === 'protein')!.unit).toBe('grams');
    expect(items.find(item => item.key === 'drink')!.unit).toBe('ml');

    const workouts = await sql<{ activity_type: number }>(
      `select w.activity_type from public.health_workout_types w
        where w.scoring_version = 2 order by w.activity_type`,
    );

    // Traditional and functional strength training only (D11).
    expect(workouts.map(workout => workout.activity_type)).toEqual([20, 50]);
  });

  it('leaves new games on version 1 until the phone reads protein and water', async () => {
    const [column] = await sql<{ column_default: string }>(
      `select column_default from information_schema.columns
        where table_schema = 'public' and table_name = 'games' and column_name = 'scoring_version'`,
    );

    expect(column!.column_default).toBe('1');
  });
});

describe('each approved rule gives the expected target', () => {
  it('a man of 82.4 kg cutting', async () => {
    const { gameId, userId } = await startVersion2Game({ sex: 'male', goal: 'cut', weightKg: 82.4 });
    const targets = await frozenTargets(gameId, userId);

    expectSharedTargets(targets);
    // R3: 1,360 + 11.6/kg, band top 1,530 + 13.05/kg, floor 1,275 + 10.875/kg,
    // ceiling 2,040 + 17.4/kg, each to the nearest 50 kcal.
    expect(targets.eat).toMatchObject({ target: 2300, target_max: 2600, safe_min: 2150, safe_max: 3450 });
    // R12: 1.8 g/kg, floor 0.8, ceiling 3.0, to the nearest 5 g.
    expect(targets.protein).toMatchObject({ target: 150, target_max: null, safe_min: 65, safe_max: 245 });
    // R17.
    expect(targets.drink).toMatchObject({ target: 2000, target_max: null, safe_min: 1500, safe_max: null });
    // Strength has no daily rule (D3) and Run is gone (D2).
    expect(Object.keys(targets).sort()).toEqual(['drink', 'eat', 'protein', 'rest', 'sleep', 'walk']);
  });

  it('a woman of 60 kg maintaining', async () => {
    const { gameId, userId } = await startVersion2Game({ sex: 'female', goal: 'maintain', weightKg: 60 });
    const targets = await frozenTargets(gameId, userId);

    expectSharedTargets(targets);
    // R7.
    expect(targets.eat).toMatchObject({ target: 1900, target_max: 2350, safe_min: 1600, safe_max: 2550 });
    // R14.
    expect(targets.protein).toMatchObject({ target: 70, target_max: null, safe_min: 50, safe_max: 180 });
    // R16.
    expect(targets.drink).toMatchObject({ target: 1500, target_max: null, safe_min: 1500, safe_max: null });
  });

  it('a profile with no sex, 70 kg, bulking, gets the female numbers (D5)', async () => {
    const { gameId, userId } = await startVersion2Game({ sex: null, goal: 'bulk', weightKg: 70 });
    const targets = await frozenTargets(gameId, userId);

    expectSharedTargets(targets);
    // R11 is R8's numbers under sex 'any'.
    expect(targets.eat).toMatchObject({ target: 2350, target_max: 2600, safe_min: 1700, safe_max: 2700 });
    // R13.
    expect(targets.protein).toMatchObject({ target: 110, target_max: null, safe_min: 55, safe_max: 210 });
    // R18.
    expect(targets.drink).toMatchObject({ target: 1500, safe_min: 1500 });
  });

  it('a man of 76 gets the same adult targets: one age band, 18 and over (D4)', async () => {
    const { gameId, userId } = await startVersion2Game({
      sex: 'male',
      goal: 'cut',
      weightKg: 82.4,
      birthYear: 1950,
    });

    const targets = await frozenTargets(gameId, userId);

    expectSharedTargets(targets);
    expect(targets.eat).toMatchObject({ target: 2300, target_max: 2600 });
    expect(targets.protein).toMatchObject({ target: 150 });
  });

  it('a profile with no weight gets no Eat or Protein target, and keeps the rest (D13)', async () => {
    const { gameId, userId } = await startVersion2Game({ sex: 'male', goal: 'cut', weightKg: null });
    const targets = await frozenTargets(gameId, userId);

    // Before the fix start_game froze the base alone: 1,360 kcal for this man.
    expect(targets.eat).toBeUndefined();
    expect(targets.protein).toBeUndefined();
    expectSharedTargets(targets);
    expect(targets.drink).toMatchObject({ target: 2000 });
  });
});

describe('the safe limits', () => {
  it('hold their order for every rule at the lightest and heaviest weight onboarding allows', async () => {
    const broken = await sql<{ id: string; weight: string }>(
      `select t.id, w.kg::text as weight
         from public.target_rules t
         cross join (values (30.0), (250.0)) as w(kg)
         cross join lateral (
           select t.target_base + t.target_per_kg * w.kg as target,
                  case when t.target_max_base is null and t.target_max_per_kg = 0 then null
                       else coalesce(t.target_max_base, 0) + t.target_max_per_kg * w.kg end as top,
                  case when t.safe_min_base is null and t.safe_min_per_kg = 0 then null
                       else coalesce(t.safe_min_base, 0) + t.safe_min_per_kg * w.kg end as floor,
                  case when t.safe_max_base is null and t.safe_max_per_kg = 0 then null
                       else coalesce(t.safe_max_base, 0) + t.safe_max_per_kg * w.kg end as ceiling
         ) v
        where t.scoring_version = 2
          and not (v.target > 0
                   and (v.floor is null or v.floor <= v.target)
                   and (v.top is null or v.top >= v.target)
                   and (v.ceiling is null or v.ceiling >= coalesce(v.top, v.target)))`,
    );

    expect(broken).toEqual([]);
  });

  it('score a day past them as nothing, outside the safe range', async () => {
    const { gameId, userId } = await startVersion2Game({ sex: 'female', goal: 'cut', weightKg: 60 });

    const outcomes = await sql<{ key: string; points: number; safe: boolean; on_target: boolean }>(
      `select i.key, (s ->> 'points')::int as points, (s ->> 'safe')::boolean as safe,
              (s ->> 'on_target')::boolean as on_target
         from public.game_targets t
         join public.scoring_items i on i.id = t.scoring_item_id
         join (values ('sleep', 405), ('walk', 3900), ('eat', 1000), ('protein', 200), ('drink', 1250))
           as d(key, value) on d.key = i.key
         cross join lateral public.score_input(i.id, jsonb_build_object(
           'kind', 'day', 'value', d.value, 'target', t.target, 'target_max', t.target_max,
           'safe_min', t.safe_min, 'safe_max', t.safe_max)) s
        where t.game_id = $1::uuid and t.user_id = $2::uuid
        order by i.key`,
      [gameId, userId],
    );

    // 6 h 45 asleep, 3,900 steps, 1,000 kcal (floor 1,600 at 60 kg),
    // 200 g of protein (ceiling 180 g), 1.25 L to drink (floor 1.5 L).
    expect(outcomes).toEqual(
      ['drink', 'eat', 'protein', 'sleep', 'walk'].map(key => ({
        key,
        points: 0,
        safe: false,
        on_target: false,
      })),
    );
  });
});

describe('a game that started before', () => {
  it('keeps version 1\'s frozen sample targets', async () => {
    // makeScoringGame starts a game on the default version, which is 1.
    const game = await makeScoringGame();
    const before = await frozenTargets(game.gameId, game.me.userId);

    expect(before.sleep).toMatchObject({ target: 480, safe_min: 300, safe_max: 840 });
    expect(before.walk).toMatchObject({ target: 9000 });
    expect(before.protein).toBeUndefined();
    expect(before.drink).toBeUndefined();

    // Setup runs start_game again for whoever joined since; it must leave
    // every frozen target alone.
    await startGame(game.gameId);

    expect(await frozenTargets(game.gameId, game.me.userId)).toEqual(before);
  });

  it('keeps its frozen targets when a rule changes after it started', async () => {
    const { gameId, userId } = await startVersion2Game({ sex: 'female', goal: 'maintain', weightKg: 60 });
    const before = await frozenTargets(gameId, userId);

    // Only this file plays on version 2, and the rule is put back below.
    await sql(
      `update public.target_rules t set target_base = 600
         from public.scoring_items i
        where i.id = t.scoring_item_id and i.scoring_version = 2 and i.key = 'sleep'`,
    );

    try {
      await startGame(gameId);
      expect(await frozenTargets(gameId, userId)).toEqual(before);
    } finally {
      await sql(
        `update public.target_rules t set target_base = 420
           from public.scoring_items i
          where i.id = t.scoring_item_id and i.scoring_version = 2 and i.key = 'sleep'`,
      );
    }
  });
});
