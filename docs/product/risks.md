# Pre-mortem: first release to Tyler's group

**Date:** 2026-11-28
**Status:** Draft for Tyler's review
**Method:** pm-execution pre-mortem (Tigers, Paper Tigers, Elephants)

Imagine it is three months after Tyler's group started using the app, and they have stopped. These are the most likely reasons, and what we do about each one now.

- **Tigers** are real risks. **Paper Tigers** look scary but are under control. **Elephants** are risks nobody has said out loud yet.
- **[Decided]**: Tyler named "scores feel unfair" as his biggest worry. Every other risk here is an **[Assumption]** by the Product Lead.

## Risk summary

- **Tigers:** 9 (5 launch-blocking, 2 fast-follow, 2 track)
- **Paper Tigers:** 3
- **Elephants:** 4

## Launch-blocking Tigers

These must be handled before Tyler's group starts. There is no deadline, so "before the first release" is the deadline.

| # | Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|
| T1 | **Scores feel unfair.** **[Decided as Tyler's top worry]** The formula or Jev gives scores the group thinks are wrong (for example, an hour of coding is worth less than a short walk). Trust breaks, and the weekly winner means nothing. | High | High | Design the point weights and the Jev rubric with Tyler before building. Score one real week of the group's tasks by hand with Tyler, and use it as the test set. Show the reason next to every score. Keep challenges as the safety valve. | Product Lead |
| T2 | **The PubMed synthesis blocks the release.** It is in the first release, and there are no placeholder targets. Evidence differs by person (age, weight, goal), and the work could grow without end. | Medium | High | Limit it to the three constants (steps, sleep, food). Agree up front what it must output: one target per constant, and the inputs needed per person. Tyler approves the targets. **Done 2026-11-30:** Tyler delegated approval ("You dont need to confirm with me", 30 Nov). The approved targets are the write-up's section "Approved targets" ([Baseline Targets](https://claude.ai/artifact/G6UoNx7JShQGkSZFqYmz9Z)), loaded as scoring version 2 with status `approved`, less the protein rows Tyler dropped on 1 Dec. Version 1's rows stay `sample`. | Product Lead |
| T3 | **Jev does not work well enough.** Every null is an application error. If Jev returns null often, or its scores disagree with the group's sense of effort, qualitative tasks cannot be scored. Jev is a third-party commercial service. | Medium | High | Before building on Jev, test it on a set of real tasks from Tyler's group. Measure how often it returns null, and how often it agrees with Tyler's own rating. Keep Jev behind a swappable interface, like the data sources. | Engineering Lead |
| T4 | **The food constant has no data.** Phones do not track food. If a member does not log food in an app that writes to Apple Health, they miss the food constant every day, and the score is unfair. | High | High | Before the first week, check that each member has a food app that writes Dietary Energy to Apple Health. Show "no data" when food is missing; never score it silently as zero. | Engineering Lead, with Design Lead for the "no data" state |
| T5 | **Health data rules block distribution.** Apple has specific rules for apps that use health data, and getting the app onto the group's phones goes through Apple. Sharing one person's health data with another needs clear consent. | Medium | High | Check the current [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/uk/) for health data and the beta distribution rules early. Write the privacy policy before the first build goes to the group. | Quality & Release Lead |

## Fast-follow Tigers

Handle these in the first round of work after the group starts.

| # | Risk | Likelihood | Impact | Planned response | Owner |
|---|---|---|---|---|---|
| F1 | **Challenges turn into politics.** With 3 to 8 people, two friends can gang up on a third through majority votes. | Medium | Medium | The challenged person cannot vote on their own task **[Assumption]**. Show each person's challenge record. Review with Tyler after the first few weeks. | Product Lead |
| F2 | **The week does not close cleanly.** Health data syncs late, or members live in different time zones, so points change after the week has a winner. | Medium | Medium | Define when the week ends and how long late data can still count. Freeze the result after that. | Product Lead (rule), Engineering Lead (build) |

## Track Tigers

Watch these after the group starts. Act when the trigger happens.

- **People stop bothering.** Tyler did not pick this as a worry. Trigger: a member logs nothing and earns no constant points for a full week.
- **Gaming the data sources.** For example, shaking the phone to add steps, or leaving the phone on the bed to fake sleep. Trigger: a challenge that is upheld for a data-source task. Response: data requests and challenges first; consider stricter checks only then.

## Paper Tigers

- **Gambling rules for the money pot.** This is under control because the app never holds or moves money ([Apple 5.3](https://developer.apple.com/app-store/review/guidelines/uk/)). It becomes a real Tiger if we ever take money in the app or open the app to strangers.
- **Scale and performance.** This is under control because one group has 3 to 8 people. It becomes a real Tiger only if the app opens to the public, which is not a goal.
- **No success metric.** This is under control because Tyler decided to judge the first release by using it. It becomes a real Tiger if Tyler wants to prove the app works to anyone outside the group.

## Elephants in the room

1. **The score formula does not exist yet, and it is the whole product.** We know the inputs (constants, quantitative and qualitative tasks, consistency, effort, baseline), but not how they add up to one number. We also do not know how much each part weighs. Ask Tyler: "Before Engineering builds anything, can we score last week of your group by hand, together?"
2. **"Fairness wins" sits against "data is private".** A member can decline a data request. In a group that competes at all costs, a decline looks like guilt. Ask Tyler: "If John declines your request for his sleep, should anything happen?"
3. **Competing at all costs on food and sleep can hurt people.** A person who is cutting might under-eat to win. Ask Tyler: "Should every target have a safe floor and ceiling, so nobody wins by harming themselves?"
4. **Jev is a new third-party service, and it sees what people write about their tasks.** Some research looks at Jev's security and privacy risks ("Hidden Risks of Jev: An Empirical Study of Security, Privacy, and Dual Use", [arXiv 2610.04985](https://arxiv.org/pdf/2610.04985)). Ask Tyler: "Are we OK sending task descriptions to TypeSafe AI, and should health data ever go to it?"

## Go / no-go checklist for the first release

- [ ] T1: Tyler has approved the point weights and the Jev rubric on one real week of tasks.
- [x] T2: Tyler has approved the PubMed-based targets (delegated approval of 30 Nov 2026; loaded as scoring version 2).
- [ ] T3: Jev has been tested on real tasks, with a null rate and an agreement rate the Product Lead accepts.
- [ ] T4: Every member has a working food source in Apple Health.
- [ ] T5: The app's health-data use and distribution have been checked against Apple's rules, and the privacy policy exists.
- [ ] F2: The week-close rule is defined.
- [ ] **[Assumption]** We have a way back: Tyler can reset a week's scores if scoring goes wrong.
