# What each screen shows while it loads

This page describes the app on 3 December 2026: master `09db0fc` plus the fixes marked **Fixed** below. It comes from reading the code of every screen. Nothing here was run on a phone, except where it names a test or a Maestro flow.

## The short answer

Most screens wait for the database. They show a spinner, then the real data. They do not show a guess first.

- **Opening the app.** The app shows a spinner until it knows your account, crews, and invitations. Then it picks your first screen. With no connection it says "No connection" with a Try again button.
- **The 17 game screens** (Home, Your day, You, and the rest). Each one shows a spinner, then its data. If the first try fails, it shows an error message, not an empty page. A request that never reached the server says "No connection. Try again.".
- **Coming back to a screen.** The app shows the old data and does not ask the database again. Some screens update when you leave the app and come back, or when you pull down.

One screen still shows a wrong answer. The "You're in" screen shows a crew with nobody else in it until the faces load.

The invite code screen is fixed. It says "Enter a code" when an invitation is waiting, and "No invitations yet" only when the last good answer had none (bug 1).

A second wrong answer appears after you save: You still shows your old weight and goal.

## Every screen that shows database data

Paths are in `src/app/` unless they start with `src/`. "Spinner" means the screen shows no data until the answer arrives. "Error message" means "No connection. Try again." or "Something went wrong. Try again.". A request that never reached the server gets the first, and a server that answered with a refusal gets the second (`src/lib/errors.ts:80-105`).

After a first good answer, every screen marked † keeps the old data when a later request fails, and says nothing (bug 4).

