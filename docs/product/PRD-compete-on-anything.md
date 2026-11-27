# PRD: Compete on Anything

Status: draft for Tyler's review (COM-6). Interview with Tyler: 2026-11-27.

## 1. Summary

- **[Decided]** Working name: Compete on Anything.
- **[Decided]** Compete on Anything turns any self-improvement task into one score, so a small group of friends can compete each week on getting better in life.
- **[Decided]** It is for friend groups who compete at all costs. The first release is an iPhone app for Tyler's own friend group.

## 2. Background

### The problem

- **[Decided]** Friends get better in different ways. Tyler's example: "this guy worked on a personal software project, this guy went to the gym and this guy walked. They're all good but some are better than others."
- **[Decided]** Nothing turns any task into a score today. So the friends cannot tell who did better, and they cannot compete.
- **[Decided]** The evidence comes from Tyler's own friend group. They have this problem now, and today they use nothing to compete on it.

### Why now

- **[Decided]** Tyler's group has the problem now.
- **[Assumption]** Classification models such as Jev return a fixed, typed answer with a probability, not free text. That makes it possible to score a qualitative task (like "worked on my app for 2 hours") the same way every time. Before this, scoring "any task" needed a human judge.

### What this is not

- **[Decided]** It is not a scorekeeper for games or matches (for example, who won at FIFA or pool). Only self-improvement counts.
- **[Decided]** In the first release, it is not a coach. It measures and ranks. It does not tell people how to improve.

## 3. Objective

- **[Decided]** The app is for Tyler's group, for fun. Growing to other groups or making money is not a goal. If others like it, that is a bonus.
- **[Decided]** The goal is that **people actually improve**: more steps, better sleep and more tasks done over the weeks.
- **[Decided]** No success metric or key result is set for the first release. Tyler: "leave this and just have scoring as the moat and competition in groups." Tyler judges the first release by using it with his group.
- **[Decided]** Tyler was offered three other signals and did not pick them: "the group keeps using it", "results are not disputed" and "others ask for it". Do not optimize for them.
- **[Assumption]** Do not build analytics or metrics tooling for the first release beyond what scoring needs.

## 4. Market segment

- **[Decided]** Friend groups who compete at all costs, on getting better in life. Any task counts.
- **[Decided]** A group is one small crew of 3 to 8 friends.
- **[Decided]** Not for: people who are not ready to just win at anything. If a group does not care who wins, it is not our user.
- **[Decided]** There are two kinds of game: a **group game** and a **solo game**. The first release has group games only.
- **[Decided]** The first release is for Tyler's own friend group only.
- **[Assumption]** Everyone in Tyler's group uses an iPhone. (iPhone only is decided; if a member uses Android, they cannot play.)

## 5. Value proposition

