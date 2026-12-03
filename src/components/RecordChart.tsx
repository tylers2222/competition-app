import { StyleSheet, Text, View } from 'react-native';

import { color, space, text } from '@/theme/tokens';

/**
 * Your record's "Points by day": one group of bars per game, oldest first,
 * with the game the member won in the one yellow (X-2).
 *
 * R-2: a day can be below zero, because a miss takes points off. Those bars
 * hang below the line the rest stand on, so a bad day reads as a bad day
 * rather than as no day at all.
 *
 * Plain Views, as the app's other charts are drawn.
 */
/** One day of a game. Below zero is allowed, because a miss costs (R-2). */
export type GameDay = { local_date: string; points: number };

export type GameBars = {
  key: string;
  /** Oldest first. */
  days: readonly GameDay[];
  won: boolean;
  /** Under the group: the place, then the day it started. */
  place: string;
  when: string;
};

type Props = {
  games: readonly GameBars[];
  /** One sentence for VoiceOver. */
  description: string;
};

const PLOT = 120;

export function RecordChart({ games, description }: Props) {
  const points = games.flatMap(game => game.days.map(day => day.points));
  // One scale for every game, so a bar means the same thing across the
  // chart. The biggest day sets it, up or down.
  const reach = Math.max(1, ...points.map(Math.abs));
  const above = Math.max(0, ...points);
  // The line sits where zero is. With no day below it, it is the floor.
  const top = (above / reach) * PLOT;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={description}
      style={styles.root}>
      <View style={styles.plot}>
        {games.map(game => (
          <View key={game.key} style={styles.group}>
            <View style={[styles.bars, { height: PLOT }]}>
              {game.days.map(day => (
                <View key={day.local_date} style={styles.slot}>
                  <View style={[styles.column, { height: top }]}>
                    {day.points > 0 ? (
                      <View
                        style={[
                          styles.bar,
                          styles.up,
                          { height: height(day.points, reach), backgroundColor: paint(game.won) },
                        ]}
                      />
                    ) : null}
                  </View>

                  <View style={styles.below}>
                    {day.points < 0 ? (
                      <View
                        style={[
                          styles.bar,
                          styles.down,
                          { height: height(day.points, reach), backgroundColor: color.alert },
                        ]}
                      />
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          </View>
        ))}

        <View style={[styles.zero, { top }]} />
      </View>

      <View style={styles.captions}>
        {games.map(game => (
          <View key={game.key} style={styles.caption}>
            <Text style={styles.place} numberOfLines={1}>
              {game.place}
            </Text>
            <Text style={styles.when} numberOfLines={1}>
              {game.when}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A day of no points still shows, as the thinnest mark the bar can be. */
function height(points: number, reach: number): number {
  return Math.max(2, (Math.abs(points) / reach) * PLOT);
}

/** X-2: the one yellow marks the game they won. */
function paint(won: boolean): string {
  return won ? color.tint : color.label;
}

/**
 * The empty state (11): the chart keeps its place and says when it starts,
 * so the screen is never blank.
 */
export function EmptyRecordChart({
  message,
  from,
  to,
}: {
  message: string;
  from: string | null;
  to: string | null;
}) {
  return (
    <View style={styles.root}>
      <View style={styles.emptyPlot}>
        <Text style={styles.emptyMessage}>{message}</Text>
      </View>

      {from && to ? (
        <>
          <View style={styles.rule} />
          <View style={styles.dates}>
            <Text style={styles.when}>{from}</Text>
            <Text style={styles.when}>{to}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: space.x3,
  },
  plot: {
    height: PLOT,
    flexDirection: 'row',
    gap: space.x3,
  },
  group: {
    flex: 1,
  },
  bars: {
    flexDirection: 'row',
    gap: 1,
  },
  slot: {
    flex: 1,
  },
  column: {
    justifyContent: 'flex-end',
  },
  below: {
    flex: 1,
  },
  bar: {
    width: '100%',
  },
  up: {
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  down: {
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  zero: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.separator,
  },
  captions: {
    flexDirection: 'row',
    gap: space.x3,
  },
  caption: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  place: {
    color: color.label,
    fontSize: text.caption,
    fontWeight: '700',
  },
  when: {
    color: color.label2,
    fontSize: text.caption,
  },
  emptyPlot: {
    height: PLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyMessage: {
    color: color.label2,
    fontSize: text.body,
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.separator,
  },
  dates: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
