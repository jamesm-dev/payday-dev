---
title: Paid From Somewhere Else
created: 2026-12-07
updated: 2026-12-07
tags: [epic, paycheck-and-bills]
status: planned
theme: Paycheck And Bills Out Of Sync
phase: 14
sources: [Pay A Bill Early]
---

# Paid From Somewhere Else

## Outcome

The "Paid early" box asks where the money came from: the account Payday follows, ticked, or
somewhere else (cash, another account, a wallet). Paid from the account, nothing changes from today.
Paid from somewhere else, the bill is paid and no longer kept aside, but nothing comes off the
number for it: a bill due before the next payday raises the number by what was paid, and "short by"
shrinks by the same.

## Why

The owner, 2026-12-07, after paying bills early on Home: "the ones I paid early on home page should
update all related numbers like safe to spend, how much short, etc". Paid from the account the number
follows, a bill kept aside out of the number leaves it unchanged
([[ADR-0020 Early Payments Count Until The Next Balance]]): the money was already held back, and has
now left the account instead. Lowering the number would count the bill twice. Offered three ways
forward, the owner chose to be asked where the money came from: the number then moves when it
really should, when the account still holds the money.

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] The Paid early box, on Home and on the Plan, asks "Paid from": the account Payday follows, ticked, or somewhere else (cash, another account, a wallet), with what each does to the number in a sentence; it works without JavaScript; the choice is kept with the whole payment or the part (3 pts) ^tsk-41fb6d
- [ ] Paid from somewhere else, nothing comes off the number for it: a payment held now raises the number by what was paid and lowers "short by" by the same; one after the next payday leaves the number as it is and its paycheck stops keeping money for it; the payday update does not expect that money to have left the account (5 pts) ^tsk-e9de2d
- [ ] Home, the Plan and the payday update say "from somewhere else" beside such a payment; a backup keeps the choice; every mark and part made before this reads as paid from the account, so no number moves (2 pts) ^tsk-f91355
- [ ] Engine tests of the number, "short by" and the payday update's expected balance, from the account and from somewhere else, whole and in part; a browser test of the box with and without JavaScript (2 pts) ^tsk-7eb20f

## Approach

A boolean on `paid_mark` and `paid_part`, `from_elsewhere`, false by default: an additive migration,
so every existing row keeps its meaning. The engine already decides per mark and per part whether it
comes off the number (`markCounts`) and whether a payday update subtracts it; a mark or part from
somewhere else does neither, and still settles the payment. The paycheck plan needs no change: a paid
payment is not held either way.

## Related

- [[Early Payments Count Once]] — the rule this extends.
- [[Part Payments Carry Forward]] — parts carry the same choice.
- [[This Paycheck On The Plan]] — where a payment paid early on Home shows on the Plan.
