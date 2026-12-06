---
title: Savings Goals
created: 2026-12-06
updated: 2026-12-06
tags: [idea, seeing-and-steering]
status: committed
theme: Seeing And Steering The Money
horizon: now
impact: 4
effort: 3
confidence: 4
epic: [Savings Goals And Deposits]
---

# Savings Goals

## Pitch

A Goals page, after Loans: name a goal and the amount it needs, put money into it from time to
time, and see how much is saved and how much more is needed. Putting money in takes it off the
safe-to-spend number at once, and is refused when it would push the number below zero.

The owner's words, 2026-12-06: "I can set goals, amount tied to that goal and then when I add entry
to that goal it subtracts the amount to my balance (cannot add if balance is negative) and then
shows me how much more I need to add to that savings goal to achieve it."

## Why it might work

- The money moves to a separate savings account or wallet (the owner's choice, 2026-12-06), so a
  deposit behaves like a logged expense: it lowers the number until the next balance, which no
  longer holds it ([[ADR-0012 Logged Expenses Count Until The Next Balance]]). One rule the engine
  already has.
- Refusing a deposit bigger than the number keeps the promise the app is built on: the bills are
  still covered.
- A target and a running total turn "save more" into "₱4,500 to go".

## Why it might not

- If the person forgets to move the money, the next balance still holds it, and the number gives it
  back. That is the balance being right, but the goal then says saved for money that is not.
- Taking money back out of a goal, or spending it on the goal, needs its own answer.

> [!warning] Riskiest assumption
> That a deposit counted like an expense, until the next balance, matches how the owner actually
> moves the money.

## What would raise confidence

- [ ] The owner puts money into one real goal over two paydays and checks the number each time.

## Related

- Theme: [[Seeing And Steering The Money]]
- Builds on: [[Safe To Spend Number]], [[Five Second Quick Add]]
- Unblocks: [[Money Insights]] (how to reach each goal)
- Session: [[2026-12-06 Brainstorm - Goals Analytics And AI Chat]]
