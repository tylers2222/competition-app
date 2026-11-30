import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Host, Picker, Text as UIText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import * as Localization from 'expo-localization';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { BackHeader, ErrorText, Title } from '@/components/Header';
import { Ruler } from '@/components/Ruler';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import type { WeightUnit } from '@/lib/model';
import { readUnit, writeUnit } from '@/lib/store';
import {
  DEFAULT_KG,
  defaultUnitForRegion,
  displayValue,
  formatWeight,
  rangeFor,
  shownValue,
  toKg,
  validateWeightKg,
} from '@/lib/weight';
import type { ChosenWeight } from '@/lib/weight';
import { MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * J4.4 > Weight. Screen 5's ruler again, saved on its own this time.
 *
 * S5-3 and S5-4 hold here for the same reason they do there: the value is
 * kept in the unit it was dragged in, and kilograms are worked out once, on
 * Save.
 *
 * Y-1: the change counts from the next game.
 */
export default function YourWeight() {
  const { kg } = useLocalSearchParams<{ kg?: string }>();

  const [chosen, setChosen] = useState<ChosenWeight>(() => {
    const unit = readUnit() ?? defaultUnitForRegion(Localization.getLocales()[0]?.regionCode);
    const saved = validateWeightKg(Number(kg));

    return { unit, value: displayValue(saved.ok ? saved.kg : DEFAULT_KG, unit) };
  });

  const [unit, setUnit] = useState<WeightUnit>(chosen.unit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => rangeFor(unit), [unit]);
  const shown = shownValue(chosen, unit);

  const onUnitChange = useCallback((next: WeightUnit) => {
    setUnit(next);
    writeUnit(next);
  }, []);

  const onSave = useCallback(async () => {
    setBusy(true);
    setError(null);

    try {
      // Null leaves the goal alone: this screen asks one question.
      const result = await backend.setMyProfile(null, toKg(chosen));

      if (result.status !== 'ok') {
        setError(MESSAGES.somethingWentWrong);

        return;
      }

      router.back();
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [chosen]);

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <PrimaryButton label="Save" busy={busy} onPress={() => void onSave()} />
        </View>
      }>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <Title
        title="What do you weigh?"
        subtitle="Sets your food target. A change counts from the next game."
      />

      <View style={styles.middle}>
        <Host matchContents style={styles.switchHost}>
          <Picker
            modifiers={[pickerStyle('segmented')]}
            selection={unit}
            onSelectionChange={next => onUnitChange(next === 'lb' ? 'lb' : 'kg')}>
            <UIText modifiers={[tag('kg')]}>kg</UIText>
            <UIText modifiers={[tag('lb')]}>lb</UIText>
          </Picker>
        </Host>

        <View style={styles.readout} accessibilityElementsHidden>
          <Text style={styles.number}>{formatWeight(shown)}</Text>
          <Text style={styles.unit}>{unit}</Text>
        </View>

        {/* A new unit is a new scale, so the ruler is remounted on it. */}
        <Ruler
          key={unit}
          value={shown}
          min={range.min}
          max={range.max}
          unit={unit}
          onChange={next => setChosen({ unit, value: next })}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: {
    flex: 1,
    justifyContent: 'center',
    gap: space.x6,
  },
  switchHost: {
    alignSelf: 'center',
    width: 160,
    height: MIN_TAP,
  },
  readout: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: space.x1,
  },
  number: {
    color: color.label,
    fontSize: 84,
    fontWeight: '700',
    letterSpacing: -2,
  },
  unit: {
    color: color.label2,
    fontSize: text.title2,
    fontWeight: '600',
  },
  footer: {
    gap: space.x1,
  },
});
