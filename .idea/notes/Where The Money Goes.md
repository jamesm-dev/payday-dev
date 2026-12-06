---
title: Where The Money Goes
created: 2026-12-06
updated: 2026-12-06
tags: [idea, seeing-and-steering]
status: committed
theme: Seeing And Steering The Money
horizon: now
impact: 4
effort: 3
confidence: 3
epic: [Analytics And Where The Money Goes]
---

# Where The Money Goes

## Pitch

The first section of a new Analytics page: one simple chart of where the money went in a month or a
paycheck, split into bills, loan payments and expenses, and by tag, with the biggest first.

The owner's words, 2026-12-06: "a section that shows where money mostly goes into (bills, loans and
expenses)". Analytics comes after Goals in the menu, and should be "pretty, simple but visual".

## Why it might work

- Payday already holds every bill, every loan payment and every logged expense with its date; the
  breakdown adds no new typing.
- One picture answers the question a budget never answered for the owner: "where does it all go?"
- Drawn as plain SVG on the server, it works without JavaScript and adds nothing to the home screen.

## Why it might not

- A bill is planned, not proven paid: the breakdown counts what the schedule says unless a payday
  update said it was missed, so it is "what went out", not a bank statement.
- Spending that was never logged is invisible; the payday update's "spent" figure is a total with no
  tag.
- Charts that look good on a laptop can be unreadable on a small phone.

> [!warning] Riskiest assumption
> That the logged and scheduled money is close enough to what was really spent to be worth reading.

## What would raise confidence

- [ ] Compare one real month's breakdown with the owner's own sense of where the money went.

## Related

- Theme: [[Seeing And Steering The Money]]
- Builds on: [[Spending Tags]], [[Five Second Quick Add]], [[Recurring Money Schedule]]
- Sideways: [[Loan Progress At A Glance]], [[Money Insights]] (the other two sections of the page)
- Tension with: [[Bank Statement Import]] (the real per-expense detail would come from there)
- Session: [[2026-12-06 Brainstorm - Goals Analytics And AI Chat]]
