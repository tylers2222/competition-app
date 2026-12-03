import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { chartLabel, countText, dayAndNumber, endsLabel, ordinalText } from '@/lib/copy';
import type { BoardPlayer, Game } from '@/lib/scoring';
import { color, radius, space, text } from '@/theme/tokens';

/**
 * H-4: the crew's running totals by day. One line per player, the leader
 * yellow, you white and thicker, everyone else thin grey; the x-axis spans
 * the game's dates with today marked and the rest of the game left empty up
 * to a dashed line at the end.
 *
 * Drawn with plain Views. `react-native-svg` is not a dependency of this app
 * and the chart is a handful of straight segments, so a line is a thin View
 * rotated to its own angle rather than a new native module (AGENTS.md: avoid
 * adding native modules).
 */
type Props = {
  game: Game;
  players: readonly BoardPlayer[];
  me: string;
  /** The last day with a point on it. */
  today: string;
};

const HEIGHT = 150;
const AXIS_GAP = 8;
const DOT = 8;

export function RaceChart({ game, players, me, today }: Props) {
  const [width, setWidth] = useState(0);

  const days = daysOf(game.first_day, game.last_day);
  // -1 before the game starts and after it ends: there is no "Today" on
  // the axis then, and putting it at the left end sat it on the first
  // day's own label.
  const todayAt = days.indexOf(today);

  const totals = players.flatMap(player => player.by_day.map(day => day.running_total));
  // A board can go below zero: a day of penalties with nothing scored is a
  // negative running total, and a plot floored at zero drew that line
  // under itself.
  const low = Math.min(0, ...totals);
  const high = Math.max(low + 1, ...totals);

  const leader = players.find(player => player.place === 1) ?? null;
  const mine = players.find(player => player.user_id === me) ?? null;
  const others = players.filter(player => player !== leader && player !== mine);
  // Joint first is first: the frame draws the leading line yellow, and
  // sorting put the other 1st-placed player in front of me.
  const mineLeads = mine?.place === 1;

  const x = (index: number) => (days.length < 2 ? 0 : (index / (days.length - 1)) * width);
  const y = (value: number) => HEIGHT - ((value - low) / (high - low)) * HEIGHT;

  const pointsOf = (player: BoardPlayer) =>
    player.by_day
      .map(day => ({ index: days.indexOf(day.local_date), value: day.running_total }))
      .filter(point => point.index >= 0)
      .sort((a, b) => a.index - b.index)
      .map(point => ({ x: x(point.index), y: y(point.value) }));

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={describe(players, me)}>
      <View style={styles.plot} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? (
          <>
            {/* The game runs to the dashed line; the days after today are empty. */}
            <Dashes />

            {others.map(player => (
              <Line key={player.user_id} points={pointsOf(player)} tone="grey" />
            ))}
            {leader && leader !== mine ? <Line points={pointsOf(leader)} tone="lead" /> : null}
            {mine ? <Line points={pointsOf(mine)} tone={mineLeads ? 'lead' : 'you'} /> : null}

            {leader && leader !== mine ? (
              <EndLabel
                points={pointsOf(leader)}
                width={width}
                tone="lead"
                label={chartLabel(leader.first_name ?? 'They', leader.total)}
              />
            ) : null}
            {mine ? (
              <EndLabel
                points={pointsOf(mine)}
                width={width}
                tone={mineLeads ? 'lead' : 'you'}
                label={chartLabel('You', mine.total)}
              />
            ) : null}
            {others.length > 0 ? (
              <EndLabel
                points={pointsOf(others[0]!)}
                width={width}
                tone="grey"
                label={others
                  .map(player => player.first_name ?? '')
                  .filter(Boolean)
                  .join(', ')}
              />
            ) : null}
          </>
        ) : null}
      </View>

      <View style={styles.axis}>
        {/* On the first day "Today" is the left label, and on the last the
            "Ends" label already names the day, so the marker only sits
            under the plot in between (H-4). */}
        <Text style={[styles.axisLabel, todayAt === 0 && styles.axisToday]}>
          {todayAt === 0 ? 'Today' : dayAndNumber(game.first_day)}
        </Text>
        {todayAt > 0 && todayAt < days.length - 1 ? (
          <Text style={[styles.axisLabel, styles.axisToday, styles.axisTodayAt, { left: x(todayAt) }]}>
            Today
          </Text>
        ) : null}
        <Text style={styles.axisLabel}>{endsLabel(game.last_day)}</Text>
      </View>
    </View>
  );
}

type Tone = 'lead' | 'you' | 'grey';

