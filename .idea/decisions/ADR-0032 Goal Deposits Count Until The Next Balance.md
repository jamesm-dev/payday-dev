---
title: ADR-0032 Goal Deposits Count Until The Next Balance
created: 2026-12-06
updated: 2026-12-06
tags: [adr, decision]
status: accepted
decision: A goal deposit is money moved out, counted like a logged expense until the next balance, never past zero
supersedes:
superseded_by:
---

# ADR-0032 Goal Deposits Count Until The Next Balance

## Context

The owner asked on 2026-12-06 for savings goals: "when I add entry to that goal it subtracts the
amount to my balance (cannot add if balance is negative) and then shows me how much more I need to
add" ([[Savings Goals]]). How a deposit counts depends on where the money goes. If it leaves the
account, the next balance no longer holds it; if it stays, every later balance still does.

## Options

| Option | Pros | Cons |
|---|---|---|
| Moved to a separate savings account or wallet: counted like a logged expense, off at once until a newer balance | One rule the engine already has ([[ADR-0012 Logged Expenses Count Until The Next Balance]]); the balance stays the truth | If the person forgets to move it, the next balance gives it back to the number |
| Kept in the same account: held back from the number every paycheck until taken out | Right when nothing moves | Double counts the moment the money is moved; a new kind of reservation that never ends |
| Chosen per goal | Fits both | One more question per goal, two rules to test |

## Decision

The owner's choice, 2026-12-06: **moved to a separate savings account or wallet.**

- A deposit lowers the safe-to-spend number at once and counts until a newer balance, by the same
  rule as a logged expense.
- A deposit bigger than the number, or any deposit while the number is zero or below, is refused
  and saves nothing; checked inside the owner lock, so two at once cannot both pass. This is the
  owner's "cannot add if balance is negative", read so that a deposit can never push the number
  below zero.
- Taking money back out lowers what the goal has saved and leaves the number alone: the next
  balance shows the money back.
- Removing a deposit that still counts gives its amount back to the number.
- The payday update counts deposits since the last balance as moved to savings, not as spending.
- Deposits need a connection ([[ADR-0024 Offline Copy And Queued Expenses]]).

## Consequences

- The safe-to-spend input gains deposits beside logged expenses; for a person with no goals the
  number cannot change.
- What a goal shows as saved is what was recorded, not what the savings account holds.
- Revisit if the owner keeps goal money in the main account: then the second option, as a choice per
  goal.