| Screen | Data | Before the answer arrives | When the request fails | Proof |
|---|---|---|---|---|
| Launch (`index`) | Account, crews, invitations. It shows none of them, and uses them to pick the next screen. | Spinner | "No connection. Try again." with a button, whatever the failure was | `index.tsx:41-49` |
| Invite link (`join/[code]`) | The invitation | Spinner | If the code cannot be opened: an error message in an alert, then the launch screen. If the code worked and the load after it failed: an error message with Try again, until it loads. | `join/[code].tsx:19-30`, `102`, `120-125`, `133` |
| Enter code (`enter-code`) | Whether you have invitations, from the launch load | The launch guard covers the screen until the first load answers | The title keeps the last good answer. A failed code search shows an error message, and Find crew tries again. | `enter-code.tsx:100`, `62-64`, `_layout.tsx:71-75` |
| Invitations (`invitations`) | Your invitations and the crew's faces | Old data: the list from the last load. The faces are missing until they load. | Old list, with no message. The faces stay missing. A failed Join or Decline shows an error message in an alert. | `invitations.tsx:35`, `61-64`, `118`, `144`, `185` |
| You're in (`crew`) | Crew name, game dates, members | Old data for the name and dates. **Wrong answer** for members: nobody else is in the crew. | **Wrong answer:** the crew stays empty, with no message | `crew.tsx:25`, `50-53`, `108` |
| Add a selfie (`photo`) | Your initials | Old data from the last load | Old data | `photo.tsx:28`, `117` |
| Home (`home`) † | Race, what waits for you, latest points | Spinner. "Log a task" is grey. | Error message. Pull down to retry. | `home.tsx:96`, `111-113`, `179` |
| Your day (`your-day`) † | Today's items, points, and tasks | Title "Today" and a spinner | Error message. Pull down to retry. A failed Apple Health send during the load is still silent (bug 5). "Fix" says "No connection. Try again." when its send never got through, and "Couldn't read Apple Health just now." when it failed another way. | `your-day.tsx:64`, `97-98`, `138`, `144` |
| Item detail (`item`) † | One item's values and points | Spinner | Error message. Pull down to retry. | `item.tsx:101-103`, `187` |
| Multipliers (`multipliers`) † | Your streaks | Title and a spinner | Error message. Pull down to retry. | `multipliers.tsx:57-61`, `108` |
| Log a task (`log`) | The items you can log | Spinner | Error message, no way to retry | `log.tsx:269`, `347` |
| Task scored (`task`) | The task's points and reason | Spinner | Error message, no way to retry | `task.tsx:60-62`, `118` |
| A member's game (`member`) † | Their points, declines, and what they showed you | Spinner | Error message. Pull down to retry. | `member.tsx:109-111`, `183` |
| Ask to challenge (`challenge-ask`) | The score and the next steps | Spinner | Error message, no way to retry | `challenge-ask.tsx:104-106`, `166` |
| Challenge (`challenge`) † | The score, the votes, and the proof | Spinner | Error message. It retries only when you leave the app and come back. If only the score's status fails, the screen uses "final" (bug 8). | `challenge.tsx:140-142`, `150`, `161-165`, `171-177` |
| Ask to see data (`ask-data`) | Items and periods you can ask for | Spinner. The title and the grey button say "Ask Someone". | Error message, no way to retry. "Ask Someone" stays. | `ask-data.tsx:90-100`, `106-108`, `142` |
| Show or decline (`show-data`) | Who asks, and the values they would see | Spinner | Error message, no way to retry | `show-data.tsx:109-111`, `143` |
| Shown (`shown`) | The days somebody showed you | Spinner | Error message, no way to retry | `shown.tsx:72-74`, `123` |
| Game result (`result`) | Winner, places, debts | Spinner | Error message, no way to retry | `result.tsx:90-92`, `184` |
| Settle the pot (`debt`) † | What is owed, and what is paid | Spinner | Error message, no way to retry | `debt.tsx:103-105`, `157` |
| The next game (`pot`) | Pot amount and your choice | Spinner | Error message, no way to retry | `pot.tsx:84-86`, `133` |
| You (`you`) † | Goal, weight, pot, past games | Spinner. **Old data** after you save a new goal or weight (bug 2). | Error message. Pull down to retry. | `you.tsx:57`, `108-110`, `205` |
| Your goal (`you-goal`) | Your goal, passed on by You | Whatever You showed. It makes no request to load. | Nothing to fail | `you-goal.tsx:22-26` |
| Your weight (`you-weight`) | Your weight, passed on by You | Whatever You showed. If it gets no weight, it shows the default weight. | Nothing to fail | `you-weight.tsx:39-46` |
| Past games (`past-games`) | Your ended games | Title and a spinner. "This crew has not finished a game yet" waits for the answer. | Error message, no way to retry | `past-games.tsx:41-43`, `66-70` |

A link that opens a screen directly shows a blank page until the first load finishes, with no spinner (`_layout.tsx:71-75`). The launch screen, sign-in, and the invite link are the exceptions.

## Screens that show no database data

- `sign-in`
- `name`
- `health`
- `q/birth-year`, `q/sex`, `q/weight`, and `q/goal`: they show the answers kept on the phone
- `+not-found`

`_layout` and `q/_layout` are not screens.

## Bugs, worst first

1. **"No invitations yet" was fixed text.** The title is **Fixed**. The code screen now reads the invitations it was handed: "Enter a code" when one is waiting, "No invitations yet" when none is (`enter-code.tsx:100`). Pushed from the list it also shows Back, which it did not before (`enter-code.tsx:29`, `82-97`). `.maestro/enter-a-code.yaml` taps that path and asserts both.
   Still open: the screen never asks again. If an invitation arrives later, nothing moves you off the screen, because the route guard allows it (`src/lib/model.ts:268`, `302-303`), and nothing loads the launch state again when the app comes to the front (`src/lib/first-run-state.tsx:100-128` has no `AppState` listener, unlike `src/lib/load.ts:75-83`).
   Also **Fixed**: an invite link that opened, followed by a load that failed, left you on "No invitations yet" until a restart. Now you see the error with Try again (`join/[code].tsx:19-30`).
   How the wrong text was reached: a repeated tap on the same spot after sign-in. "Enter a code" sits where the sign-in button was, so the second tap pushed the code screen over the invitation. That reproduced it 2 of 2 tries. A normal first sign-in showed the invitation 5 of 5, and 5 of 5 with a slow database. It matches what Tyler saw. Nobody recorded their taps, so it is not proven to be the same event.
   Recommendation: check for invitations again when the app comes to the front.
