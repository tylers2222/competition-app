import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { Choice } from '@/components/Choice';
import { StepHeader, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import { stepNumber, type Sex } from '@/lib/model';
import { patchAnswers, readAnswers, rememberStep } from '@/lib/store';
import { space } from '@/theme/tokens';

/** Screen 4. Two large answers, one tap, then Continue. */
export default function SexQuestion() {
  // S4-4: coming back shows the answer chosen before.
  const [sex, setSex] = useState<Sex | null>(() => readAnswers().sex ?? null);

  const onContinue = useCallback(() => {
    if (!sex) return;
    patchAnswers({ sex });
    rememberStep('weight');
    router.push('/q/weight');
  }, [sex]);

  return (
    <Screen
      footer={
        // S4-2: no answer is chosen on first view, so Continue is disabled.
        <PrimaryButton label="Continue" onPress={onContinue} disabled={!sex} />
      }>
      <StepHeader step={stepNumber('sex')} onBack={() => router.back()} />
      <Title title="What's your sex?" subtitle="Targets differ by sex." />

      <View style={styles.answers}>
        <Choice label="Female" selected={sex === 'female'} onPress={() => setSex('female')} />
        <Choice label="Male" selected={sex === 'male'} onPress={() => setSex('male')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  answers: {
    flex: 1,
    justifyContent: 'center',
    gap: space.x3,
    paddingBottom: space.x14,
  },
});
