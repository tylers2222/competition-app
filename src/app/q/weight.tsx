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
import { stepNumber, type WeightUnit } from '@/lib/model';
import { patchAnswers, readAnswers, readUnit, rememberStep, writeUnit } from '@/lib/store';
import {
  DEFAULT_KG,
  defaultUnitForRegion,
  displayValue,
  formatWeight,
  fromDisplayValue,
  rangeFor,
} from '@/lib/weight';
import { color, space, text } from '@/theme/tokens';

/**
 * Screen 5. One large number over a ruler, with a kg/lb switch. No keyboard.
 *
 * Kilograms are the only value held. Pounds are derived for display, which
 * is what makes S5-4 true: switching the unit cannot change the weight,
 * because switching does not write.
 */
export default function Weight() {
  const [unit, setUnit] = useState<WeightUnit>(
    // S5-2: the phone's region decides on first view, and the person's own
    // choice is remembered after that.
    () => readUnit() ?? defaultUnitForRegion(Localization.getLocales()[0]?.regionCode),
  );

  const [kg, setKg] = useState<number>(() => readAnswers().weightKg ?? DEFAULT_KG);

  const range = useMemo(() => rangeFor(unit), [unit]);
  const shown = displayValue(kg, unit);

  const onUnitChange = useCallback((next: WeightUnit) => {
    setUnit(next);
    writeUnit(next);
  }, []);

  const onContinue = useCallback(() => {
    patchAnswers({ weightKg: kg });
    rememberStep('goal');
    router.push('/q/goal');
  }, [kg]);

  return (
    <Screen footer={<PrimaryButton label="Continue" onPress={onContinue} />}>
      <StepHeader step={stepNumber('weight')} onBack={() => router.back()} />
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

        <Ruler
          value={shown}
          min={range.min}
          max={range.max}
          unit={unit}
          onChange={next => setKg(fromDisplayValue(next, unit))}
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
    height: 36,
  },
  readout: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: space.x1,
  },
  number: {
    color: color.label,
    fontSize: 76,
    fontWeight: '700',
    letterSpacing: -2,
  },
  unit: {
    color: color.label2,
    fontSize: text.title2,
    fontWeight: '600',
  },
});
