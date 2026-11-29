import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { QUESTION_COUNT } from '@/lib/model';
import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

type StepHeaderProps = {
  /** 1 to 4. */
  step: number;
  onBack: () => void;
};

/**
 * Screens 3 to 6: the round back button beside a progress bar of four
 * segments (S3-1). X-4 gives these screens a back button; the screens that
 * have none do not render this.
 */
export function StepHeader({ step, onBack }: StepHeaderProps) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={onBack}
        hitSlop={8}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
        <SymbolView
          name="chevron.left"
          size={18}
          tintColor={color.label}
          weight="semibold"
          fallback={<Text style={styles.backFallback}>‹</Text>}
        />
      </Pressable>

      <View
        style={styles.progress}
        accessibilityRole="progressbar"
        accessibilityLabel={`Question ${step} of ${QUESTION_COUNT}`}>
        {Array.from({ length: QUESTION_COUNT }, (_, index) => (
          <View
            key={index}
            style={[styles.segment, index < step ? styles.segmentOn : styles.segmentOff]}
          />
        ))}
      </View>
    </View>
  );
}

type TitleProps = {
  title: string;
  subtitle?: string;
};

/** The frame's 34 pt bold question over a 17 pt grey line. */
export function Title({ title, subtitle }: TitleProps) {
  return (
    <View style={styles.titleBlock}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

/** The message under a field or a set of buttons (SPEC section 6). */
export function ErrorText({ children }: { children: string }) {
  return (
    <Text style={styles.error} accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    height: MIN_TAP,
    marginTop: space.x2,
  },
  back: {
    width: MIN_TAP,
    height: MIN_TAP,
    borderRadius: radius.capsule,
    backgroundColor: color.cell,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backFallback: {
    color: color.label,
    fontSize: 24,
    lineHeight: 26,
  },
  pressed: {
    opacity: 0.7,
  },
  progress: {
    flex: 1,
    flexDirection: 'row',
    gap: space.x2,
  },
  segment: {
    flex: 1,
    height: 4,
    borderRadius: radius.capsule,
  },
  segmentOn: {
    backgroundColor: color.tint,
  },
  segmentOff: {
    backgroundColor: color.separator,
  },
  titleBlock: {
    marginTop: space.x6,
    gap: space.x2,
  },
  title: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: color.label2,
    fontSize: text.body,
  },
  error: {
    color: color.label2,
    fontSize: text.subhead,
    marginTop: space.x3,
    textAlign: 'center',
  },
});
