import { useCallback } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Card, Footnote } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import { dayRange, pastGameLine } from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { color, space } from '@/theme/tokens';

/**
 * J4.4 > Past games (Y-3): the crew's ended games this player played,
 * newest first, each opening its result.
 *
 * The result opens with `past=1`, which is J4.1 without the button on to
 * the new game: an old game has no new game behind it.
 */
export default function PastGames() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();

  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    return backend.pastGames(crewId);
  }, [crewId]);

  const { data, failure, loading } = useLoad(crewId ? load : null);

  return (
    <Screen>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Title title="Past games" />

        {loading && !data ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {data && data.games.length > 0 ? (
          <Card>
            {data.games.map(game => (
              <ValueRow
                key={game.game_id}
                label={dayRange(game.first_day, game.last_day)}
                value={pastGameLine(
                  game.my_place,
                  game.my_outcome,
                  game.my_points,
                  game.players,
                )}
                chevron
                onPress={() =>
                  router.push(`/result?gameId=${encodeURIComponent(game.game_id)}&past=1`)
                }
              />
            ))}
          </Card>
        ) : null}

        {data && data.games.length === 0 ? (
          <Footnote>This crew has not finished a game yet.</Footnote>
        ) : null}

        {failure && !data ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: space.x8,
  },
  waiting: {
    marginTop: space.x8,
  },
});
