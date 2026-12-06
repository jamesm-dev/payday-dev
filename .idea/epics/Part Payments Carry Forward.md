---
title: Part Payments Carry Forward
created: 2026-12-06
updated: 2026-12-07
tags: [epic, paycheck-and-bills]
status: done
theme: Paycheck And Bills Out Of Sync
phase: 14
sources: [Pay Part Of A Bill]
---

# Part Payments Carry Forward

## Outcome

A bill or loan payment can be paid early in part, and shows what is left. Whatever a payday update
says was not paid carries into that bill's next payment, shown as "15,000 + 7,500 unpaid from
before", and the safe-to-spend number holds it back in full
([[ADR-0034 Part Payments And Unpaid Amounts Carry Forward]]).

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [x] "Paid early", wherever it is offered (the plan, the home screen's list, a loan), asks how much, starting at the full amount; a part leaves the rest on the payment, shown as "7,500 left of 15,000"; more than is left is refused in plain words; a second part may follow; without JavaScript too — verified by parts.e2e.ts and slice-a.e2e.ts at iPhone, Android and laptop sizes, with and without JavaScript, and partMarks.test.ts, earlyParts.test.ts, HomeNumber.test.ts and PaycheckCard.test.ts, 2026-12-07 (3 pts) ^tsk-e6eba6
- [x] The part paid early comes off the number at once, until a newer balance, as a whole early payment does today, and the rest stays reserved for its due date; taking a part off puts it back — verified by safeToSpend.parts.test.ts, earlyParts.test.ts, plan.parts.test.ts and parts.e2e.ts, 2026-12-07 (3 pts) ^tsk-817dfa
- [x] At the payday update, a payment due since the last one is answered paid, not paid, or paid part with an amount; what was not paid carries to the next payment of the same bill or loan, shown as "15,000 + 7,500 unpaid from before", and the number holds the whole of it back — verified by carry.test.ts, carry.paidLater.test.ts, checkin.parts.test.ts, checkinParts.test.ts, loans.parts.test.ts and parts.e2e.ts, including a balance entered for an earlier day, 2026-12-07 (5 pts) ^tsk-068ff0
- [x] A bill with no next payment, or a next payment after it ends, keeps its unpaid amount held back as still owed until a payday update says it was paid; answers given before this phase never carry, so nobody's number moves on the deploy — verified by carry.test.ts, checkin.parts.test.ts, checkinParts.test.ts and checkin.test.ts (answers given before this phase never carry), 2026-12-07 (2 pts) ^tsk-d69f36
- [x] The paycheck list and its text, PDF and Word downloads show what is left and what carried, and their totals add up; backups keep every amount; a migration leaves every existing mark and answer as a whole payment or a plain miss — verified by paycheckListParts.test.ts (the text, PDF and Word downloads print the same lines and add up), partBackup.test.ts, partPaymentsMigration.test.ts and backup.e2e.ts, 2026-12-07 (2 pts) ^tsk-89ee29
- [x] A date change, an Undo, an edit to how a bill repeats, or ending the bill, that would put a payment's due date on or before the day it was marked paid early, or remove that payment, is refused in plain words, as a skip is, so the number never counts a paid bill nowhere; found by the data review, a bug since Phase 7 ([[ADR-0020 Early Payments Count Until The Next Balance]], amended 2026-12-06) — verified by refusals.test.ts, earlyMoves.test.ts and markLockOrder.test.ts, 2026-12-07 (1 pt) ^tsk-cbf998
- [x] Engine tests, hand-calculated first, for a part paid early then the rest paid, the rest not paid, two parts, a whole payment not paid, a carry across two paydays and a skipped payment, in all three pay rhythms; browser tests walk the owner's own 15,000 and 7,500 example at iPhone, Android and laptop sizes, with and without JavaScript — verified by carry.test.ts, carry.rhythm.test.ts (all three pay rhythms), safeToSpend.parts.test.ts and loans.parts.test.ts, hand-calculated first, and parts.e2e.ts walking the owner's 15,000 and 7,500 example at iPhone, Android and laptop sizes, with and without JavaScript, 2026-12-07 (3 pts) ^tsk-08d8cd

## Approach

A new table, `paid_part`: one row per part paid early, with its amount and its day, several per
payment while they add up to less than what is due. `paid_mark` is unchanged, one whole mark per
payment, which now means "the rest is paid"; so the old code keeps working during the deploy
([[ADR-0015 Migrations Run At Deploy]]). `payment_confirmation` gains `paid_minor` for "paid part"
(null with `paid` means the whole, with `missed` nothing), and a `carries` flag set only on answers
given from this phase on. What a later update says is paid toward an unpaid amount shown on its own
line is a `carry_payment` row (migration 0010), against the payment the amount came out of; old
answers are never rewritten (ADR-0034, amended after the payday update review).

A pure function in the engine walks each item's occurrences in date order: what is due is the
amount plus what carried in; what was paid is the early parts plus the payday update's answer; what
is left carries out to the next occurrence of the same item. The safe-to-spend number, the plan, the
payday update and the paycheck list all read the same walk, so a carried amount is counted exactly
once. A skipped occurrence carries nothing in and passes what it was given on to the next.

For a loan, the loan's own balance at the payday update stays the truth; a carried amount only
makes sure the next payment is held back in full.

## Dependencies

- Builds on: [[Early Payments Count Once]], [[Payday Check-In Flow]], [[Paid Optional And Grouped Bills]], [[Paycheck List Export]], [[Loan Balances At Check-In]]
- Blocked by: nothing
- Unblocks: [[Savings Goals And Deposits]] (the next change to the same engine, built after this one)

> [!warning] Risks
> - The safe-to-spend engine is the heart of the app. Early warning: any existing engine test
>   changing its expected number; with no part payments and no new answers, nothing may change.
> - A bill never paid grows at every payday. Early warning: the owner asking why a bill doubled; the
>   plan names what carried and from when.
> - Several places offer "Paid early" (the plan, the home screen, loans, the payday update). Early
>   warning: one of them still marks the whole amount.

## Related

- Theme: [[Paycheck And Bills Out Of Sync]]
- From: [[Pay Part Of A Bill]]
- Decision: [[ADR-0034 Part Payments And Unpaid Amounts Carry Forward]], amending [[ADR-0020 Early Payments Count Until The Next Balance]]
- Phase: [[ROADMAP]]
