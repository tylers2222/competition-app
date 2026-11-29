import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Host, Picker, Text as UIText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { StepHeader, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import { birthYears, defaultBirthYear } from '@/lib/age';
import { stepNumber } from '@/lib/model';
import { patchAnswers, readAnswers, rememberStep } from '@/lib/store';
import { space } from '@/theme/tokens';

/**
 * Screen 3. One question, on iOS's own wheel.
 *
 * The wheel is @expo/ui's SwiftUI Picker, which is the real UIPickerView, so
 * it brings its own feel and its own VoiceOver behaviour rather than an
 * imitation (X-9).
 */
export default function BirthYear() {
  const years = useMemo(() => birthYears(), []);
  // S3-3 and S3-5: this year minus 30 on first view, and the year chosen
  // before when they come forward again.
  const [year, setYear] = useState<number>(() => readAnswers().birthYear ?? defaultBirthYear());

  const onContinue = useCallback(() => {
    patchAnswers({ birthYear: year });
    rememberStep('sex');
    router.push('/q/sex');
  }, [year]);

  return (
    <Screen
      footer={
        // S3-3: "Continue" is enabled, because the wheel always has a value.
        <PrimaryButton label="Continue" onPress={onContinue} />
      }>
      <StepHeader step={stepNumber('birth-year')} onBack={() => router.back()} />
      <Title title={'What year\nwere you born?'} subtitle="Sets your targets. Only you see it." />

      <View style={styles.wheel}>
        {/* A wheel stretches to the width it is given, so the Host is sized
            rather than left to match its contents. */}
        <Host style={styles.host}>
          <Picker
            modifiers={[pickerStyle('wheel')]}
            label="Year of birth"
            selection={year}
            onSelectionChange={next => setYear(Number(next))}>
            {years.map(value => (
              <UIText key={value} modifiers={[tag(value)]}>
                {String(value)}
              </UIText>
            ))}
          </Picker>
        </Host>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wheel: {
    flex: 1,
    justifyContent: 'center',
  },
  host: {
    width: '100%',
    height: 220,
  },
});