2. **You shows your old weight and goal after you save new ones.** The save goes back to You, and You does not load again (`you-weight.tsx:74`, `you-goal.tsx:46`, `src/lib/load.ts:47-73`). Tap Weight again and it opens on the old number, so Save writes the old weight back. Home has the same cause: after you log a task, it shows the old points until you pull down.
   Recommendation: load again each time a screen comes back into view.
3. **"You're in" shows an empty crew** while the members load, and for good if that request fails (`crew.tsx:50-53`, `108`).
   Recommendation: show a spinner in the members' place, then an error with Try again.
4. **A failed refresh says nothing.** The screens marked † show the error only when they have no data at all (for example `home.tsx:179`). After "Mark as paid", a failed refresh leaves the same button on screen, as if the tap did nothing (`debt.tsx:69`, `80`).
   Recommendation: keep the old data and add one line that says it could not update.
5. **A failed Apple Health send looks like a day with no data.** Your day ignores the failure and shows what the server has (`your-day.tsx:64`, `src/lib/health-sync.ts:58-62`). The code does this on purpose, so the screen still opens. "Fix" is the one place that reports it, and it now tells a send that never got through from a Health read that failed (`your-day.tsx:97-98`, `health-sync.ts:28`, `58-62`).
   Recommendation: keep that, and add a line that says Apple Health did not update.
6. **Sign-in can say "Couldn't sign in" when it worked.** If sign-in succeeds and the load after it fails, the same message shows (`sign-in.tsx:49-57`).
   Recommendation: once signed in, show "No connection. Try again." and retry only the load.
7. **"Try again" with no way to try again.** Ten screens show that message and have no button or pull to refresh. They are the rows marked "no way to retry".
   Recommendation: put a Try again button beside the message.
8. **A challenge can show the wrong status.** If only the score's status fails to load, the screen treats the score as final. It can say "From Health" for a score that is still counting (`challenge.tsx:150`, `171-177`).
   Recommendation: leave the status out when it is unknown.

Possible, not reproduced: two loads of the account can overlap, and nothing stops the older answer from replacing the newer one (`src/lib/first-run-state.tsx:51-90`).

**Fixed.** Offline errors said "Something went wrong" in place of "No connection". Every failed select and RPC did. supabase-js reports those as a plain object rather than an `Error`, and the old code read `Error.message` only, so the words it matched on were "[object Object]". A statement timeout from a database that answered said "No connection", the other way round. Both now say the right thing (`src/lib/errors.ts:80-105`). `tests/integration/no-connection.test.ts` drives every kind of call the app makes against a refused port, a name that cannot resolve, a server that accepts and never answers, and a server that refuses a permission or gives up on a slow statement.

## Recommendation for the whole app

Use one loading rule on every screen:

1. Show a spinner until the first answer.
2. Show an empty message only after an answer that is empty.
3. Show an error with Try again when a request fails, and keep old data on screen if there is any.
4. Load again when the screen comes back into view.

Do it in two steps. The costs are estimates.

- **First, rule 4.** Change `src/lib/load.ts` once, and all 17 game screens get it. This fixes bug 2. It is about one small task. The price is more requests: each return to a screen asks the database again, and each return to Home also sends Apple Health data.
- **Then, rules 1 to 3.** Add one shared message with a Try again button and use it on the 17 screens. Move "You're in" to the same loader. This fixes bugs 3, 4, and 7. It is about one medium task, with a small edit on each screen.
