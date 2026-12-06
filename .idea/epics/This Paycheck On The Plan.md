---
title: This Paycheck On The Plan
created: 2026-12-07
updated: 2026-12-07
tags: [epic, paycheck-and-bills]
status: planned
theme: Paycheck And Bills Out Of Sync
phase: 14
sources: [Paycheck Period Budgeting]
---

# This Paycheck On The Plan

## Outcome

On a day that is not payday, the Plan opens with a "This paycheck" card: what the pay already
received still pays before the next payday. It is the same list as Home's "Already spoken for",
with the same check marks and the same "Paid early" box, so a bill paid early on Home shows paid on
the Plan too.

## Why

The owner, 2026-12-07, after paying bills early from Home: "the plans were not updated on the
things that I paid early through the home page. is that normal?" It was: the Plan starts at the
next payday, so a bill due before it shows nowhere on the Plan. The owner chose the card over
leaving it as it is.

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] When today is not a payday, the Plan opens with a "This paycheck" card listing every bill and loan payment due after today, up to and including the next payday, the same payments as Home's "Already spoken for", each with its check: green paid, grey part paid, a ring still to pay (3 pts) ^tsk-d525c4
- [ ] Its payments are paid early (whole, half or another amount), undone and taken off from the card through the same box as the other cards, and a payment paid early on Home shows paid on the card; with and without JavaScript, at iPhone, Android and laptop sizes (2 pts) ^tsk-f4f757
- [ ] On payday there is no extra card (the first paycheck is today's), and the six paychecks, their downloads and the payday update's done page are unchanged (1 pt) ^tsk-e1b30a

## Approach

The card is the current pay period, from the last payday, cut to what is still ahead of today:
`planPaychecks` from the previous payday gives its covers with the same walk of parts, marks and
carries as the other cards, and the card shows those dated after today. No set-asides and no "left
over" on it: what this paycheck has left is the number on Home. Its own test id
(`this-paycheck`), so the six paychecks keep theirs. No new data and no migration.

## Related

- [[Paycheck Plan View]] — the six paychecks this card sits above.
- [[Part Payments Carry Forward]] — the parts and carried amounts the card shows.
- [[Got My Pay Early]] — the other addition of 2026-12-07.
