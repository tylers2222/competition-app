import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';

import { Avatar } from './Avatar';
import { TextButton } from './Buttons';
import { Card, SectionLabel } from './Card';
import { PreGameItemRow } from './PreGameItemRow';
import { nameList } from '@/lib/copy';
import type { HealthDay, HealthHistoryState, HealthItem } from '@/lib/health-history';
import { hasTarget } from '@/lib/on-target';
import { healthItemsOf, itemWeek } from '@/lib/pre-game-days';
import {
  HEALTH_FAILED,
  OWN_DAYS_LABEL,
  OWN_DAYS_PRIVACY,
  READING_HEALTH,
  crewLine,
  itemDetail,
  itemName,
  itemValue,
  recordLine,
} from '@/lib/pre-game-home-copy';
import { itemOf, targetOf } from '@/lib/scoring';
import type { BoardPlayer, GameBoard, PastGames, ScoringConfig } from '@/lib/scoring';
import { MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * The body of Home with an upcoming game or no game: who is in, the member's
 * own last days of each item, and the two screens that explain the rest.
 * Home keeps the title, the rows of what waits and the button.
 *
 * Nothing here waits for Apple Health. The crew comes from `game_board`,
 * which Home already has, so this draws at once and the item rows fill in
 * when the phone has read the days (check 18).
 *
 * Every row opens a screen (check 1). Raw numbers are the member's own and
 * no other member's appear (check 2).
 */
export type PreGameHomeProps = {
  board: GameBoard;
  photoUrls: Record<string, string>;
  /**
   * The game's settings and the member's own targets. Null with no game, and
   * null when the read did not answer, which leaves plain-number rows rather
   * than an empty screen.
   */
  config: ScoringConfig | null;
  health: HealthHistoryState;
  onRetryHealth: () => void;
  /**
   * The games the member played. Wins on Home are counted from these and
   * never from `my_record`, which no live database has yet.
   */
  past: PastGames | null;
  /** Today, read in the game's zone (SC-16). */
  today: string;
};

export function PreGameHome({
  board,
  photoUrls,
  config,
  health,
  onRetryHealth,
  past,
  today,
}: PreGameHomeProps) {
  const crewId = board.crew.id;
  const game = board.game;
  const days = health.status === 'ready' ? health.days : [];
  const record = recordLine(past, game?.first_day ?? null);

  return (
    <>
      <Card>
        <LinkRow
          leading={<Faces board={board} photoUrls={photoUrls} />}
          title={crewLine(board.players.length, board.crew.name, game !== null)}
          // A member who joined after `start_game` ran is in the crew but
          // not in this game, so the count leaves them out. The names say
          // the same thing rather than contradicting it with a "You".
          subtitle={nameList([
            ...(board.players.some(player => player.user_id === board.me) ? ['You'] : []),
            ...others(board).map(player => player.first_name ?? 'Them'),
          ])}
          onPress={() => router.push(`/crew-members?crewId=${encodeURIComponent(crewId)}`)}
        />
      </Card>

      <SectionLabel trailing={health.status === 'loading' ? READING_HEALTH : OWN_DAYS_PRIVACY}>
        {OWN_DAYS_LABEL}
      </SectionLabel>

      {health.status === 'failed' ? (
        <Card>
          <View style={styles.failRow}>
            <Text style={styles.failText}>{HEALTH_FAILED}</Text>
            <TextButton label="Try again" onPress={onRetryHealth} />
          </View>
        </Card>
      ) : (
        // The rows are the items with their names from the first paint. Only
        // the lines under them wait for the read, which is what dims.
        <View style={health.status === 'loading' ? styles.waiting : undefined}>
          <Card inset>
            {healthItemsOf(config).map(item => (
              <ItemRowForItem
                key={item}
                item={item}
                crewId={crewId}
                config={config}
                days={days}
                today={today}
                reading={health.status === 'loading'}
              />
            ))}
          </Card>
        </View>
      )}

      <Card>
        <LinkRow
          title="Your record"
          value={record}
          onPress={() => router.push(`/record?crewId=${encodeURIComponent(crewId)}`)}
        />
        <LinkRow
          title="How points work"
          onPress={() => router.push(`/how-points-work?crewId=${encodeURIComponent(crewId)}`)}
        />
      </Card>
    </>
  );
}

function ItemRowForItem({
  item,
  crewId,
  config,
  days,
  today,
  reading,
}: {
  item: HealthItem;
  crewId: string;
  config: ScoringConfig | null;
  days: HealthDay[];
  today: string;
  reading: boolean;
}) {
  const week = itemWeek(config, item, days, today);

  // One decision, read twice: a target the squares can be drawn from is a
  // target the line can be read against (N-5).
  const target = config && hasTarget(config, item) ? targetOf(config, item) : null;
  const detail = reading ? '' : itemDetail(item, week, target, today);
  const alert = item === 'eat' && week.latest === null && !reading;

  const open = () =>
    router.push(`/history?crewId=${encodeURIComponent(crewId)}&item=${encodeURIComponent(item)}`);

  return (
    <PreGameItemRow
      item={item}
      name={itemName(item, config ? itemOf(config, item)?.name ?? null : null)}
      detail={detail}
      marks={reading ? [] : week.marks}
      value={reading || target ? null : itemValue(item, week)}
      alert={alert}
      onPress={open}
      // D-1: "Fix" for food opens the item, where the note says how to send
      // calories to Health. It never opens the Health screen (G-2).
      fix={alert ? { label: 'Fix', onPress: open } : undefined}
    />
  );
}

/** Up to four faces, the member's own first. */
function Faces({ board, photoUrls }: { board: GameBoard; photoUrls: Record<string, string> }) {
  const me = board.players.find(player => player.user_id === board.me);
  const ordered = [...(me ? [me] : []), ...others(board)].slice(0, 4);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.faces}>
      {ordered.map(player => (
        <View key={player.user_id} style={styles.face}>
          <Avatar
            firstName={player.first_name}
            photoUrl={player.photo_path ? photoUrls[player.photo_path] : null}
            size={FACE}
          />
        </View>
      ))}
    </View>
  );
}

function others(board: GameBoard): BoardPlayer[] {
  return board.players.filter(player => player.user_id !== board.me);
}

/** A row that opens a screen: what it is, a line about it, and a chevron. */
function LinkRow({
  leading,
  title,
  subtitle,
  value,
  onPress,
}: {
  leading?: ReactNode;
  title: string;
  subtitle?: string | null;
  /** On the right, before the chevron. */
  value?: string | null;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {leading}
      <View style={styles.labels}>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      <SymbolView
        name="chevron.right"
        size={14}
        weight="semibold"
        tintColor={color.label2}
        fallback={<Text style={styles.subtitle}>›</Text>}
      />
    </Pressable>
  );
}

const FACE = 28;

const OVERLAP = 10;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    minHeight: 60,
    paddingHorizontal: space.x4,
    paddingVertical: space.x2,
  },
  pressed: {
    opacity: 0.6,
  },
  faces: {
    flexDirection: 'row',
    paddingLeft: OVERLAP,
  },
  face: {
    marginLeft: -OVERLAP,
  },
  labels: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  subtitle: {
    color: color.label2,
    fontSize: text.subhead,
  },
  value: {
    color: color.label2,
    fontSize: text.body,
  },
  waiting: {
    opacity: 0.5,
  },
  failRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.x3,
    minHeight: MIN_TAP + 4,
    paddingLeft: space.x4,
  },
  failText: {
    flex: 1,
    color: color.label,
    fontSize: text.body,
  },
});
