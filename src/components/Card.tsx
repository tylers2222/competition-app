import { Children, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ICON_SIZE } from './ItemIcon';
import { CARD_RADIUS, color, space, text } from '@/theme/tokens';

/**
 * The frame's grouped list: rows on one rounded dark card, divided by a hair
 * line that starts where the row's text does. Screen, label and footnote
 * sit around it.
 */
export function Card({ children, inset }: { children: ReactNode; inset?: boolean }) {
  const rows = Children.toArray(children).filter(Boolean);

  return (
    <View style={styles.card}>
      {rows.map((row, index) => (
        <View key={index}>
          {index > 0 ? (
            <View style={[styles.separator, inset && styles.separatorInset]} />
          ) : null}
          {row}
        </View>
      ))}
    </View>
  );
}

type LabelProps = {
  children: string;
  /** The frame puts today's total on the right of "Non-negotiables". */
  trailing?: string;
};

/** The small grey header over a group. */
export function SectionLabel({ children, trailing }: LabelProps) {
  return (
    <View style={styles.label}>
      <Text style={styles.labelText} accessibilityRole="header">
        {children}
      </Text>
      {trailing ? <Text style={styles.labelText}>{trailing}</Text> : null}
    </View>
  );
}

/** The small grey line under a group. */
export function Footnote({ children }: { children: ReactNode }) {
  return <Text style={styles.footnote}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.cell,
    borderRadius: CARD_RADIUS,
    overflow: 'hidden',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.separator,
    marginLeft: space.x4,
  },
  separatorInset: {
    // Lines up under the title of a row that leads with an icon tile.
    marginLeft: space.x4 + ICON_SIZE + space.x3,
  },
  label: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: space.x4,
    marginTop: space.x4,
    marginBottom: space.x2,
  },
  labelText: {
    color: color.label2,
    fontSize: text.footnote,
    fontWeight: '600',
  },
  footnote: {
    color: color.label2,
    fontSize: text.footnote,
    lineHeight: 18,
    marginTop: space.x3,
    paddingHorizontal: space.x1,
  },
});
