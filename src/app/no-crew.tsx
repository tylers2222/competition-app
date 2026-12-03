import { Screen } from '@/components/Screen';
import { Title } from '@/components/Header';

/**
 * Frame screen 5, "No crew yet": where a person with no invite lands after
 * sign-in. "Start a crew" opens `/name-crew`; "Enter a code" opens the
 * existing `/enter-code`.
 *
 * A stub: this route exists so the crew/invite slice has a file to build in
 * and the Maestro slice has a route to launch. Title only, no behaviour.
 */
export default function NoCrew() {
  return (
    <Screen>
      <Title title="No crew yet" />
    </Screen>
  );
}
