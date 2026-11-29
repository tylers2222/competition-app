import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { color, radius, space, text } from '@/theme/tokens';

type Props = TextInputProps & {
  /** The code field on screen 2b is centred and spaced out; a name is not. */
  variant?: 'text' | 'code';
};

/** The frame's one field: a dark rounded box on the ground. */
export function Field({ variant = 'text', style, ...props }: Props) {
  return (
    <TextInput
      placeholderTextColor={color.label2}
      selectionColor={color.tint}
      style={[styles.field, variant === 'code' && styles.code, style]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: 56,
    borderRadius: radius.xl,
    backgroundColor: color.cell,
    paddingHorizontal: space.x4,
    color: color.label,
    fontSize: text.title2,
  },
  code: {
    // The frame draws the code field taller, rounder and larger than a name.
    minHeight: 72,
    borderRadius: radius.cell,
    fontSize: 26,
    textAlign: 'center',
    letterSpacing: 4,
    fontWeight: '600',
  },
});
