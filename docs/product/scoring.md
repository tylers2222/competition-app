# Scoring: how any task becomes points

Scoring is the core of the product. It is what lets a gym session, a walk and a coding session be compared. Read this before you build anything that creates, shows or changes points.

## The model

- **[Decided]** A score has two parts: **constants** and **earned points**.

### Constants

- **[Decided]** Constants are the daily basics that everyone in the group must hit. Tyler's examples:
  - steps: a set number of steps
  - sleep: a set number of hours
  - food: a set amount of food, depending on whether the person is bulking or cutting
- **[Decided]** Hitting a constant earns points. Missing a constant earns nothing. There is no penalty.
- **[Decided]** The targets for constants come from evidence: we synthesize PubMed studies on what is actually good for people.
- **[Decided]** The PubMed synthesis is in the first release. The first release does not launch with made-up or placeholder targets.
- **[Assumption]** The food target depends on the person (body weight and whether they are bulking or cutting), so at least that target is per person. Steps and sleep may be the same for everyone, if the evidence says so.

### Earned points (everything outside the constants)

- **[Decided]** Each task outside the constants is either **quantitative** or **qualitative**.
- **[Decided]** **Quantitative** task: the person sets the number they want, and the score compares it with the number they got (target versus actual).
- **[Decided]** **Qualitative** task: Jev scores it. Jev is a "System One" classification model from TypeSafe AI. It takes inputs and returns either null or a probabilistic output. It does not write text. It picks from fixed options, places an input on a rubric, or gives the probability that a statement is true. ([intro](https://towardsdatascience.com/an-introduction-to-jev/), [benchmark](https://arxiv.org/pdf/2609.37647))
- **[Assumption]** Because Jev picks only from fixed options, qualitative scoring needs a fixed rubric, for example effort tiers, and each tier is worth a set number of points. The rubric is still to be designed.
- **[Decided]** If Jev returns null, that is an application error. It is not a valid score, and it is not "zero points".
- **[Assumption]** The person keeps the task. The app shows that scoring failed and scores the task when a retry succeeds. We count how often Jev returns null, as a quality signal.

## What makes a task worth more

- **[Decided]** Three factors count:
  1. **Consistency**: showing up often and keeping streaks.
  2. **Effort or difficulty**: how hard the task was.
  3. **Beating your own baseline**: improving on your own past, so an unfit friend can still beat a fit one.
- **[Decided]** A person's baseline comes from their past Apple Health history, so it works from their first day. It does not wait for weeks of use in the app.
- **[Assumption]** For tasks that Apple Health does not record (for example, a coding session), the baseline builds from the tasks the person logs in the app.
- _Open: how the three factors turn into points, and how constants and earned points add up to one weekly score. See [open-questions.md](open-questions.md)._
- **[Decided]** Tyler was offered "result or impact" (for example, shipped a feature, finished a book) as a factor and did not pick it. Do not score on result or impact unless Tyler changes this.

## Keeping scores honest

These groups compete at all costs, so some people will try to cheat.

- **[Decided]** Use all four of these layers:
  1. **Connect data sources** where they exist (for example, steps and sleep from the phone's health data).
  2. **Proof with each task**: a photo, a screenshot or a link.
  3. **Friends can challenge** a task.
  4. **Honor system** for the rest: trust the group.
- **[Assumption]** Use the strongest layer available for each task: a data source first, then proof, then the honor system. Friends can challenge any task.
- **[Decided]** Proof is private by default. Other members see it only if the owner approves a request (see the privacy rules in the [PRD](PRD-compete-on-anything.md#63-privacy)).
- **[Decided]** When a friend challenges a task, the challenge shows the task's proof to the group, without the owner's approval. A group majority vote settles it. The task keeps or loses its points.
- **[Assumption]** On a tie, the task keeps its points. The challenger has to convince the group.

## When someone wins

- **[Decided]** Weekly rounds. Scores reset each week. Each week has a winner and a loser.
- **[Decided]** Stakes: bragging rights and a money pot.
- **[Decided]** The app tracks the money pot: who is in, how much, and who owes whom. Friends pay each other outside the app (for example, by bank transfer). The app never holds or moves money.
  - Why: app stores treat staked-money contests as "real money gaming", which needs licences and geo-restriction ([Apple App Review Guidelines, 5.3](https://developer.apple.com/app-store/review/guidelines/uk/); [a 2026 rejection under 5.3.4](https://developer.apple.com/forums/thread/825845)).
