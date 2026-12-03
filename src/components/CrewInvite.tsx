import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import * as Clipboard from 'expo-clipboard';

import { TextButton } from './Buttons';
import { Footnote, SectionLabel } from './Card';
import { replaceCrewInvite } from '@/lib/crew-setup';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import type { SetupInvite } from '@/lib/game-setup';
import { displayCode } from '@/lib/invite-code';
import { SETUP_IDS } from '@/lib/test-ids';
import { CARD_RADIUS, MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * The page in web/invite is not deployed yet, so the link answers 404 on a
 * phone without the app. The code goes in the text too, and works either way.
 */
const JOIN_URL = 'https://compete-on-anything.vercel.app/join/';

/** Long enough to read, short enough that the label is "Copy" again soon. */
const COPIED_MS = 2000;

function linkFor(code: string): string {
  return `${JOIN_URL}${code}`;
}

function shareTextFor(code: string): string {
  return `Join my crew on Compete on Anything.\n${linkFor(code)}\nOr enter the code ${displayCode(code)} in the app.`;
}

type Props = {
  /** C-3: the crew's one working link. Null when there is none to show. */
  invite: SetupInvite | null;
  /** C-4: only the owner may replace it. */
  iAmOwner: boolean;
  crewId: string;
  /** Reloads the screen once the code has changed. */
  onChanged: () => void;
};

/**
 * Frame screen 3's "Invite friends" card: the code, Copy, and the owner's
 * Replace.
 *
 * C-4 splits the two actions: any member shares the link, only the owner
 * replaces it. The screen draws what this caller may do rather than
 * refusing afterwards, and the database refuses anyway.
 */
export function CrewInvite({ invite, iAmOwner, crewId, onChanged }: Props) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!copied) return;

    const timer = setTimeout(() => setCopied(false), COPIED_MS);

    return () => clearTimeout(timer);
  }, [copied]);

  const onShare = useCallback(async () => {
    if (!invite) return;
    setMessage(null);

    try {
      // A dismissed sheet resolves with `dismissedAction` rather than
      // throwing, so closing it says nothing.
      await Share.share({ message: shareTextFor(invite.code) });
    } catch (caught) {
      setMessage(saveFailureMessage(failureKind(caught)));
    }
  }, [invite]);

  const onCopy = useCallback(async () => {
    if (!invite) return;
    setMessage(null);

    try {
      await Clipboard.setStringAsync(shareTextFor(invite.code));
      setCopied(true);
    } catch (caught) {
      setMessage(saveFailureMessage(failureKind(caught)));
    }
  }, [invite]);

  const replace = useCallback(async () => {
    setBusy(true);
    setMessage(null);

    try {
      const result = await replaceCrewInvite(crewId);

      if (result.status === 'ok') {
        onChanged();

        return;
      }

      setMessage(
        result.status === 'not_allowed' ? MESSAGES.notCrewOwner : MESSAGES.somethingWentWrong,
      );
    } catch (caught) {
      setMessage(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [crewId, onChanged]);

  const onReplace = useCallback(() => {
    // C-4: the old link stops working, and nothing undoes that, so the
    // confirm says so in those words.
    Alert.alert(
      'Replace the link?',
      'The old link and code stop working. Anyone still holding them will need the new one.',
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Replace', style: 'destructive', onPress: () => void replace() },
      ],
    );
  }, [replace]);

  return (
    <View>
      <SectionLabel>Invite friends</SectionLabel>

      <View style={styles.card}>
        {invite ? (
          <>
            <View style={styles.row}>
              <Pressable
                testID={SETUP_IDS.inviteCode}
                accessibilityRole="button"
                accessibilityLabel={`Share the invite code ${displayCode(invite.code)}`}
                onPress={() => void onShare()}
                style={({ pressed }) => [styles.codeTap, pressed && styles.pressed]}>
                <SymbolView
                  name="link"
                  size={16}
                  weight="semibold"
                  tintColor={color.label2}
                  fallback={<Text style={styles.glyph}>#</Text>}
                />
                <Text style={styles.code} numberOfLines={1}>
                  Code {displayCode(invite.code)}
                </Text>
              </Pressable>

              <Pressable
                testID={SETUP_IDS.inviteCopy}
                accessibilityRole="button"
                accessibilityLabel={copied ? 'Copied' : 'Copy the invite'}
                onPress={() => void onCopy()}
                hitSlop={8}
                style={({ pressed }) => [styles.copyTap, pressed && styles.pressed]}>
                <Text style={styles.copy}>{copied ? 'Copied' : 'Copy'}</Text>
              </Pressable>
            </View>

            <Text style={styles.detail}>
              Tap to share a link that opens the app. The code works too.
            </Text>
          </>
        ) : (
          // Never a crash: a crew with no readable link still draws a card
          // that says so.
          <Text style={styles.detail}>No invite link yet.</Text>
        )}
      </View>

      {iAmOwner ? (
        <TextButton
          label="Replace the link"
          testID={SETUP_IDS.inviteReplace}
          onPress={onReplace}
          busy={busy}
          tone="muted"
        />
      ) : null}

      {message ? <Footnote>{message}</Footnote> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.cell,
    borderRadius: CARD_RADIUS,
    padding: space.x4,
    gap: space.x2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
  },
  codeTap: {
    flex: 1,
    minHeight: MIN_TAP,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x2,
  },
  copyTap: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  glyph: {
    color: color.label2,
    fontSize: text.subhead,
  },
  code: {
    flex: 1,
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  copy: {
    color: color.tint,
    fontSize: text.body,
    fontWeight: '600',
  },
  detail: {
    color: color.label2,
    fontSize: text.footnote,
    lineHeight: 18,
  },
});
