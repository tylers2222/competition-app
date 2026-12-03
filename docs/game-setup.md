# Game setup: the screens

The contract four slices build against, written 3 Dec 2026 before any of them
started. The rules are in `~/scratch/game-setup/SPEC.md` and the database side
is in [`data-model.md`](data-model.md), "Game setup (2026-12-03)".

The design is option C, "Home is the setup", frame
[`CvhqNn5zr_`](https://doop.design/c/iOCklQOPuL?frame=CvhqNn5zr_). With no
game, Home itself holds the four rows and one tap sets the game and opens the
crew screen with the invite on top. **There is no setup form route.** The
game's facts, "Invite friends" and "Cancel this game" live on the crew screen.

## Who owns which file

Two slices change screens. The rule is one file, one owner: where both need to
draw on the same screen, the second one gets a component file of its own and
the owner of the screen mounts it.

| File | New? | Params | Owner | What it holds |
|---|---|---|---|---|
| `src/app/home.tsx` | no | `?crewId=` | game screens | Mounts `<SetupRows>` and the "Set the game" button in the yellow button slot, with no game. Pre-game changes this file too, on its own branch; keep the change to the two mounts so the later merge is small. |
| `src/components/SetupRows.tsx` | yes | — | game screens | The four rows: Starts, Ends, Buy-in, Go again, with the calendar that opens inside a date row. |
| `src/app/crew.tsx` | no | `?crewId=` | **crew/invite screens** | Mounts `<CrewInvite>` and `<GameFacts>`. Pre-game also redraws this screen; same rule. |
| `src/components/CrewInvite.tsx` | yes | — | crew/invite screens | "Invite friends": the code, Copy, share, and the owner's Replace. |
| `src/components/GameFacts.tsx` | yes | — | **game screens** | "The game": the dates, "Then it goes again", The pot row, and "Cancel this game". It is the game slice's, inside the crew slice's screen, so neither edits the other's file. |
| `src/app/no-crew.tsx` | yes | none | crew/invite screens | Frame 5. "Start a crew" → `/name-crew`; "Enter a code" → `/enter-code`. |
| `src/app/name-crew.tsx` | yes | none | crew/invite screens | Frame 6. One field, then Continue. C-2: the questions follow for a person with no saved answers. |
| `src/app/enter-code.tsx` | no | none | crew/invite screens | Unchanged behaviour. It stops being the crewless landing screen; `/no-crew` is. |
| `src/lib/model.ts` | no | — | crew/invite screens | The launch table sends a crewless person to `/no-crew`, not `/enter-code`. The guard blocks any route it does not know: add `no-crew` and `name-crew` to `Route`, `KNOWN_ROUTES` and `BEFORE_CREW`, or the two screens never show. |
| `src/app/q/goal.tsx`, `src/lib/first-run-state.tsx` | no | — | crew/invite screens | The last question calls `createCrew` instead of `joinCrew` when the person came from `/name-crew` (C-2). |
| `src/lib/game-setup.ts` | yes | — | game screens | Types for both slices, plus `setupView`, `setUpGame`, `cancelGame`, `setGameRepeats`. |
| `src/lib/crew-setup.ts` | yes | — | crew/invite screens | `createCrew`, `replaceCrewInvite`. |
| `src/lib/test-ids.ts` | yes | — | **nobody edits it** | The ids below. Both screen slices and the Maestro slice import it. A change to it is a change to the contract. |

`no-crew.tsx` and `name-crew.tsx` exist as stubs on this branch, rendering
only their title.

## testIDs

Every control a Maestro flow presses, from `src/lib/test-ids.ts`. Flows tap
`{ id: "..." }` rather than the visible text, because the buy-in row's wording
depends on a decision still open and two controls on the crew screen show the
same word.

| Control | testID | Screen |
|---|---|---|
| Starts row (opens the calendar) | `setup-starts-row` | Home, no game |
| Ends row | `setup-ends-row` | Home, no game |
| A day in the open calendar | `setup-calendar-day-<n>` (`setupCalendarDayId`) | Home, no game |
| Buy-in − | `setup-buy-in-less` | Home, no game |
| Buy-in + | `setup-buy-in-more` | Home, no game |
| Go again switch | `setup-repeat-toggle` | Home, no game |
| Set the game | `setup-set-the-game` | Home, no game |
| The invite code (tap to share) | `crew-invite-code` | Crew, game set |
| Copy | `crew-invite-copy` | Crew, game set |
| Replace the link (owner only, C-4) | `crew-invite-replace` | Crew |
| Go again, after the game is set (any member, G-6) | `crew-repeat-toggle` | Crew, game set |
| Cancel this game | `crew-cancel-game` | Crew, game set |
| Confirm the cancel | `crew-cancel-confirm` | Crew, game set |
| Start a crew | `no-crew-start-a-crew` | No crew yet |
| Enter a code | `no-crew-enter-a-code` | No crew yet |
| The crew name field | `crew-name-field` | Name your crew |
| Continue | `crew-name-continue` | Name your crew |

`crew-invite-replace` (C-4) and `crew-repeat-toggle` (G-6) are not on the
frame, but the spec needs them. The crew slice places the first, and the game
slice places the second in `<GameFacts>`.

After a cancel, the app goes back to `/home?crewId=`, which shows the setup rows.

## Open, and not decided here

- **The buy-in the rows open on.** The frame shows $10; the spec opens setup
  on tomorrow and 7 days and says nothing about the amount. It is with Tyler.
  There is no default in the database, in `src/` or in these docs, and the
  screen always sends an amount.
- Whether the Starts and Ends rows keep the frame's inline calendar or use a
  system picker is the game slice's call; the testIDs hold either way.
