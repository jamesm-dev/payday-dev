---
title: Savings Goals And Deposits
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering]
status: planned
theme: Seeing And Steering The Money
phase: 15
sources: [Savings Goals]
---

# Savings Goals And Deposits

## Outcome

A Goals page, after Loans in the menu, holds the person's savings goals. Putting money into a goal
lowers the safe-to-spend number at once, never below zero, and each goal shows what is saved and
how much more it needs ([[ADR-0032 Goal Deposits Count Until The Next Balance]]).

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] A Goals page after Loans in the menu, on the laptop's sidebar and the phone's tab bar, every label readable at 375 px wide: add a goal with a name, a target amount and an optional date; edit it, mark it reached, and remove it (3 pts) ^tsk-9c6982
- [ ] Each goal shows what is saved, the target and how much more is needed, with a progress ring drawn as SVG that works without JavaScript and in light and dark; with a date, how much per paycheck reaches it on time (3 pts) ^tsk-f32499
- [ ] Putting money into a goal lowers the safe-to-spend number at once and counts until a newer balance, as a logged expense does; the home screen says how much went to goals since the balance; a deposit bigger than the number, or any deposit while the number is zero or below, is refused in plain words and saves nothing, checked under the owner lock (5 pts) ^tsk-63f12e
- [ ] Taking money back out lowers what the goal has saved and leaves the number alone; a deposit removed while it still counts gives its amount back to the number (2 pts) ^tsk-709934
- [ ] The payday update counts deposits since the last balance as moved to savings, not as spending, in its comparison of logged with spent (3 pts) ^tsk-373283
- [ ] A migration adds goals and their entries; both go in the backup and come back on restore; deleting the account removes them; every query is scoped to the person (2 pts) ^tsk-5dffde
- [ ] Engine tests prove a deposit counts once, until the next balance, in all three pay rhythms; browser tests add a goal, put money in, and are refused when it is too much, at iPhone, Android and laptop sizes, with and without JavaScript (3 pts) ^tsk-d81d7f

## Approach

Two tables: `goal` (`id`, `owner_id`, `name`, `target_minor`, `target_on` nullable, `reached_at`
nullable, `created_at`, `updated_at`) and `goal_entry` (`id`, `owner_id`, `goal_id`, `kind` deposit
or withdrawal, `amount_minor` above zero, `on_day`, `logged_at`). What a goal has saved is its
deposits less its withdrawals.

Deposits join logged expenses in the safe-to-spend input, under the same counting rule: one logged
after the balance's time counts, one before it is history
([[ADR-0012 Logged Expenses Count Until The Next Balance]]). Withdrawals never touch the number: the
money comes back into the account, and the next balance shows it. The refusal recomputes the number
inside the owner lock before writing, so two deposits at once cannot both pass. Deposits need a
connection, as everything but expenses does ([[ADR-0024 Offline Copy And Queued Expenses]]).

The progress ring is the first of the small SVG chart components the Analytics page reuses; colours
come only from `tokens.css`.

## Dependencies

- Builds on: [[Paycheck Periods And Safe To Spend]], [[Daily Expense Log]], [[Expenses At Check-In]], [[Backup Download And Restore]], [[Every Budget Has Its Owner]]
- Unblocks: [[Insights From Your Own Numbers]], [[Analytics And Where The Money Goes]], [[Ask Payday Chat]]
- Blocked by: nothing

> [!warning] Risks
> - The safe-to-spend engine is the heart of the app. Early warning: any existing engine test
>   changing its expected number. A deposit must change nothing for a person with no goals.
> - The phone's tab bar grows from five to seven. Early warning: a label cut off at 375 px; the
>   shortest plain label wins.
> - The person forgets to move the money, and the next balance gives it back to the number. That is
>   the balance being right; the goal then overstates what is saved. The goal says "moved to
>   savings" so the step is clear.

> [!note] Amended 2026-12-07: the phone's menu
> The owner settled the tab bar risk above. On a phone it holds five, in this order: Home, Bills,
> Goals, Loans, and More, which opens a drawer with Plan and Update (Analytics joins them once it is
> built). The laptop's sidebar keeps every section, Goals after Loans. The tab bar never grows to
> seven.

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[Savings Goals]]
- Decision: [[ADR-0032 Goal Deposits Count Until The Next Balance]]
- Phase: [[ROADMAP]]
