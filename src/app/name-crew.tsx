import { Screen } from '@/components/Screen';
import { Title } from '@/components/Header';

/**
 * Frame screen 6, "Name your crew": one field, then Continue. C-1 and C-2 —
 * the name and the four profile answers are saved together by
 * `createCrew`, and someone whose answers are already saved skips the
 * questions.
 *
 * A stub, as `no-crew.tsx` is. Title only, no behaviour.
 */
export default function NameCrew() {
  return (
    <Screen>
      <Title title="Name your crew" />
    </Screen>
  );
}
