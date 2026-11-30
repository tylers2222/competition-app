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
- **[Decided]** (2026-11-30) The food target depends on the person: sex, body weight and goal. Steps, sleep, rest and drinks are the same for everyone except that drinks differ by sex. Source: the baselines write-up, section "Approved targets" ([Baseline Targets](https://claude.ai/artifact/G6UoNx7JShQGkSZFqYmz9Z)), loaded as scoring version 2 by `supabase/migrations/20261130150000_approved_targets.sql`.
- **[Decided]** (2026-11-30) The approved daily targets, for adults 18 and over, each with its PubMed studies in `target_rule_citations`:
  - sleep: 7 h asleep, band 7 to 9 h, safe floor 7 h (strong)
  - steps: 8,000 a day, safe floor 4,000 (moderate)
  - food: a band around predicted energy need by sex, weight and goal; floor 75% and ceiling 120% of need (moderate)
  - drinks (new): women 1.5 L, men 2.0 L, safe floor 1.5 L (moderate for 1.5 L, weak above)
  - rest: 30 min a day (weak)
- **[Decided]** (2026-11-30) Strength (60 min a week) and Cardio (150 min a week, 300 when cutting) are weekly targets. They are not loaded until the scorer reads a weekly period; there is no daily stand-in. Run is no longer its own item.
- **[Decided]** (2026-12-01) No Protein item for now: food is scored on calories only. Tyler: "Think we scrap protein and just keep it to calories at the moment, keep it simple". The write-up's protein rows (R12 to R14) are not loaded.
- **[Decided]** (2026-12-01) Drinks scores 4 points at most, 1 point off for a miss, no baseline bonus (Tyler: "Water can stay", on the 4 / 1 / 0 recommendation).
- **[Decided]** (2026-12-01) New games stay on version 1 until the phone reads water from Apple Health (Tyler's option A).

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
