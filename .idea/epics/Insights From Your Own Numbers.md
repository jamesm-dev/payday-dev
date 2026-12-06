---
title: Insights From Your Own Numbers
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering]
status: planned
theme: Seeing And Steering The Money
phase: 17
sources: [Money Insights]
---

# Insights From Your Own Numbers

## Outcome

The Analytics page ends with a few tips written by the person's own AI from figures Payday works
out exactly: what the bills take, which loan costs most and what an extra payment saves, what each
goal needs, which spending grew. Without a key the section says it needs one
([[ADR-0035 AI Uses Each Person's Own Key]]).

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] The figures are chosen with the owner first: worked by hand for the seeded household, and the kept list written into this epic's approach before any is built (2 pts) ^tsk-b09c45
- [ ] Pay and bills: the share of a paycheck that bills and loan payments take, and the next paycheck that comes up short, if any (2 pts) ^tsk-c3294f
- [ ] Loans: the loan that costs the most interest, and how much sooner and cheaper it ends with an extra amount per paycheck that recent paychecks left over (5 pts) ^tsk-9ba2a0
- [ ] Goals: for each goal with a date, the amount per paycheck that reaches it on time, against the pace so far (3 pts) ^tsk-3a9166
- [ ] Spending: the tag that grew most against the average of the months before, with the amount (2 pts) ^tsk-209edd
- [ ] The figures are pure engine functions with unit tests, most useful first, none when nothing is worth saying (2 pts) ^tsk-3b2a64
- [ ] With a key, the person's AI turns the figures into at most five short tips in plain words, each naming its amount and one thing to do, told to use only the figures given; with JavaScript they load after the page, kept in the browser for the day so a revisit costs nothing; without JavaScript a button asks for them; Payday stores none (3 pts) ^tsk-f93540
- [ ] The section names the company and model that wrote the tips and says to check amounts against the charts above; the wording is read by someone whose first language is not English; a browser test at iPhone size against a stand-in company (2 pts) ^tsk-9e1b84

## Approach

The engine works the numbers out; the AI only words them. An `insights.ts` in the domain engine
takes what the Analytics page already loaded and returns ranked figures as data; the page sends
them, and nothing else about the person, to their AI through [[Your Own AI Key]]'s `ask`. The page
renders first and within its server budget; the tips arrive after it, so a slow AI never slows the
charts. The loan figure reuses the payoff projection with an extra payment, the first piece of
[[Debt Payoff Planner]].

## Dependencies

- Builds on: [[Analytics And Where The Money Goes]], [[Loan Progress Charts]], [[Savings Goals And Deposits]], [[Paycheck Plan View]], [[Debt Free Date Projection]]
- Blocked by: [[Your Own AI Key]], [[Analytics And Where The Money Goes]]
- Unblocks: [[Ask Payday Chat]] (the chat's summary carries the same figures)

> [!warning] Risks
> - Generic advice is noise. Early warning: the owner skips the section in the first check; the
>   first task exists to catch this before code.
> - An AI restates an amount wrongly. Early warning: the spike's checked answers; the figures are
>   exact, and the section says to check against the charts.
> - The extra-payment projection is new money maths. Early warning: a projection that disagrees
>   with the closed-form reference the loan tests already use.

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[Money Insights]]
- Decision: [[ADR-0035 AI Uses Each Person's Own Key]]
- Sideways: [[Debt Payoff Planner]], [[Cash Flow Runway]]
- Phase: [[ROADMAP]]
