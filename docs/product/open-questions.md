# Open questions and assumptions

## Open questions for Tyler

Only Tyler can answer these. Until he does, follow the assumption listed under each one, and say in your work that you did.

### Scoring (do these first: scoring is the moat)

1. **How do constants and earned points add up to one weekly score, and what does each part weigh?** For example, what is a hit sleep target worth compared with a hard qualitative task?
   - Assumption until answered: none. Do not build the final formula before Tyler decides. Recommended next step: score one real week of the group's tasks by hand with Tyler ([risks.md](risks.md), T1).
2. **What rubric does Jev score qualitative tasks against?** How many levels, what each level means, and how many points each level is worth.
   - Assumption: effort tiers (for example, light, medium, hard), each worth a set number of points.
3. **How do consistency and beating your baseline turn into points?** For example, a streak bonus, or points for each percent above your baseline.
   - **Consistency: answered 2026-11-30.** A streak multiplies the item's own points; it is not a flat bonus (Tyler, Home round 3). The steps are data and still samples (2 days ×1.25, 4 days ×1.5, 7 days ×2). The rules are in [data-model.md](../data-model.md), step 4, "The multiplier".
   - **Baseline: still open.** Assumption: a flat bonus on a day that beats your usual, added after the multiplier. Its size is a sample.
4. **How does target versus actual score a quantitative task?** For example, a percentage of the target, capped at 100%, or with a bonus above the target. Can a friend challenge a target that is too easy?
   - Assumption: the person sets their own target, and the target can be challenged like any task.
5. **What does the PubMed synthesis need from each person** (for example, weight, age, sex, goal), and which constants are per person?
   - Assumption: food is per person (bulking or cutting); steps and sleep are the same for everyone unless the evidence says otherwise.
6. **Should targets have safe floors and ceilings,** so nobody wins by under-eating or under-sleeping? ([risks.md](risks.md), elephant 3)

### The weekly round

7. **When does the week start and end, and how late can data still count?**
8. **What happens on a tie for winner or loser?**
9. **How much goes in the pot, who sets it, and who pays whom?** For example, does only the loser pay the winner, or does everyone pay in?
   - Assumption: the group agrees one amount per person per week, which can be zero, and the winner takes the pot.

### Privacy and fairness

10. **What happens when someone declines a data request?** ([risks.md](risks.md), elephant 2)
    - Assumption: nothing happens to their points. The group can still challenge any task, and a challenge shows the proof.
11. **Are we OK sending task descriptions to TypeSafe AI (Jev)? Should health data ever be sent to it?** ([risks.md](risks.md), elephant 4)
    - Assumption: only the task description goes to Jev, never raw health data.

### Later

12. **What is a solo game?** Tyler said there will be solo and group games, and the first release has group games only.
13. **Can a person be in more than one group?** Not needed while only Tyler's group uses the app.

## Assumptions to test

These are the main assumptions in the docs, and how we will test each one.

| # | Assumption | Where | How we test it |
|---|---|---|---|
| A1 | Jev can score qualitative tasks against a fixed rubric well enough that the group calls the scores fair. | [scoring.md](scoring.md) | Run Jev on real tasks from Tyler's group; compare with Tyler's own ratings; count nulls ([risks.md](risks.md), T3). |
| A2 | Each member uses a food app that writes Dietary Energy to Apple Health. | [PRD](PRD-compete-on-anything.md#64-technology-constraints) | Ask each member before the first week ([risks.md](risks.md), T4). |
| A3 | Everyone in Tyler's group uses an iPhone. | [PRD](PRD-compete-on-anything.md#4-market-segment) | Ask Tyler. |
| A4 | Every data source and the scoring model can be swapped, not only food. | [PRD](PRD-compete-on-anything.md#64-technology-constraints) | Engineering Lead confirms the design allows it. |
| A5 | The weekly board is the main reason people open the app. | [jobs-and-core-loop.md](jobs-and-core-loop.md) | Watch how the group uses the first release. |
| A6 | Use the strongest honesty layer for each task: data source first, then proof, then the honor system. | [scoring.md](scoring.md) | Review with Tyler after the first weeks. |
| A7 | On a tied challenge vote, the task keeps its points. The challenged person cannot vote. | [scoring.md](scoring.md), [jobs-and-core-loop.md](jobs-and-core-loop.md) | Review with Tyler after the first challenges. |
| A8 | An access token covers one person, one data type and one period. | [PRD](PRD-compete-on-anything.md#63-privacy) | Review with Tyler when designing data requests. |
| A9 | When Jev returns null, the person keeps the task and it is scored when a retry works. | [scoring.md](scoring.md) | Engineering Lead and Design Lead design the error state; Tyler reviews. |
| A10 | Fitness app competitions are the closest alternative, and they cannot compare different kinds of task. | [PRD](PRD-compete-on-anything.md#5-value-proposition) | Ask Tyler's group what they would use if the app did not exist. |
| A11 | No analytics or metrics tooling is needed in the first release. | [PRD](PRD-compete-on-anything.md#3-objective) | Tyler confirms in review. |
