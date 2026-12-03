-- The caller's own points in a crew's finished games (docs/pre-game-contract.md,
-- "Server read"). The same games as past_games(), oldest first. No new storage.

begin;

-- by_day and by_item count what the board counts: live entries of days that
-- were not struck. Place, outcome and final points are null until frozen.
create or replace function public.my_record(p_crew_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_games jsonb;
begin
  if not public.is_crew_member(p_crew_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  with played as (
    select g.id, g.first_day, g.last_day, g.ends_at
    from public.games g
    join public.game_participants p on p.game_id = g.id and p.user_id = v_uid
    where g.crew_id = p_crew_id and g.voided_at is null
      and g.first_day is not null
      and public.game_state(g.id) = 'ended'
  ),
  -- The one row set the two groupings read, so "what counts on the board" is
  -- written once: a live entry under a day that was not struck.
  live as (
    select s.game_id, s.local_date, i.key, i.sort_order, e.points
    from public.scored_items s
    join public.score_entries e on e.scored_item_id = s.id
    join public.scoring_items i on i.id = s.scoring_item_id
    where s.user_id = v_uid
      and s.struck_at is null
      and e.superseded_at is null
      and s.game_id in (select pl.id from played pl)
  ),
  days as (
    select l.game_id, l.local_date, sum(l.points)::int as points
    from live l group by l.game_id, l.local_date
  ),
  -- Grouped by the item's key and not its row: scoring_items is versioned, so
  -- a key the caller played under two versions is one line on the screen.
  items as (
    select l.game_id, l.key, min(l.sort_order) as sort_order,
           sum(l.points)::int as points
    from live l group by l.game_id, l.key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'game_id', pl.id,
           'first_day', pl.first_day,
           'last_day', pl.last_day,
           'place', (select r.place from public.game_results r
                      where r.game_id = pl.id and r.user_id = v_uid),
           'outcome', (select r.outcome from public.game_results r
                        where r.game_id = pl.id and r.user_id = v_uid),
           'final_points', (select r.final_points from public.game_results r
                             where r.game_id = pl.id and r.user_id = v_uid),
           'players', (select count(*)::int from public.game_participants p
                        where p.game_id = pl.id),
           'by_day', (select coalesce(jsonb_agg(jsonb_build_object(
                               'local_date', d.local_date, 'points', d.points)
                             order by d.local_date), '[]'::jsonb)
                        from days d where d.game_id = pl.id),
           'by_item', (select coalesce(jsonb_agg(jsonb_build_object(
                                'item', it.key, 'points', it.points)
                              order by it.sort_order, it.key), '[]'::jsonb)
                         from items it where it.game_id = pl.id))
         order by pl.ends_at, pl.id), '[]'::jsonb)
    into v_games
    from played pl;

  return jsonb_build_object('games', v_games);
end;
$$;

-- A new function is executable by PUBLIC until it is revoked here.
revoke all on function public.my_record(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_record(uuid) to authenticated;


commit;
