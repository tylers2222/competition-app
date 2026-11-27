# Jobs and core loop

What users come to the app to get done, and the loop they repeat each week. The scoring rules are in [scoring.md](scoring.md).

## The group

- **[Decided]** A group is one small crew of 3 to 8 friends.
- **[Decided]** The first release has group games only. Solo games come later.
- **[Decided]** The group competes only on self-improvement: getting better in life. Head-to-head game or match results (for example, FIFA, golf, pool) are not part of the product.
- **[Decided]** Today Tyler's group uses nothing to compete on this. The app does not replace a tool; it makes this kind of competition possible at all.

## The core loop

- **[Decided]** The app is mostly automatic. Data sources do most of the work. The person adds the odd task and checks the board.

1. **During the day:** the phone's data fills in the constants (steps, sleep, food) and gives points for each one that is hit. _[Decided: mostly automatic, constants earn points]_
2. **When something else happens:** the person adds a task outside the constants, quantitative or qualitative, with proof. It is scored. _[Decided]_
3. **Any time:** the person checks the group board to see who is winning this week. _[Decided]_
4. **When a claim looks wrong:** a friend challenges it, and the group votes. _[Decided: majority vote]_
5. **End of the week:** the app names the winner and the loser, shows who owes whom in the money pot, and resets the scores. _[Decided: weekly rounds, bragging rights, pot tracked, paid outside the app]_

- **[Assumption]** The board is the reason people open the app. Steps 1 and 2 must take almost no effort, so that the board stays fresh without work.

## Job stories

The job stories below are built from Tyler's decisions. Each acceptance criterion is marked **[Decided]** when it repeats a decision, and **[Assumption]** when it is our proposal.

### 1. Know where I stand this week

When I am going about my week, I want to see the group's scores right now, so I can tell if I am winning and what I need to do to pass someone.

1. **[Decided]** The board shows each member's points for the current week only. Points reset when a new week starts.
2. **[Assumption]** The board shows each member's rank and the gap to the person above them.
3. **[Assumption]** The board updates soon after a data source syncs or a task is scored, without a manual refresh.
4. **[Decided]** I can see every member's points. Their raw health numbers and their proof stay hidden unless they approve my request (job 7).
5. **[Assumption]** I can open any member's week and see their points per constant and per task.
6. **[Assumption]** The board shows how much time is left in the week.

### 2. Get credit for my basics without logging

When I have walked, slept and eaten during the day, I want my constants to fill in from my phone's data, so I can earn those points without effort.

1. **[Decided]** The constants are steps, sleep and food. Their targets come from the PubMed synthesis.
2. **[Decided]** Hitting a constant earns points. Missing one earns nothing.
3. **[Decided]** Where a data source exists, the app reads it instead of asking me.
4. **[Assumption]** I connect my phone's health data once, during setup.
5. **[Assumption]** I can see my progress towards each constant today (for example, 6,200 of the target steps).
6. **[Assumption]** If a data source is not connected or has no data, the app tells me. It does not silently give zero.

### 3. Get fair credit for anything else I did

When I have done something outside the constants, like a coding session or a gym session, I want to log it with proof and get a fair score, so I can be compared with friends who did different things.

1. **[Decided]** A task is quantitative (I set a target number and enter the actual number) or qualitative (Jev scores it).
2. **[Decided]** I attach proof: a photo, a screenshot or a link.
3. **[Decided]** The score counts effort or difficulty, consistency, and beating my own baseline. It does not count result or impact.
4. **[Decided]** If Jev returns null, the app treats it as an error. It does not give zero points.
5. **[Assumption]** I see the points and the reason (the rubric level Jev picked) right after I log the task.
6. **[Assumption]** Logging a task takes under a minute.

### 4. Call out a claim I do not believe

When a friend claims points I do not believe, I want to challenge the claim and have the group decide, so I can keep the competition honest.

1. **[Decided]** Any member can challenge any task.
2. **[Decided]** The challenge shows the task's proof to the group. The owner's approval is not needed.
3. **[Decided]** A group majority vote settles the challenge. The task keeps or loses its points.
4. **[Assumption]** On a tie, the task keeps its points.
5. **[Assumption]** The group is told when a challenge opens and when it closes.
6. **[Assumption]** A challenge has a time limit, and it closes before the week ends so the weekly result is final.
7. **[Assumption]** The challenged person cannot vote on their own task.

### 5. Settle the week

When the week ends, I want to see who won, who lost and who owes whom, so I can claim my bragging rights or pay up.

1. **[Decided]** Each week has one winner and one loser.
2. **[Decided]** Stakes are bragging rights and a money pot.
3. **[Decided]** The app tracks the pot and who owes whom. Friends pay each other outside the app. The app never holds or moves money.
4. **[Assumption]** The winner gets a visible title or badge in the group until the next week ends.
5. **[Assumption]** Each person can mark a debt as paid, and the person paid confirms it.
6. **[Assumption]** Past weeks stay visible as a history of winners and losers.

### 6. Start a crew

When I want my friends to compete with me, I want to create a group, set the pot and invite them, so we can start competing this week.

1. **[Decided]** A group has 3 to 8 members.
2. **[Assumption]** I invite friends with a link they can open from the group chat.
3. **[Assumption]** The group agrees how much each person puts in the pot each week (it can be zero).
4. **[Decided]** A new member's baseline comes from their past Apple Health history, so they can score fairly from their first day.
5. **[Assumption]** A person who joins mid-week starts scoring right away.

### 7. Check a rival's numbers

When I doubt a rival's numbers, I want to see their data for a period, so I can check that their points are real.

1. **[Decided]** In a group game, I can request another member's data, for example "John's sleep for the week".
2. **[Decided]** The owner must approve. John can accept or decline.
3. **[Decided]** When John accepts, an access token is minted, and I can see that data.
4. **[Assumption]** The token covers one person, one data type and one period, and ends after that period.
5. **[Assumption]** John sees who looked at his data and when.
6. _Open: what happens, if anything, when John declines. See [open-questions.md](open-questions.md)._
