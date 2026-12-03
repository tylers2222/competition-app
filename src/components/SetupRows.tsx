import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { Card, Footnote, SectionLabel } from './Card';
import { SetupCalendar } from './SetupCalendar';
import { TextButton } from './Buttons';
import { moneyText, shortDay } from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { fullDayText, lengthText, repeatLine } from '@/lib/setup-copy';
import {
  MAX_BUY_IN_CENTS,
  addDays,
  mayBeFirstDay,
  mayBeLastDay,
  type LocalDate,
} from '@/lib/setup-rules';
import { SETUP_IDS } from '@/lib/test-ids';
import type { Setup } from '@/lib/use-setup';
import { MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * Option C: with no game, Home itself is the setup. "The next game", then
 * Starts, Ends, Buy-in and Go again on one card, already filled in, and the
 * button that sets them in Home's footer.
 *
 * The whole thing is local to this component. Its own load failing shows a
 * line and a Try again here, and leaves the rest of Home alone.
 */
export function SetupRows({ setup }: { setup: Setup }) {
  if (setup.loading) {
    return <ActivityIndicator color={color.label2} style={styles.waiting} />;
  }

  if (setup.failure) {
    return (
      <View style={styles.failed}>
        <Footnote>{saveFailureMessage(setup.failure)}</Footnote>
        <TextButton label="Try again" onPress={setup.retry} />
      </View>
    );
  }

  if (!setup.show) return null;

  const { dates, draft, today } = setup;

  return (
    <>
      <SectionLabel trailing={lengthText(dates.lengthDays)}>The next game</SectionLabel>

      <Card>
        <DateRow
          testID={SETUP_IDS.startsRow}
          label="Starts"
          day={dates.firstDay}
          open={setup.open === 'starts'}
          onPress={() => setup.toggle('starts')}
          allows={day => mayBeFirstDay(day, today)}
          onPick={setup.pickDay}
        />

        <DateRow
          testID={SETUP_IDS.endsRow}
          label="Ends"
          day={dates.lastDay}
          open={setup.open === 'ends'}
          onPress={() => setup.toggle('ends')}
          allows={day => mayBeLastDay(day, dates.firstDay)}
          onPick={setup.pickDay}
        />

        <BuyInRow setup={setup} />

        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.label}>Go again</Text>
            <Text style={styles.subtitle}>
              {repeatLine(draft.repeats, addDays(dates.lastDay, 1))}
            </Text>
          </View>
          <Switch
            testID={SETUP_IDS.repeatToggle}
            accessibilityLabel="Go again"
            value={draft.repeats}
            onValueChange={setup.setRepeats}
            trackColor={{ false: color.raised, true: color.tint }}
            thumbColor={color.label}
          />
        </View>
      </Card>

      {setup.message ? <Footnote>{setup.message}</Footnote> : null}
    </>
  );
}

/**
 * A date row with the frame's calendar under it. The calendar is inside the
 * row rather than in a sheet, so the two dates and what they do to each
 * other stay on screen while one of them is being changed.
 */
function DateRow({
  testID,
  label,
  day,
  open,
  onPress,
  allows,
  onPick,
}: {
  testID: string;
  label: string;
  day: LocalDate;
  open: boolean;
  onPress: () => void;
  allows: (day: LocalDate) => boolean;
  onPick: (day: LocalDate) => void;
}) {
  return (
    <View>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${fullDayText(day)}`}
        accessibilityState={{ expanded: open }}
        onPress={onPress}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <Text style={[styles.label, styles.fill]}>{label}</Text>
        <View style={styles.pill}>
          <Text style={[styles.pillText, open && styles.pillTextOpen]}>{shortDay(day)}</Text>
        </View>
      </Pressable>

      {open ? <SetupCalendar selected={day} allows={allows} onPick={onPick} /> : null}
    </View>
  );
}

/** G-5: a whole amount each, and zero means there is no pot at all. */
function BuyInRow({ setup }: { setup: Setup }) {
  const amount = moneyText(setup.draft.buyInCents, setup.currency);

  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.label}>Buy-in</Text>
        <Text style={styles.subtitle}>
          Each. {moneyText(0, setup.currency)} means no pot.
        </Text>
      </View>

      <Text
        accessible
        accessibilityLabel={`Buy-in, ${amount} each`}
        style={styles.amount}>
        {amount}
      </Text>

      <Step
        testID={SETUP_IDS.buyInLess}
        label={`Less than ${amount}`}
        symbol="minus"
        glyph="−"
        disabled={setup.draft.buyInCents === 0}
        onPress={() => setup.stepBuyIn('down')}
      />
      <Step
        testID={SETUP_IDS.buyInMore}
        label={`More than ${amount}`}
        symbol="plus"
        glyph="+"
        disabled={setup.draft.buyInCents === MAX_BUY_IN_CENTS}
        onPress={() => setup.stepBuyIn('up')}
      />
    </View>
  );
}

function Step({
  testID,
  label,
  symbol,
  glyph,
  disabled,
  onPress,
}: {
  testID: string;
  label: string;
  symbol: 'minus' | 'plus';
  glyph: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.step, disabled && styles.stepOff, pressed && styles.pressed]}>
      <SymbolView
        name={symbol}
        size={15}
        weight="semibold"
        tintColor={color.label}
        fallback={<Text style={styles.stepGlyph}>{glyph}</Text>}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  waiting: {
    marginTop: space.x6,
  },
  failed: {
    alignItems: 'flex-start',
    marginTop: space.x4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x2,
    minHeight: MIN_TAP + 4,
    paddingHorizontal: space.x4,
    paddingVertical: space.x2,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  fill: {
    flex: 1,
  },
  label: {
    color: color.label,
    fontSize: text.body,
  },
  subtitle: {
    color: color.label2,
    fontSize: text.footnote,
  },
  // The frame draws the date as a tappable chip, yellow while its calendar
  // is open, which is the one thing that says where the calendar came from.
  pill: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: space.x3,
    borderRadius: space.x2,
    backgroundColor: color.raised,
  },
  pillText: {
    color: color.label,
    fontSize: text.subhead,
    fontWeight: '600',
  },
  pillTextOpen: {
    color: color.tint,
  },
  amount: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  step: {
    width: MIN_TAP,
    height: MIN_TAP,
    borderRadius: space.x2,
    backgroundColor: color.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: {
    opacity: 0.35,
  },
  stepGlyph: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.6,
  },
});