const TONE: Record<Tone, { color: string; thickness: number }> = {
  lead: { color: color.tint, thickness: 3 },
  you: { color: color.label, thickness: 3.5 },
  grey: { color: color.separator, thickness: 1.5 },
};

/** One player's line, as a rotated View per segment. */
function Line({ points, tone }: { points: { x: number; y: number }[]; tone: Tone }) {
  const style = TONE[tone];

  // Before the game starts nobody has a day yet, so there is no line.
  if (points.length === 0) return null;

  if (points.length === 1) {
    return (
      <View
        style={[
          styles.dot,
          { backgroundColor: style.color, left: points[0]!.x - DOT / 2, top: points[0]!.y - DOT / 2 },
        ]}
      />
    );
  }

  return (
    <>
      {points.slice(1).map((end, index) => {
        const start = points[index]!;
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.hypot(dx, dy);

        return (
          <View
            key={index}
            style={[
              styles.segment,
              {
                backgroundColor: style.color,
                height: style.thickness,
                width: length,
                left: start.x,
                top: start.y - style.thickness / 2,
                transform: [
                  { translateX: -length / 2 },
                  { rotate: `${Math.atan2(dy, dx)}rad` },
                  { translateX: length / 2 },
                ],
              },
            ]}
          />
        );
      })}
      <View
        style={[
          styles.dot,
          {
            backgroundColor: style.color,
            left: points.at(-1)!.x - DOT / 2,
            top: points.at(-1)!.y - DOT / 2,
          },
        ]}
      />
    </>
  );
}

/** The name and points sitting at the end of a line. */
function EndLabel({
  points,
  width,
  tone,
  label,
}: {
  points: { x: number; y: number }[];
  width: number;
  tone: Tone;
  label: string;
}) {
  const last = points.at(-1);

  if (!last || !label) return null;

  // Right of the dot while there is room, left of it near the end of the game.
  const toTheLeft = last.x > width * 0.7;

  return (
    <Text
      numberOfLines={1}
      style={[
        styles.endLabel,
        tone === 'grey' ? styles.endLabelGrey : styles.endLabelStrong,
        toTheLeft
          ? { right: width - last.x + DOT, top: last.y - 18 }
          : { left: last.x + DOT, top: last.y - 18 },
      ]}>
      {label}
    </Text>
  );
}

/** The dashed line at the end of the game. */
function Dashes() {
  return (
    <View style={styles.dashes}>
      {Array.from({ length: 9 }, (_, index) => (
        <View key={index} style={styles.dash} />
      ))}
    </View>
  );
}

function daysOf(firstDay: string, lastDay: string): string[] {
  const days: string[] = [];

  for (let day = firstDay; day <= lastDay && days.length < 400; day = nextDay(day)) {
    days.push(day);
  }

  return days.length > 0 ? days : [firstDay];
}

function nextDay(localDate: string): string {
  const at = new Date(`${localDate}T12:00:00Z`);

  at.setUTCDate(at.getUTCDate() + 1);

  return at.toISOString().slice(0, 10);
}

/** What VoiceOver reads instead of the picture (X-9). */
function describe(players: readonly BoardPlayer[], me: string): string {
  const leader = players.find(player => player.place === 1);
  const mine = players.find(player => player.user_id === me);

  if (!leader || !mine) return 'Points by day for each crew member.';

  return (
    `Points by day for each crew member. ${leader.first_name ?? 'The leader'} leads on ` +
    `${countText(leader.total)}, you are ${ordinalText(mine.place)} on ${countText(mine.total)}.`
  );
}

const styles = StyleSheet.create({
  plot: {
    height: HEIGHT,
    marginTop: space.x4,
  },
  segment: {
    position: 'absolute',
    borderRadius: radius.capsule,
  },
  dot: {
    position: 'absolute',
    width: DOT,
    height: DOT,
    borderRadius: radius.capsule,
  },
  dashes: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'space-between',
  },
  dash: {
    width: 1.5,
    height: 6,
    backgroundColor: color.separator,
    borderRadius: radius.capsule,
  },
  endLabel: {
    position: 'absolute',
    fontSize: text.footnote,
  },
  endLabelStrong: {
    color: color.label,
    fontWeight: '700',
  },
  endLabelGrey: {
    color: color.label2,
  },
  axis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: AXIS_GAP,
  },
  axisLabel: {
    color: color.label2,
    fontSize: text.footnote,
  },
  axisToday: {
    color: color.label,
    fontWeight: '700',
  },
  axisTodayAt: {
    position: 'absolute',
    transform: [{ translateX: -18 }],
  },
});
