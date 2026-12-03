/**
 * The privacy check the access tests run on a response: `privateNumberIn`.
 *
 * It is one function and it reaches nothing, so it is tested on its own here
 * (docs/testing.md). The two cases it has to keep apart are generated rather
 * than listed, because the collision that broke CI is a coincidence between a
 * private number and a random id: the only honest way to test it is to make
 * that coincidence happen on purpose, over and over.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { privateNumberIn, type JsonValue } from '../integration/helpers/privacy';

/** Step counts like the ones the access tests hide, the two from CI included. */
const SECRET = fc.oneof(fc.constantFrom(9444, 6543), fc.integer({ min: 1000, max: 9999 }));

const HEX = '0123456789abcdef'.split('');
const DIGITS = '0123456789'.split('');

/** Keys and values these responses really carry, none of them four digits. */
const KEYS = ['days', 'items', 'proof', 'challenge', 'at', 'value', 'user_id'];
const WORDS = ['walk', 'sleep', 'asking', 'closed', 'UTC', 'Etc/GMT-5', 'image/jpeg'];

/** The key a leak is put under, so a finding can be shown to name it. */
const WHERE = 'evidence';

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** "6543" as a screen or a reason would already have written it. */
const grouped = (digits: string, separator: string) =>
  digits.replace(/\B(?=(\d{3})+$)/g, separator);

/**
 * A uuid with `digits` somewhere in its hex: challenge_id, user_id or
 * scored_item_id on a run where those four digits land in it.
 */
function uuidHolding(digits: string): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.array(fc.constantFrom(...HEX), { minLength: 32, maxLength: 32 }),
      fc.integer({ min: 0, max: 32 - digits.length }),
    )
    .map(([characters, at]) => {
      const hex = [...characters];
      hex.splice(at, digits.length, ...digits);
      const text = hex.join('');

      return [
        text.slice(0, 8),
        text.slice(8, 12),
        text.slice(12, 16),
        text.slice(16, 20),
        text.slice(20),
      ].join('-');
    });
}

/**
 * A timestamptz with `digits` in its microseconds, the second source of chance
 * matches. jsonb writes the T and the full offset; the `::text` casts in
 * stack.ts write a space and a short one, so both are generated.
 */
function timestampHolding(digits: string): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.integer({ min: 0, max: 23 }),
      fc.integer({ min: 0, max: 59 }),
      fc.integer({ min: 0, max: 59 }),
      fc.array(fc.constantFrom(...DIGITS), { minLength: 6, maxLength: 6 }),
      fc.integer({ min: 0, max: 6 - digits.length }),
      fc.constantFrom('T', ' '),
      fc.constantFrom('+00:00', '+0000', 'Z', ''),
    )
    .map(([hour, minute, second, fraction, at, between, offset]) => {
      const microseconds = [...fraction];
      microseconds.splice(at, digits.length, ...digits);

      return (
        `2026-12-03${between}${twoDigits(hour)}:${twoDigits(minute)}:${twoDigits(second)}` +
        `.${microseconds.join('')}${offset}`
      );
    });
}

/** A value that is new in every run, and nothing the response means to hide. */
function unrelated(digits: string): fc.Arbitrary<JsonValue> {
  const uuid = uuidHolding(digits);

  return fc.oneof<fc.Arbitrary<JsonValue>[]>(
    uuid,
    fc.uuid(),
    timestampHolding(digits),
    // A photo path: its folder is the account's uuid (storage_owner_id).
    uuid.map(id => `${id}/task-proof.jpg`),
    // The digits either side of an id. Blanking the id must not join them.
    fc
      .tuple(uuid, fc.integer({ min: 1, max: digits.length - 1 }))
      .map(([id, at]) => `${digits.slice(0, at)}${id}${digits.slice(at)}`),
    fc.constantFrom(...WORDS),
    fc.constantFrom(null, true, false),
    // Points, places, streaks and hours are all shorter than the number.
    fc.integer({ min: 0, max: 999 }),
  );
}

/** A response: those values, nested the way the real reads nest theirs. */
function responseOf(leaf: fc.Arbitrary<JsonValue>): fc.Arbitrary<Record<string, JsonValue>> {
  const { node } = fc.letrec<{ node: JsonValue }>(tie => ({
    node: fc.oneof<fc.Arbitrary<JsonValue>[]>(
      { maxDepth: 3 },
      leaf,
      fc.array(tie('node'), { maxLength: 3 }),
      fc.dictionary(fc.constantFrom(...KEYS), tie('node'), { maxKeys: 4 }),
    ),
  }));

  return fc.dictionary(fc.constantFrom(...KEYS), node, { maxKeys: 4 });
}

