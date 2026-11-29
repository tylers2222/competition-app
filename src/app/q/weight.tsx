import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Host, Picker, Text as UIText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import * as Localization from 'expo-localization';
import { router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { StepHeader, Title } from '@/components/Header';
import { Ruler } from '@/components/Ruler';
import { Screen } from '@/components/Screen';
import type { WeightUnit } from '@/lib/model';
import { patchAnswers, readAnswers, readUnit, rememberStep, writeUnit } from '@/lib/store';
import {
  DEFAULT_KG,
  defaultUnitForRegion,
  displayValue,
  formatWeight,
  rangeFor,
  shownValue,
  toKg,
} from '@/lib/weight';
import type { ChosenWeight } from '@/lib/weight';
import { MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * Screen 5. One large number over a ruler, with a kg/lb switch. No keyboard.
 *
 * The value the person dragged to is held in the unit they dragged in, and
 * the kilograms the server keeps are worked out once, on Continue. In lb a
 * tenth of a pound is 0.045 kg, so holding kilograms instead made the number
 * jump a tenth away from the pointer (S5-3).
 */
export default function Weight() {
  const [chosen, setChosen] = useState<ChosenWeight>(() => {
    // S5-2: the phone's region decides on first view, and the person's own
    // choice is remembered after that.
    const unit = readUnit() ?? defaultUnitForRegion(Localization.getLocales()[0]?.regionCode);

    return { unit, value: displayValue(readAnswers().weightKg ?? DEFAULT_KG, unit) };
  });

  const [unit, setUnit] = useState<WeightUnit>(chosen.unit);

  const range = useMemo(() => rangeFor(unit), [unit]);
  const shown = shownValue(chosen, unit);

  const onUnitChange = useCallback((next: WeightUnit) => {
    setUnit(next);
    writeUnit(next);
  }, []);

  const onContinue = useCallback(() => {
    // SPEC section 3: the answers stay on the phone until Goal → Continue,
    // and kilograms are the stored form, so the conversion happens here.
    patchAnswers({ weightKg: toKg(chosen) });
    rememberStep('goal');
    router.push('/q/goal');
  }, [chosen]);

  return (
    <Screen footer={<PrimaryButton label="Continue" onPress={onContinue} />}>
      <StepHeader step="weight" />
      <Title title="What do you weigh?" subtitle="Sets your food target." />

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

        {/* A new unit is a new scale, so the ruler is remounted on it: that
            is the one moment its scroll position is set from the value. */}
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
    // X-10: every control people tap is at least 44 pt high.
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
    // The frame's readout.
    fontSize: 84,
    fontWeight: '700',
    letterSpacing: -2,
  },
  unit: {
    color: color.label2,
    fontSize: text.title2,
    fontWeight: '600',
  },
});
