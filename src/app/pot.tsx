import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { Footnote, SectionLabel } from '@/components/Card';
import { Choice } from '@/components/Choice';
import { BackHeader, ErrorText, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { inForLabel, nextGameSubtitle, nextGameTitle, potLabel } from '@/lib/copy';
import { failureKind, potChoiceMessage, saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { color, space } from '@/theme/tokens';

/**
 * J4.3, The next game: games run back to back, so before playing on you
 * choose again whether you are in the pot.
 *
 * N-2: the amount is the game's. It arrives in `pot_choice_view` and is
 * never sent back, so the screen cannot change what a player is in for.
 *
 * N-1: the choice can be made or changed until the window closes, and a
 * player who did not choose is then out of the pot. Once it has closed
 * there is nothing to tap, which is what stops anyone joining the pot after
 * they can see they are winning.
 */
export default function PotChoice() {
  const { gameId } = useLocalSearchParams<{ gameId?: string }>();
  const [picked, setPicked] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!gameId) throw new Error('no game');

    return backend.potChoiceView(gameId);
  }, [gameId]);

  const { data: view, failure, loading } = useLoad(gameId ? load : null);

  // The frame opens on "I'm in", and a player who already chose opens on
  // the choice they made.
  const inPot = picked ?? view?.my_choice ?? true;

  const onPlay = useCallback(async () => {
    if (!gameId) return;
    setBusy(true);
    setError(null);

    try {
      const result = await backend.setPotChoice(gameId, inPot);

      if (result.status !== 'ok') {
        setError(potChoiceMessage(result.status));

        return;
      }

      // "Play saves and opens Home", which is where the launch table sends
      // anyone in a crew.
      router.replace('/');
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [gameId, inPot]);

  return (
    <Screen
      footer={
        view?.window_open ? (
          <View style={styles.footer}>
            {error ? <ErrorText>{error}</ErrorText> : null}
            <PrimaryButton label="Play" busy={busy} onPress={() => void onPlay()} />
          </View>
        ) : null
      }>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !view ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {view ? (
          <>
            <Title
              title={nextGameTitle(view.is_first_game)}
              subtitle={nextGameSubtitle(
                view.crew.name,
                view.game.first_day,
                view.game.last_day,
                view.is_first_game,
              )}
            />

            {view.game.buy_in_cents > 0 ? (
              <>
                <SectionLabel>
                  {potLabel(view.game.buy_in_cents, view.game.currency)}
                </SectionLabel>

                <View style={styles.choices}>
                  <Choice
                    label={inForLabel(view.game.buy_in_cents, view.game.currency)}
                    caption="The winner takes the pot."
                    selected={inPot}
                    onPress={() => view.window_open && setPicked(true)}
                  />
                  <Choice
                    label="Play without the pot"
                    caption="You still play for the title."
                    selected={!inPot}
                    onPress={() => view.window_open && setPicked(false)}
                  />
                </View>

                {view.window_open ? null : (
                  <Footnote>{potChoiceMessage('window_closed')}</Footnote>
                )}
              </>
            ) : (
              <Footnote>{potChoiceMessage('no_pot')}</Footnote>
            )}

            <Footnote>Changes you made to your goal or weight count from this game.</Footnote>
          </>
        ) : null}

        {failure && !view ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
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
  choices: {
    gap: space.x3,
    marginTop: space.x2,
  },
  footer: {
    gap: space.x1,
  },
});
