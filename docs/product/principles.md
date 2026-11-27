# Principles: how to decide what to build and what to stop

Use these rules to make a product decision without asking Tyler. Each rule comes from a Tyler decision in the other docs. When two rules conflict, the one higher in the list wins.

## The rules

1. **Build for one crew of friends who want to win.** **[Decided]** The app is for Tyler's group, for fun, with 3 to 8 people per group. Do not build for growth, strangers, scale or money-making.
2. **Scoring is the moat.** **[Decided]** The score is what makes the product different. Work that makes the score fairer, clearer or harder to cheat comes before anything else. Tyler's biggest worry is that scores feel unfair.
3. **Fairness beats low effort.** **[Decided]** If a step makes cheating harder, keep it, even if logging gets slower. These people compete at all costs.
4. **Automatic first.** **[Decided]** Data sources should do most of the work. **[Assumption]** Automatic data is both fair and effortless, so prefer it. Ask a person to do something by hand only when no data source can do it.
5. **Score effort, not results.** **[Decided]** Points come from consistency, effort or difficulty, and beating your own baseline. Never score on result or impact.
6. **Self-improvement only.** **[Decided]** No match or game results.
7. **Targets come from evidence.** **[Decided]** Constant targets come from the PubMed synthesis. Never ship guessed or placeholder targets.
8. **Raw data is private; points are public.** **[Decided]** Each person's raw health data and proof are hidden from others unless the owner approves a request. A challenge shows the proof to the group. Everyone sees everyone's points.
9. **An error is never zero.** **[Decided]** If Jev returns null, that is an application error, not zero points. **[Assumption]** The same applies to missing data: show that it is missing; do not silently score zero.
10. **Sources can be swapped.** **[Decided]** A person's food source can be swapped without changing the scoring rules. **[Assumption]** The same holds for every data source and for the scoring model.
11. **Measure and rank; do not coach.** **[Decided]** No advice on how to improve in the first release.
12. **Never hold money.** **[Decided]** Track the pot and who owes whom. Friends pay each other outside the app.
13. **Competitive but clean.** **[Decided]** Clear winners and losers, no insults. The app does not roast anyone. Banter stays in the group chat.
14. **Ship when it is right.** **[Decided]** There is no deadline. Do not cut scoring quality to ship sooner.

## How to rank work

Method: ICE, from the pm-execution prioritization-frameworks skill. **[Assumption]** This is the Product Lead's recommendation; Tyler has not chosen a method.

1. Start from a problem, not a feature. Name the job it serves in [jobs-and-core-loop.md](jobs-and-core-loop.md). If it serves no job, stop.
2. Every feature reaches the whole group, so Reach does not tell features apart. Use ICE, not RICE.
3. Score each item from 1 to 10 on:
   - **Impact:** how much it makes the score fairer, or the weekly competition stronger.
   - **Confidence:** how sure we are that it works and that the group needs it.
   - **Ease:** how easy it is to build and keep working.
4. Priority = Impact × Confidence × Ease. Build the highest first. On a tie, the item that serves a higher rule in the list above wins.

## When to stop a feature

Stop or cut a feature if any of these is true:

- It serves no job in [jobs-and-core-loop.md](jobs-and-core-loop.md).
- It is on the out-of-scope list in the [PRD](PRD-compete-on-anything.md#7-release).
- Its main value is growth, invites to strangers, public reach or making money.
- It makes the score less fair, harder to explain or easier to cheat.
- It asks a person to do by hand what a data source could do.
- It coaches or gives advice.
- It shows someone's raw data or proof without the owner's approval (except during a challenge).
- It moves or holds money.

## When the docs do not answer

1. Check [open-questions.md](open-questions.md). If your question is there with an assumption, follow the assumption and say so in your work.
2. If it is not there, add it, and ask the Product Lead through the Linear issue. Only Tyler can turn an assumption into a decision.
