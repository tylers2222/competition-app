import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { router, useLocalSearchParams } from 'expo-router';

import { PrimaryButton, TextButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { Field } from '@/components/Field';
import { ErrorText } from '@/components/Header';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { chooseProofPhoto, takeProofPhoto, toProofJpeg, type PickOutcome } from '@/lib/photo';
import {
  MAX_PROOF,
  type ItemKey,
  type ScoringItem,
  type TaskKind,
  type TaskProof,
  amountFrom,
  isItemKey,
  itemsInBucket,
  proofLinkFrom,
} from '@/lib/scoring';
import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

/** What a refusal from `log_task` says on the screen (L-5). */
function refusalMessage(status: string): string {
  switch (status) {
    case 'game_not_running':
      return MESSAGES.gameNotRunning;
    case 'not_in_game':
      return MESSAGES.notInGame;
    default:
      return MESSAGES.somethingWentWrong;
  }
}

/** J1.4's limits. The server enforces them too; these keep the button grey. */
const MAX_DESCRIPTION = 500;
const MAX_UNIT = 20;
const MIN_REST_MINUTES = 5;
const MAX_REST_MINUTES = 600;

/**
 * J1.4, Log: the one thing the phone cannot count, logged in under a
 * minute.
 *
 * L-1: the chips come from `scoring_items`, so a person-logged item added in
 * a test project adds a chip with no code change.
 *
 * L-7: nothing here edits, deletes or backdates. A task counts for the
 * caller's local today, which the server decides.
 */
export default function Log() {
  const { gameId, item } = useLocalSearchParams<{ gameId?: string; item?: string }>();

  const load = useCallback(async () => {
    if (!gameId) throw new Error('no game');

    return backend.scoringConfig(gameId);
  }, [gameId]);

  const { data: config, failure, loading } = useLoad(gameId ? load : null);

  const loggable = useMemo(
    () =>
      config
        ? [...itemsInBucket(config, 'non_negotiable'), ...itemsInBucket(config, 'nice_to_have')].filter(
            entry => entry.loggable,
          )
        : [],
    [config],
  );

  // L-2: each entry point opens Log with the item it names chosen.
  const asked: ItemKey | null = item && isItemKey(item) ? item : null;
  const [chosen, setChosen] = useState<ItemKey | null>(null);
  const picked = chosen ?? (asked && loggable.some(entry => entry.key === asked) ? asked : null);
  const pickedItem = loggable.find(entry => entry.key === picked) ?? null;

  const [kind, setKind] = useState<Exclude<TaskKind, 'minutes'>>('described');
  const [description, setDescription] = useState('');
  const [target, setTarget] = useState('');
  const [actual, setActual] = useState('');
  const [unit, setUnit] = useState('');
  const [minutes, setMinutes] = useState('');
  const [proof, setProof] = useState<TaskProof[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // L-3: one name for this press of "Log it". A "Log it" that saved and
  // then timed out on the way back is retried with the same name, and the
  // server answers with the task it already wrote instead of a second one.
  const [requestId] = useState(() => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

  // The contract's `p_kind`: `described` or `number` for a nice-to-have,
  // `minutes` for a loggable non-negotiable, which is rest today.
  const form: TaskKind = pickedItem?.bucket === 'non_negotiable' ? 'minutes' : kind;

  const typed =
    description.trim().length > 0 ||
    target.trim().length > 0 ||
    actual.trim().length > 0 ||
    unit.trim().length > 0 ||
    minutes.trim().length > 0 ||
    proof.length > 0;

  const ready = picked !== null && isValid(form, { description, target, actual, unit, minutes });

  // L-6: Cancel with something typed asks; with nothing typed it closes.
  const onCancel = useCallback(() => {
    if (!typed) {
      router.back();

      return;
    }

    Alert.alert('Discard this task?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
  }, [typed]);

  const onAddProof = useCallback(() => {
    // An upload already running is the fourth piece a second "Add" would
    // otherwise reach: the row is hidden at three, but two in flight are
    // only counted when they land.
    if (busy || proof.length >= MAX_PROOF) return;

    /** Never past the limit, whatever landed while this one was out. */
    const keep = (piece: TaskProof) =>
      setProof(current => (current.length >= MAX_PROOF ? current : [...current, piece]));

    const add = async (pick: () => Promise<PickOutcome>) => {
      setError(null);

      try {
        const outcome = await pick();

        if (outcome.kind === 'camera-denied') {
          setError(MESSAGES.cameraOff);

          return;
        }

        if (outcome.kind !== 'picked') return;

        setBusy(true);

        const path = await backend.saveTaskProof(await toProofJpeg(outcome.uri));

        keep({ kind: 'photo', path });
      } catch (caught) {
        setError(saveFailureMessage(failureKind(caught)));
      } finally {
        setBusy(false);
      }
    };

    Alert.alert('Add proof', undefined, [
      { text: 'Take a photo', onPress: () => void add(takeProofPhoto) },
      { text: 'Choose a photo', onPress: () => void add(chooseProofPhoto) },
      {
        text: 'Paste a link',
        onPress: () =>
          Alert.prompt('Paste a link', undefined, typed => {
            if (!typed?.trim()) return;

            // L-4: the frame's own example has no "https://", and the
            // server takes only a URL, so a bare host is read as one and
            // anything else says so here rather than failing on save.
            const link = proofLinkFrom(typed);

            if (!link) {
              setError(MESSAGES.notALink);

              return;
            }

            setError(null);
            keep(link);
          }),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [busy, proof.length]);

  /**
   * L-5 and X-6: "Log it" saves, spins while it waits, and opens Task scored
   * with whatever the server says, including nothing (SC-15).
   *
   * X-17: a call that does not get through saves nothing and says so; this
   * screen keeps everything that was typed.
   */
  const onLog = useCallback(async () => {
    if (!picked || !gameId) return;
    setBusy(true);
    setError(null);

    try {
      const result = await backend.logTask({
        gameId,
        requestId,
        item: picked,
        kind: form,
        description: form === 'described' ? description.trim() : null,
        target: form === 'number' ? amountFrom(target) : null,
        actual: form === 'number' ? amountFrom(actual) : null,
        unit: form === 'number' ? unit.trim() : null,
        minutes: form === 'minutes' ? amountFrom(minutes) : null,
        proof,
      });

      if (result.status !== 'ok' || !result.task_id) {
        // L-5: the two refusals the server keeps apart are worth keeping
        // apart on the screen too. The button is already off on Home
        // before the start and after the end; this is the same answer for
        // the other ways in, and for a game that ended while Log was open.
        setError(refusalMessage(result.status));

        return;
      }

      // Replace, so "Done" on Task scored returns where Log was opened.
      router.replace(
        `/task?gameId=${encodeURIComponent(gameId)}&taskId=${encodeURIComponent(result.task_id)}`,
      );
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [actual, description, form, gameId, minutes, picked, proof, requestId, target, unit]);

  return (
    <Screen
      avoidKeyboard
      footer={
        <View style={styles.footer}>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <PrimaryButton
            label="Log it"
            disabled={!ready}
            busy={busy}
            onPress={() => void onLog()}
          />
        </View>
      }>
      <View style={styles.nav}>
        <TextButton label="Cancel" onPress={onCancel} disabled={busy} />
        <Text style={styles.navTitle} accessibilityRole="header">
          Log a task
        </Text>
        <View style={styles.navSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading ? <ActivityIndicator color={color.label2} style={styles.waiting} /> : null}

        {config ? (
          <>
            <SectionLabel>What was it?</SectionLabel>
            <View style={styles.chips}>
              {loggable.map(entry => (
                <Chip
                  key={entry.key}
                  label={entry.name}
                  selected={picked === entry.key}
                  onPress={() => setChosen(entry.key)}
                />
              ))}
            </View>

            {pickedItem ? (
              <Fields
                item={pickedItem}
                form={form}
                kind={kind}
                setKind={setKind}
                description={description}
                setDescription={setDescription}
                target={target}
                setTarget={setTarget}
                actual={actual}
                setActual={setActual}
                unit={unit}
                setUnit={setUnit}
                minutes={minutes}
                setMinutes={setMinutes}
              />
            ) : null}

            <SectionLabel>Proof</SectionLabel>
            <Card>
              {[
                ...proof.map((piece, index) => (
                  <View key={index} style={styles.proofRow}>
                    <SymbolView
                      name={piece.kind === 'link' ? 'link' : 'photo'}
                      size={18}
                      tintColor={color.label2}
                      fallback={<View />}
                    />
                    <Text style={styles.proofText} numberOfLines={1}>
                      {piece.kind === 'link' ? piece.url : 'Photo'}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Remove this proof"
                      hitSlop={8}
                      style={styles.removeTap}
                      onPress={() => setProof(current => current.filter((_, at) => at !== index))}>
                      <Text style={styles.remove}>Remove</Text>
                    </Pressable>
                  </View>
                )),
                proof.length < MAX_PROOF ? (
                  <Pressable
                    key="add"
                    accessibilityRole="button"
                    accessibilityLabel="Add a photo, screenshot or link"
                    onPress={onAddProof}
                    style={({ pressed }) => [styles.proofRow, pressed && styles.pressed]}>
                    <Text style={styles.add}>Add a photo, screenshot or link</Text>
                  </Pressable>
                ) : null,
              ].filter(Boolean)}
            </Card>

            <Footnote>
              Your crew sees the points. Your proof stays private unless they challenge it.
            </Footnote>
          </>
        ) : null}

        {failure && !config ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

type FieldProps = {
  item: ScoringItem;
  form: TaskKind;
  kind: Exclude<TaskKind, 'minutes'>;
  setKind: (kind: Exclude<TaskKind, 'minutes'>) => void;
  description: string;
  setDescription: (value: string) => void;
  target: string;
  setTarget: (value: string) => void;
  actual: string;
  setActual: (value: string) => void;
  unit: string;
  setUnit: (value: string) => void;
  minutes: string;
  setMinutes: (value: string) => void;
};

function Fields(props: FieldProps) {
  // Rest has no switch: it is a non-negotiable day fed by logs (5.2), and
  // L-8 adds a second log of the day to the same day's minutes.
  if (props.form === 'minutes') {
    return (
      <>
        <SectionLabel>How long, in minutes?</SectionLabel>
        <Field
          value={props.minutes}
          onChangeText={props.setMinutes}
          keyboardType="number-pad"
          placeholder={`${MIN_REST_MINUTES} to ${MAX_REST_MINUTES}`}
          maxLength={3}
        />
      </>
    );
  }

  return (
    <>
      <SectionLabel>How should it score?</SectionLabel>
      <View style={styles.segmented}>
        <Segment
          label="Describe it"
          selected={props.kind === 'described'}
          onPress={() => props.setKind('described')}
        />
        <Segment
          label="Hit a number"
          selected={props.kind === 'number'}
          onPress={() => props.setKind('number')}
        />
      </View>

      {props.kind === 'described' ? (
        <>
          <SectionLabel>What did you do?</SectionLabel>
          <Field
            value={props.description}
            onChangeText={props.setDescription}
            multiline
            maxLength={MAX_DESCRIPTION}
            style={styles.multiline}
            placeholder={`What you did on ${props.item.name.toLowerCase()}`}
          />
        </>
      ) : (
        <>
          <SectionLabel>Your target</SectionLabel>
          <Field
            value={props.target}
            onChangeText={props.setTarget}
            keyboardType="decimal-pad"
            accessibilityLabel="Your target"
          />
          <SectionLabel>What you did</SectionLabel>
          <Field
            value={props.actual}
            onChangeText={props.setActual}
            keyboardType="decimal-pad"
            accessibilityLabel="What you did"
          />
          <SectionLabel>Unit</SectionLabel>
          <Field
            value={props.unit}
            onChangeText={props.setUnit}
            maxLength={MAX_UNIT}
            placeholder="hours, pages"
            accessibilityLabel="Unit"
          />
        </>
      )}
    </>
  );
}

/** L-3: the limits that keep "Log it" grey until the fields are valid. */
function isValid(
  form: TaskKind,
  fields: { description: string; target: string; actual: string; unit: string; minutes: string },
): boolean {
  if (form === 'described') {
    const words = fields.description.trim();

    return words.length > 0 && words.length <= MAX_DESCRIPTION;
  }

  if (form === 'number') {
    const target = amountFrom(fields.target);
    const actual = amountFrom(fields.actual);
    const unit = fields.unit.trim();

    return (
      Number.isFinite(target) &&
      target > 0 &&
      Number.isFinite(actual) &&
      actual > 0 &&
      unit.length > 0 &&
      unit.length <= MAX_UNIT
    );
  }

  const minutes = amountFrom(fields.minutes);

  return (
    Number.isInteger(minutes) && minutes >= MIN_REST_MINUTES && minutes <= MAX_REST_MINUTES
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : styles.chipOff,
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Segment({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.segment,
        selected && styles.segmentOn,
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.segmentText, selected && styles.segmentTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TAP,
    marginTop: space.x2,
  },
  navTitle: {
    flex: 1,
    color: color.label,
    fontSize: text.body,
    fontWeight: '700',
    textAlign: 'center',
  },
  navSpacer: {
    width: 72,
  },
  body: {
    paddingBottom: space.x8,
  },
  waiting: {
    marginTop: space.x8,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.x2,
  },
  chip: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingHorizontal: space.x4,
    borderRadius: radius.capsule,
  },
  chipOn: {
    backgroundColor: color.tint,
  },
  chipOff: {
    backgroundColor: color.cell,
  },
  chipText: {
    color: color.label,
    fontSize: text.subhead,
    fontWeight: '600',
  },
  chipTextOn: {
    color: color.onTint,
  },
  segmented: {
    flexDirection: 'row',
    gap: space.x1,
    backgroundColor: color.cell,
    borderRadius: radius.md,
    padding: 3,
  },
  segment: {
    flex: 1,
    minHeight: MIN_TAP,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },
  segmentOn: {
    backgroundColor: color.raised,
  },
  segmentText: {
    color: color.label2,
    fontSize: text.subhead,
    fontWeight: '600',
  },
  segmentTextOn: {
    color: color.label,
  },
  multiline: {
    minHeight: 112,
    paddingTop: space.x3,
    fontSize: text.body,
    textAlignVertical: 'top',
  },
  proofRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    minHeight: MIN_TAP + 4,
    paddingHorizontal: space.x4,
  },
  proofText: {
    flex: 1,
    color: color.label,
    fontSize: text.subhead,
  },
  remove: {
    color: color.label2,
    fontSize: text.subhead,
  },
  removeTap: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingLeft: space.x3,
  },
  add: {
    flex: 1,
    color: color.tint,
    fontSize: text.body,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.7,
  },
  footer: {
    gap: space.x1,
  },
});