type Segment = { key: string } | { index: number };

const SEGMENT: fc.Arbitrary<Segment> = fc.oneof<fc.Arbitrary<Segment>[]>(
  fc.constantFrom(...KEYS).map(key => ({ key })),
  fc.integer({ min: 0, max: 2 }).map(index => ({ index })),
);

/** The shapes a real leak of the number takes. */
function leaks(value: number, digits: string): fc.Arbitrary<JsonValue> {
  return fc.oneof<fc.Arbitrary<JsonValue>[]>(
    fc.constant(value),
    fc.constant(digits),
    fc.constant(`${digits} steps`),
    fc.constant(`${grouped(digits, ',')} steps`),
    fc.constant(`${grouped(digits, ' ')} steps`),
    // The number as a key, which is how a map keyed by value would leak it.
    fc.constant({ [digits]: 'walk' }),
    // Beside an id holding the same digits: blanking that one must not blank
    // this one.
    uuidHolding(digits).map(id => `${id} ${digits}`),
  );
}

/** The leak under `WHERE`, wrapped in `segments`, under `root`. */
function placed(root: string, segments: Segment[], leak: JsonValue) {
  let built: JsonValue = { [WHERE]: leak };

  for (const segment of [...segments].reverse()) {
    built =
      'key' in segment
        ? { [segment.key]: built }
        : [...Array.from({ length: segment.index }, () => null), built];
  }

  return { [root]: built };
}

describe('a private number that never leaked', () => {
  it('is not found in a uuid, a photo path or a timestamp that holds its digits', () => {
    fc.assert(
      fc.property(
        SECRET.chain(value =>
          fc.record({
            value: fc.constant(value),
            response: responseOf(unrelated(String(value))),
          }),
        ),
        ({ value, response }) => {
          expect(privateNumberIn(response, value)).toBeNull();
        },
      ),
      { numRuns: 1000 },
    );
  });

  it('is not found in the two collisions that failed CI run 47051025867', () => {
    // challenge_view in the asking stage: no evidence, and the parent row's id.
    const asking = {
      challenge_id: 'f0b0c7e8-1b2d-4a1e-9c3a-0b1d2e3f4a5b',
      scored_item_id: '36119978-a3c9-427f-815b-8447d9444c40',
      stage: 'asking',
      points: 12,
      local_date: '2026-11-30',
      evidence: null,
    };

    expect(privateNumberIn(asking, 9444)).toBeNull();

    // member_game: the days, each item with its id and when it arrived.
    const theirGame = {
      user_id: '6d6543d1-58bb-4da7-8cd1-f442f775c71b',
      total: 34,
      days: [
        {
          local_date: '2026-11-30',
          items: [{ item: 'walk', points: 12, at: '2026-11-30T12:00:00.654321+00:00' }],
        },
      ],
    };

    expect(privateNumberIn(theirGame, 6543)).toBeNull();
  });
});

describe('a private number that did leak', () => {
  it('is found wherever it is, and the finding shows where', () => {
    fc.assert(
      fc.property(
        SECRET.chain(value =>
          fc.record({
            value: fc.constant(value),
            root: fc.constantFrom(...KEYS),
            segments: fc.array(SEGMENT, { maxLength: 3 }),
            leak: leaks(value, String(value)),
            noise: responseOf(unrelated(String(value))),
          }),
        ),
        ({ value, root, segments, leak, noise }) => {
          const response = { ...noise, ...placed(root, segments, leak) };
          const found = privateNumberIn(response, value);

          expect(found).toContain(String(value));
          expect(found).toContain(`"${WHERE}":`);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it('is found beside the id that holds the same digits', () => {
    const leaked = {
      scored_item_id: '36119978-a3c9-427f-815b-8447d9444c40',
      evidence: { at: '2026-11-30T12:00:00.654321+00:00', value: 9444 },
    };

    expect(privateNumberIn(leaked, 9444)).toContain('"value":9444');
  });
});

describe('a response the call never returned', () => {
  it('is not a pass', () => {
    expect(() => privateNumberIn(null, 9444)).toThrow(/no response/);
    expect(() => privateNumberIn(undefined, 9444)).toThrow(/no response/);
  });
});
