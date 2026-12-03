import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { fullDayText, monthText } from '@/lib/setup-copy';
import {
  addMonths,
  dayOfMonth,
  monthGrid,
  monthOf,
  type LocalDate,
} from '@/lib/setup-rules';
import { setupCalendarDayId } from '@/lib/test-ids';
import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

type Props = {
  /** The day the row shows, which the calendar opens on and marks. */
  selected: LocalDate;
  /** G-3 and G-4: a day the rules refuse is drawn but cannot be tapped. */
  allows: (day: LocalDate) => boolean;
  onPick: (day: LocalDate) => void;
};

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * The month the frame draws inside the Starts and Ends rows.
 *
 * Drawn, not `DateTimePicker`: every day needs `setupCalendarDayId(n)` for a
 * Maestro flow to tap, and a system picker renders its days natively with no
 * testID to give them. One month at a time, and no days of the months either
 * side, so the day number is a unique id (test-ids.ts).
 */
export function SetupCalendar({ selected, allows, onPick }: Props) {
  const [month, setMonth] = useState<LocalDate>(() => monthOf(selected));

  return (
    <View style={styles.calendar}>
      <View style={styles.head}>
        <Text style={styles.month} accessibilityRole="header">
          {monthText(month)}
        </Text>
        <Arrow label="Previous month" back onPress={() => setMonth(addMonths(month, -1))} />
        <Arrow label="Next month" onPress={() => setMonth(addMonths(month, 1))} />
      </View>

      <View style={styles.grid}>
        {WEEKDAYS.map((day, index) => (
          <View key={`${day}${index}`} style={styles.cell}>
            <Text style={styles.weekday}>{day}</Text>
          </View>
        ))}

        {monthGrid(month).map((day, index) =>
          day === null ? (
            <View key={`blank${index}`} style={styles.cell} />
          ) : (
            <Day
              key={day}
              day={day}
              selected={day === selected}
              allowed={allows(day)}
              onPick={onPick}
            />
          ),
        )}
      </View>
    </View>
  );
}

function Day({
  day,
  selected,
  allowed,
  onPick,
}: {
  day: LocalDate;
  selected: boolean;
  allowed: boolean;
  onPick: (day: LocalDate) => void;
}) {
  const state = selected ? ', selected' : allowed ? '' : ', unavailable';

  return (
    <Pressable
      testID={setupCalendarDayId(dayOfMonth(day))}
      accessibilityRole="button"
      accessibilityLabel={`${fullDayText(day)}${state}`}
      accessibilityState={{ selected, disabled: !allowed }}
      disabled={!allowed}
      onPress={() => onPick(day)}
      style={({ pressed }) => [styles.cell, pressed && allowed && styles.pressed]}>
      <View style={[styles.day, selected && styles.daySelected]}>
        <Text
          style={[
            styles.dayText,
            selected && styles.dayTextSelected,
            !allowed && styles.dayTextOff,
          ]}>
          {dayOfMonth(day)}
        </Text>
      </View>
    </Pressable>
  );
}

function Arrow({
  label,
  back,
  onPress,
}: {
  label: string;
  back?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
      <SymbolView
        name={back ? 'chevron.left' : 'chevron.right'}
        size={16}
        weight="semibold"
        tintColor={color.tint}
        fallback={<Text style={styles.arrowFallback}>{back ? '‹' : '›'}</Text>}
      />
    </Pressable>
  );
}

const DAY = 36;

const styles = StyleSheet.create({
  calendar: {
    paddingHorizontal: space.x2,
    paddingBottom: space.x3,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x2,
    paddingHorizontal: space.x2,
    paddingBottom: space.x2,
  },
  month: {
    flex: 1,
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  arrowFallback: {
    color: color.tint,
    fontSize: text.body,
    fontWeight: '600',
  },
  arrow: {
    width: MIN_TAP,
    height: MIN_TAP,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  // Seven to a row (rounded down, so the seventh never wraps), and X-10's 44 pt on every day people tap.
  cell: {
    width: '14.28%',
    height: MIN_TAP,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekday: {
    color: color.label2,
    fontSize: text.footnote,
    fontWeight: '600',
  },
  day: {
    width: DAY,
    height: DAY,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  daySelected: {
    backgroundColor: color.tint,
  },
  dayText: {
    color: color.label,
    fontSize: text.subhead,
  },
  dayTextSelected: {
    color: color.onTint,
    fontWeight: '700',
  },
  dayTextOff: {
    color: color.label2,
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.6,
  },
});
