import { StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { SFSymbol } from 'expo-symbols';

import type { ItemKey } from '@/lib/scoring';
import { color, radius } from '@/theme/tokens';

/**
 * The frame's coloured tile in front of a row: "sleep = bed icon (purple),
 * walk = walking icon (orange), gym = dumbbell icon (green), run = running
 * icon (green), eat = fork-and-knife icon (pink), rest = sofa icon (light
 * blue), task = code `</>` icon (grey)".
 *
 * One table, so an item added to `scoring_items` later needs one row here
 * and nothing else.
 */
const TILES: Record<ItemKey, { icon: SFSymbol; tint: string }> = {
  sleep: { icon: 'bed.double.fill', tint: color.sleep },
  walk: { icon: 'figure.walk', tint: color.steps },
  gym: { icon: 'dumbbell.fill', tint: color.workout },
  run: { icon: 'figure.run', tint: color.workout },
  eat: { icon: 'fork.knife', tint: color.food },
  rest: { icon: 'sofa.fill', tint: color.rest },
  side_project: { icon: 'chevron.left.forwardslash.chevron.right', tint: color.task },
  overtime: { icon: 'chevron.left.forwardslash.chevron.right', tint: color.task },
};

export const ICON_SIZE = 36;

/** The item's colour, for the bars of its own chart. */
export function tintFor(item: ItemKey): string {
  return TILES[item].tint;
}

/** Decorative: the row beside it already names the item, so VoiceOver skips it. */
export function ItemIcon({ item }: { item: ItemKey }) {
  const tile = TILES[item];

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.tile, { backgroundColor: tile.tint }]}>
      <SymbolView name={tile.icon} size={18} tintColor={color.label} fallback={<View />} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
