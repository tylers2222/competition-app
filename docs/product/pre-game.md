# Before the game starts

What a member sees and can do while no game is running. The screens follow the design frame `pre-game — B+C combined`. Where the frame and this file disagree, this file wins.

Status: spec for the first build, 3 Dec 2026. Facts about the code were read from the source, not run.

## 1. Summary

A member whose game has not started opens Home to a crew name, a greyed-out "Log a task" and nothing else to visit. This feature gives them their own numbers over time, places to go, and a button that always works.

It worked when a member with no running game can see their own last 7 and 30 days, and every row and button they tap opens something.

## 2. Who it is for

| | Has played before | Brand new |
|---|---|---|
| **Why** | Wants to come into the next game better than the last | Wants a fair first day |
| **Before** | Sees a black screen until the start | The same, and does not know if their data arrives |
| **How** | Own days against the target, and a record of past games | A short list of what would cost them points, each with its fix |
| **After** | Knows which item to work on | Starts with data that counts |
| **Instead** | Apple Health, which knows no targets or rivals | The group chat |

It serves job 2 (get credit without logging) and job 1 (know where I stand) in [jobs-and-core-loop.md](jobs-and-core-loop.md).

## 3. What is decided

**[Decided]** by Tyler:

- The old screen is "very poor": "the logger task is unclickable", "there are no other pages that you can visit". He wants "your all-time stuff", "charts and graphs", and people to "see what they're doing" so they get better. (3 Dec)
- The design combines options B and C, and is built with no further design approval. (3 Dec)
- Raw health numbers are visible only to their owner. Everyone in the crew sees everyone's points. ([PRD](PRD-compete-on-anything.md#63-privacy))
- A challenge shows the challenged day's number, or the task's words and proof, to the crew until it closes. ([data-model.md](../data-model.md), step 5)
- Close to a target earns part of the points. A miss takes points off. No data in time takes points off and ends the run of days. ([data-model.md](../data-model.md), step 4, 28 and 30 Nov.) This replaced "missing a constant earns nothing" in [scoring.md](scoring.md).
- The first release does not coach. The screens show numbers and give no advice.

**[Assumption]** by the Product Lead or the Design Lead, and Tyler can change it:

- The countdown and the crew come first on Home, and the member's own days fill the rest. No study compares the two orders.
- 7 days on Home, 7 and 30 days on an item. No year view.
- Your record covers this crew's finished games that the member played.
- Get ready holds only things that would cost points or need a choice before the start.
- "Graphs based on day and age" means by day and over time. There is no data on other people of the same age.

## 4. What each screen is for

| Screen | What it is for |
|---|---|
| **Home, no game running** | See when it starts, who is in, and how your last 7 days went |
| **One item** | See that item over 7 or 30 days, against your target when you have one |
| **The crew** | See who you are up against and what they have won |
| **Get ready** | Fix what would cost you points on the first day |
| **Your record** | See your points across past games |
| **How points work** | Learn the rules before they count |

## 5. Rules

### Home
- **H-1** While no game is running, the bottom button is always enabled. It opens Get ready: "Get ready: N things left", or "All set. See the list".
- **H-2** Once game setup exists, "Set up a game" takes the button when the crew has no upcoming or running game, for **every** member, and Get ready becomes a row. There is one Home, not two.
- **H-3** Home keeps the rows of what waits (a debt, the pot choice) and the screens that open themselves. They work as they do today.
- **H-4** When the last game has ended and no next one is set, Home shows the result as today. Only the button changes (H-1, H-2).

### Own numbers
- **N-1** Past days are read from Apple Health on the phone. Nothing from a day outside a running game is sent to the server.
- **N-2** A day with no data is a dash or a short grey tick, never a zero. Refused and empty look the same to the app, so no screen says that access was refused. The note on the item screen adds what it will cost: "Once the game starts, a day like this takes points off." It never says that a dash is not a miss.
- **N-3** Targets come from the game's settings for this member, per item. No target is written into the app. They can change until the game starts.
- **N-4** "On target" uses the same test as the score: the item's rounding, the safe limits, and for food the band. Over the band is not on target.
- **N-5** An item with no target shows plain numbers: no squares, no target line, no "On target".
- **N-6** Food has no "Best" figure. The most or the fewest calories is not the best day.

