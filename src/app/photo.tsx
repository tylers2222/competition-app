import { useCallback, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { PrimaryButton, TextButton } from '@/components/Buttons';
import { ErrorText, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { chooseSelfie, takeSelfie, toSquareJpeg, type PickOutcome } from '@/lib/photo';
import { color, radius, space } from '@/theme/tokens';

const CIRCLE = 160;
const RING_WIDTH = 5;

/**
 * Screen P, not drawn in the frame. Built from the approved screens' parts:
 * the large circle with the yellow ring from screen 8, a title and a line in
 * the type of screens 3 to 6, the yellow button at the bottom, and text
 * buttons.
 *
 * SP-11: no back button and no swipe back, because the profile and the
 * membership are already saved by the time this shows.
 */
export default function Photo() {
  const { account, refresh } = useFirstRun();
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePick = useCallback(async (pick: () => Promise<PickOutcome>) => {
    setError(null);

    try {
      const outcome = await pick();

      if (outcome.kind === 'camera-denied') {
        // SP-3: nothing else changes, and "Choose a photo" still works.
        setError(MESSAGES.cameraOff);

        return;
      }

      if (outcome.kind === 'picked') setPreview(outcome.uri);
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    }
  }, []);

  /** SP-6 and SP-7: both finish the step, and only one of them saves a photo. */
  const finish = useCallback(
    async (localUri: string | null) => {
      setBusy(true);
      setError(null);

      try {
        const path = localUri ? await backend.savePhoto(await toSquareJpeg(localUri)) : null;
        await backend.finishPhotoStep(path);
        await refresh();
        // SP-9 is the launch table's doing: with photo_step_done_at set,
        // screen P is never chosen again for this account.
        router.replace('/');
      } catch (caught) {
        // SP-8: the screen stays with the photo and "Use photo" retries.
        setError(saveFailureMessage(failureKind(caught)));
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {error ? <ErrorText>{error}</ErrorText> : null}
          {preview ? (
            <>
              <PrimaryButton
                label="Use photo"
                onPress={() => void finish(preview)}
                busy={busy}
              />
              {/* SP-5: back to the first state, with no photo kept. */}
              <TextButton label="Try another" onPress={() => setPreview(null)} disabled={busy} />
            </>
          ) : (
            <>
              <PrimaryButton
                label="Take a selfie"
                onPress={() => void handlePick(takeSelfie)}
                busy={busy}
              />
              <TextButton
                label="Choose a photo"
                onPress={() => void handlePick(chooseSelfie)}
                disabled={busy}
              />
            </>
          )}
        </View>
      }>
      <View style={styles.topBar}>
        {/* SP-7: saves no photo and goes on, so the face is the initials. */}
        <TextButton label="Not now" onPress={() => void finish(null)} disabled={busy} />
      </View>

      <View style={styles.middle}>
        <View style={styles.ring}>
          {preview ? (
            <Image source={{ uri: preview }} style={styles.preview} resizeMode="cover" />
          ) : (
            <Avatar
              firstName={account?.firstName ?? null}
              lastInitial={account?.lastName ?? null}
              size={CIRCLE - RING_WIDTH * 2}
            />
          )}
        </View>

        <Title
          title="Add a selfie"
          subtitle="Your crew sees it next to your name. Skip it and they see your initials."
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: space.x2,
  },
  middle: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.x8,
    paddingBottom: space.x14,
  },
  ring: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: radius.capsule,
    borderWidth: RING_WIDTH,
    borderColor: color.tint,
    overflow: 'hidden',
  },
  preview: {
    width: '100%',
    height: '100%',
  },
  footer: {
    gap: space.x1,
  },
});
