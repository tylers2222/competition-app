# Pre-game contract

Names, types and signatures for the pre-game screens. The slices build from this at the same time. The rules are in the product spec, `docs/product/pre-game.md` (branch `pre-game-spec` until it merges). Where the design notes disagree with the spec, the spec wins.

## Screens and file owners

Every route takes `crewId`. All are registered in the route guard (`src/lib/model.ts`) already.

**`screens-1`**

| Screen | File | Component |
|---|---|---|
| Home, game upcoming | `src/app/home.tsx`, `src/components/PreGameHome.tsx` | `Home`, `PreGameHome` |
| Home, no game | the same two files | the same |
| Get ready, `/get-ready` | `src/app/get-ready.tsx`, `src/lib/get-ready.ts` | `GetReady`, `useGetReady` |

**`screens-2`**

| Screen | File | Component |
|---|---|---|
| One item, 7 and 30 days, `/history?item=` | `src/app/history.tsx` | `History` |
| Your record, `/record` | `src/app/record.tsx` | `Record` |
| How points work, `/how-points-work` | `src/app/how-points-work.tsx` | `HowPointsWork` |
| The crew, `/crew-members` | `src/app/crew-members.tsx` | `CrewMembers` |

`crew.tsx` is the last onboarding screen, so the crew has its own route.

**Others**

| Owner | Files |
|---|---|
| `pre-game-db` | one new migration in `supabase/`, and its tests |
| `pre-game-health` | `src/lib/health.ts`, `src/lib/health-history.ts`, and their tests |

The slices do not edit `src/lib/model.ts`, `scoring.ts`, `backend.ts`, `database.types.ts`, `copy.ts` or an existing component. Put new text and new components in a new file that your slice owns.

## Server read

One new function. It returns the caller's own record only.

```ts
my_record(p_crew_id: uuid) -> jsonb            // SQL
myRecord(crewId: string): Promise<MyRecord>    // src/lib/backend.ts

type MyRecord = { games: RecordGame[] };       // oldest first
type RecordGame = {
  game_id: string; first_day: string; last_day: string;
  place: number | null; outcome: Outcome | null; final_points: number | null;
  players: number;
  by_day: { local_date: string; points: number }[];
  by_item: { item: ItemKey; points: number }[];
};
```

- It lists the same games as `past_games(p_crew_id)`: ended, not voided, and played by the caller. No games gives `{ "games": [] }`. A caller who is not in the crew is refused.
- `place`, `outcome` and `final_points` are null until the results are frozen.
- The spec scopes the record to one crew. The first brief said "across crews".

The other data has a read already:

| Data | Read |
|---|---|
| Dates, time zone, Health settings, crew faces | `gameBoard(crewId)`. `game` is null with no game |
| The member's targets, per item | `scoringConfig(gameId).my_targets`. No entry means no target |
| Games won in the crew | `pastGames(crewId)` |
| Pot choice and buy-in | `potChoiceView(gameId)` |
| Goal and weight | `myProfileView(crewId)` |
| What waits | `whatWaits(gameId)` |

## Health history (PROPOSED)

The `pre-game-health` task had exported no names when this was written, so these are not copied from it. It builds `src/lib/health-history.ts` to these names, or says in its thread what changed.

```ts
type HealthDay = { local_date: string; values: Partial<Record<HealthItem, number>> };
type HealthWindow = { timeZone: string; settings: HealthReadSettings };
type HealthHistoryState =
  | { status: 'loading' } | { status: 'ready'; days: HealthDay[] } | { status: 'failed' };
type HealthHistory = { state: HealthHistoryState; refresh: () => void };

readHealthHistory(days: number, window: HealthWindow | null): Promise<HealthDay[]>
useHealthHistory(days: number | null, window: HealthWindow | null): HealthHistory
```

- `window` is null with no game. The health task sets the defaults.
- An item with no data has no key. It is never 0.
- Never upload these days.
- Today `readGameTotals` hides a failed read, so the health task must make `failed` reachable ("Try again" needs it).

## Get ready

```ts
type GetReadyStep =
  | { row: 'sleep_and_steps'; missing: ('sleep' | 'walk')[] }
  | { row: 'food'; missing: 'eat'[] }
  | { row: 'pot'; missing: 'pot'[] }
  | { row: 'goal_and_weight'; missing: ('goal' | 'weight')[] };
type GetReadyState = { status: 'checking' } | { status: 'ready'; steps: GetReadyStep[] };

useGetReady(crewId: string | null, health: HealthHistoryState): GetReadyState
```

A step is done when `missing` is empty. "Fix" on a Health row opens `/history` for that item, not `/health`.

## One Home, shared with game-setup

`home.tsx` belongs to `screens-1` in this feature. game-setup changes it too, and the integrate task merges the two.

| State | Button | Body |
|---|---|---|
| Upcoming | Get ready | `PreGameHome` |
| No game | "Set up a game" once game-setup merges, and Get ready becomes a row. Until then, Get ready | `PreGameHome` |
| Last game ended, none next | the same as no game | as today |
| Running | Log a task | as today |