| Part | Answer |
|---|---|
| **Who** | **[Decided]** A crew of 3 to 8 friends who compete at all costs, each getting better in a different way. |
| **Why** | **[Decided]** They want to know who is getting better the most, but their efforts are different kinds of task with no common score. |
| **What before** | **[Decided]** They do not compete on this at all. They use nothing. |
| **How** | **[Decided]** One score for any task. Daily constants (steps, sleep, food) fill in from the phone's health data against evidence-based targets. Other tasks are scored as target versus actual, or by Jev. Proof, challenges and votes keep it honest. Rounds are weekly. Details: [scoring.md](scoring.md). |
| **What after** | **[Decided]** Every week has a clear winner and loser. **[Assumption]** Because the score is fair and the rivals are friends, people push themselves to improve. |
| **Alternatives** | **[Assumption]** Fitness app competitions count only one kind of activity, such as steps, workouts or weight: Apple Fitness, Strava, and money-pot apps like [StepBet](https://apps.apple.com/us/app/stepbet-walk-get-active-win/id1056175729) and [WayBetter](https://apps.apple.com/ie/app/id1504967366?l=en-gb). They cannot compare a coding session with a gym session. A spreadsheet or the group chat has no fair, shared way to score. |

**Statement.** For friend groups who compete at all costs, Compete on Anything turns any self-improvement task into one fair score, so every week someone wins. Fitness apps only count one kind of activity.

- **[Decided]** **Scoring is the moat.** The scoring system and competing in groups are what make the product different. Spend the most care there.

## 6. Solution

### 6.1 Key flow

See [jobs-and-core-loop.md](jobs-and-core-loop.md). In short: data sources fill in the constants automatically, people add the odd task with proof, everyone watches the weekly board, friends challenge claims they doubt, and the week ends with a winner, a loser and a tracked pot.

### 6.2 Key features for the first release

The rules behind each feature are in [scoring.md](scoring.md).

1. **Group game.** Create a group of 3 to 8 friends and invite them. **[Decided]** _(Invite by link: [Assumption])_
2. **Data sources.** Read steps and sleep from Apple Health. Food comes from a source that can be swapped per person. **[Decided]**
3. **Constants.** Steps, sleep and food, with targets from the PubMed synthesis. Hitting one earns points; missing one earns nothing. **[Decided]**
4. **Tasks.** Log a quantitative task (target versus actual) or a qualitative task (scored by Jev), with proof. **[Decided]**
5. **Score.** Counts consistency, effort or difficulty, and beating your own baseline. The baseline comes from past Apple Health history. **[Decided]**
6. **Weekly board and result.** Live points for the week, then a winner and a loser, then a reset. **[Decided]**
7. **Challenges.** Any member can challenge a task. The challenge shows the proof to the group, and a majority vote settles it. **[Decided]**
8. **Privacy and data requests.** Raw data and proof are private. A member can request someone's data, and the owner approves or declines. **[Decided]**
9. **Stakes.** Bragging rights, plus a money pot that the app tracks but never holds. **[Decided]**

### 6.3 Privacy

- **[Decided]** Each person's raw health data (for example, sleep, food, steps) is visible only to that person.
- **[Decided]** Everyone in the group can see everyone else's points.
- **[Decided]** In a group game, a member can request access to another member's data, and an access token is minted for it. Tyler's example: "Tyler can request John's sleep for the week."
- **[Decided]** The owner must approve each request. John gets the request and can accept or decline.
- **[Decided]** Proof attached to a task (photo, screenshot, link) follows the same rule: hidden, and visible on request with the owner's approval.
- **[Decided]** Exception: when a task is challenged, its proof is shown to the group for the vote. No approval is needed.
- **[Assumption]** An access token covers one person, one data type and one period (for example, John's sleep, this week). It ends after that period.

### 6.4 Technology constraints

These are product constraints that Tyler set. The technical design belongs to the Engineering Lead.

- **[Decided]** iPhone only in the first release. The app reads Apple Health.
- **[Decided]** Qualitative tasks are scored with Jev, a classification model from TypeSafe AI (see [scoring.md](scoring.md)).
- **[Decided]** Targets for constants come from a synthesis of PubMed studies, and the synthesis is in the first release.
- **[Decided]** Food data sources plug in and can be swapped per person. Tyler: "hexagonal architecture so it can be swapped in and out per user." Scoring must not depend on which food app a person uses.
- **[Assumption]** The first food source is the "Dietary Energy" that food apps write to Apple Health. Most food apps do this, for example Cronometer and MyNetDiary ([roundup](https://www.amyfoodjournal.com/blog/best-calorie-tracker-apple-health)). No major food app has its own MCP server; the MCP servers that exist are third-party trackers ([nutrition-mcp](https://github.com/akutishevsky/nutrition-mcp), [Edamam](https://www.digitaljournal.com/pr/news/pr-zen/edamam-releases-hosted-mcp-server-1850171110.html)).
- **[Assumption]** The same plug-in rule applies to every data source (steps, sleep) and to the scoring model, so a source or Jev can be replaced without changing the rules.

### 6.5 Assumptions and open questions

See [open-questions.md](open-questions.md). Risks are in [risks.md](risks.md).

## 7. Release

### First release

- **[Decided]** Users: Tyler's own friend group only. It is a private test, not a public launch.
- **[Decided]** Platform: iPhone only.
- **[Decided]** Group games only.
- **[Decided]** No deadline. Ship when it is right.

### Later (not in the first release)

- **[Decided]** Solo game. _What a solo game is has not been defined yet._

### Out of the first release

- **[Decided]** In-app chat. Banter stays in the group's existing chat.
- **[Decided]** Strangers and public leaderboards. You compete only with your own group.
- **[Decided]** Real money in the app. The pot is tracked, and friends pay each other outside the app.
- **[Decided]** Coaching or advice.
- **[Decided]** Android and web.

### Not part of the product

- **[Decided]** Head-to-head game or match results. Only self-improvement counts.