### The crew
- **C-1** The crew screen shows names, photos and games won. It shows no health number, target, weight or goal.
- **C-2** Wins are counted only from games the viewer played, and the label says so. A member who joined late must not read "No wins yet" about someone who won before that. With no past games, wins are hidden.

### Get ready

| Row | Done when | If not |
|---|---|---|
| Sleep and steps | Both have data in the last 7 days. If one is missing, the row names it | Opens that item, whose note says how to share it from Apple Health |
| Food | Any calories in the last 7 days | Opens Eat, whose note says to connect a food app to Apple Health |
| The pot | The member chose in or out. Hidden with no buy-in or no game | Opens the pot |
| Goal and weight | Both are saved | Opens the missing one |

- **G-1** There is no Notifications row. The app sends none.
- **G-2** "Fix" does not open the onboarding Health screen. It cannot ask Apple twice.
- **G-3** The note says that a day with no food data takes points off once the game starts.

### Your record
- **R-1** Total points equal the sum of the member's frozen final points.
- **R-2** A day can be below zero, because a miss takes points off. It is drawn below the line. An item at zero or less is listed with its points and takes no part of the share bar.

### How points work

| Line | Says |
|---|---|
| On your target | Full points |
| Close to it | Part of the points |
| A miss | Points off |
| No data in time | Points off |
| Days in a row on target | Multiply that item's points |
| A day off | Back to ×1 |
| A task you log | Points, with proof |
| A challenge | The crew votes |

Note under it: "Your crew sees your points. Your numbers stay yours, unless you show them or a day is challenged." No point values or multiplier sizes: they are still samples.

## 6. Acceptance checks

**Every state**
1. With no game running, every row and button on Home opens a screen, and every screen it opens has a way back.
2. No screen here shows another member's health number, target, weight or goal, and no server read behind these screens returns one.
3. After a member with no running game opens Home and an item's 30 days, `daily_metrics` has no new row for them.

**Before the start**

4. The title counts whole days in the game's time zone: "4 days to go", "Tomorrow", "Starts today". The subtitle has the weekday and date.
5. With targets, each item row has 7 marks, oldest first: a square, or a dash for a day with no data. Each square agrees with N-4, including a food day over the band, which is not on target.
6. The target on an item screen equals the one the server holds for that member and game.
7. An item opens on 7 days, and 30 days shows 30. Averages and "On target" count only days with data.
8. A member who owes money from the last game still sees the debt row. A member who has not chosen the pot still gets the choice.
9. When the game starts and Home refreshes, it becomes the race, with "Log a task" enabled.

**No game**

10. Home says "No game yet", shows the crew and the member's own plain numbers, and has no countdown, squares or target line.
11. The subtitle names nobody as the one who sets the dates.
12. The Get ready list has no pot row.
13. Last game ended and none next: Home shows the result, and the button works.

**No Health data**

14. With Health refused or empty, Home loads, every item says there is nothing yet, and no zero appears.
15. The item screen says how to share data, and draws no bar for an empty day.
16. Get ready lists sleep and steps, and food, as not done. With steps but no sleep, the row is not done and names sleep.
17. If the Health read fails, Home says so and offers "Try again". The countdown and the crew still show.
18. While Health is being read, the countdown and the crew show at once, and the button opens Get ready.

**No targets**

19. A member with no targets sees plain numbers on every row. A member who has no target for one item only sees plain numbers on that item, and squares on the rest.

**Past games**

20. With past games: the total equals the sum of the member's final points in Past games, and the number of games is the same on both screens.
21. A cancelled game, and a game the member did not play, are not in the record.
22. With no past games: Your record says so and gives the first game's date when there is one. The crew screen shows no wins column and no Past games row.

**By hand, on an iPhone with real Health data**

23. Read 30 days for each item. Note how long it takes and how far back days appear. Neither has been tested on a device.

## 7. Out of scope

- Creating or starting a game, a crew or an invite (the game-setup feature).
- Anything during a running game, and the result screen.
- Storing past Health days on the server, so a new phone shows only what its own Apple Health has.
- Comparing members by health numbers, or with other people of the same age.
- A bonus for beating your usual, and a run of days that starts before the game.
- Notifications, coaching, tabs, a year view.

## 8. Known gap

Once a next game is set, Home asks only about that game. A result the member has not opened yet then does not open by itself. This is how the code reads today. The result is still in Past games.
