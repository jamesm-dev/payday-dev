---
title: Got My Pay Early
created: 2026-12-07
updated: 2026-12-07
tags: [epic, tracking]
status: planned
theme: Tracking Without Willpower
phase: 14
sources: [Payday Check-In, Recurring Money Schedule]
---

# Got My Pay Early

## Outcome

When the main pay lands before its payday, one tap on the payday update's first page moves that
one pay to today. Today becomes payday: the update asks about it with its amount already filled in,
and the number and the Plan count from today. The pay's page shows the payment changed, with Undo.

## Why

The owner, 2026-12-07: "do I need to add new pay everytime I receive my payment? ... it will
automate or at least pre-fill the next entries that user just need to confirm if he/she received
the payment already or not? then just add option to edit it if there were changes or something like
'received the pay early' thing". Pay already repeats by itself and the payday update already asks
"Is the money in your account?" with the amount filled in, and one payment can already be changed
on the pay's page. What was missing is pay that comes before its day: the update only expects pay
that is due, so the owner had to change the payment's date by hand first.

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] On a day that is not payday, the payday update's first page offers "I got my pay early"; one tap moves the next main pay to today, as "Change one payment" does, keeping a changed amount, and today is payday: the update expects that pay, filled in, and the number and the Plan count from today (3 pts) ^tsk-5e46a7
- [ ] The pay's page shows the payment changed, and its Undo puts it back on its own day; it is refused in plain words, changing nothing, while a payday update is half done or when there is no next pay, and it is not offered on payday (2 pts) ^tsk-65328f
- [ ] Engine and browser tests in all three pay rhythms, with and without JavaScript, at iPhone, Android and laptop sizes (2 pts) ^tsk-43afce

## Approach

No new data and no migration: an occurrence override (`change`, new date today) on the main pay's
next payment, through `setOverride`, the same writer and checks as the pay's page. Paydays already
come from the main pay with its overrides, so today becomes payday everywhere at once. Only the
main pay moves; other income on that day keeps its date. A pay that comes a day late needs nothing
new: the update waits until it lands.

## Related

- [[Payday Check-In Flow]] — the update this starts.
- [[Schedule Of Pay And Bills]] — "Change one payment", which this does in one tap.
- [[This Paycheck On The Plan]] — the other addition of 2026-12-07.
