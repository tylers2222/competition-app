import { useCallback, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';

import { useFirstRun } from '@/lib/first-run-state';
import { QUESTION_COUNT, backDestinationFor, hrefFor, stepNumber } from '@/lib/model';
import type { QuestionStep } from '@/lib/model';
import { readPendingChoice } from '@/lib/store';
import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

type StepHeaderProps = {
  /** The question this header belongs to: it numbers the bar and aims Back. */
  step: QuestionStep;
};

/**
 * Screens 3 to 6: the round back button beside a progress bar of four
 * segments (S3-1). X-4 gives these screens a back button; the screens that
 * have none do not render this.
 *
 * Back lives here rather than in each question, so there is one answer to
 * "where does Back go" and a question added later cannot get it wrong.
 */
export function StepHeader({ step }: StepHeaderProps) {
  const { invitations } = useFirstRun();
  const current = stepNumber(step);

  const onBack = useCallback(() => {
    // S4-4, S5-5, S6-6: pop when there is something behind this screen. After
    // a relaunch the launch table opened this question as the only screen, so
    // Back names where it goes instead of popping nothing.
    if (router.canGoBack()) {
      router.back();

      return;
    }

    // Read now rather than from the context: Back is a tap, and the choice
    // it goes back to is whichever one is on the phone at that moment.
    router.replace(hrefFor(backDestinationFor(step, invitations.length, readPendingChoice())));
  }, [invitations.length, step]);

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
        accessibilityLabel={`Question ${current} of ${QUESTION_COUNT}`}>
        {Array.from({ length: QUESTION_COUNT }, (_, index) => (
          <View
            key={index}
            style={[styles.segment, index < current ? styles.segmentOn : styles.segmentOff]}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * The home screens' header: the same round back button, with no progress
 * bar behind it. Back pops, or names where it goes when a scheme link
 * opened this screen as the only one on the stack.
 */
export function BackHeader({ fallback, trailing }: { fallback: string; trailing?: ReactNode }) {
  const onBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();

      return;
    }

    router.replace(fallback);
  }, [fallback]);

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

      <View style={styles.headerRest}>{trailing}</View>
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
  headerRest: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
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
