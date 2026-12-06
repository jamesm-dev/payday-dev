---
title: ADR-0020 Early Payments Count Until The Next Balance
created: 2026-11-15
updated: 2026-12-07
tags: [adr, decision]
status: accepted
decision: Early-paid bills leave the number at once
supersedes:
superseded_by:
---

# ADR-0020 Early Payments Count Until The Next Balance

> [!note] Amended by [[ADR-0034 Part Payments And Unpaid Amounts Carry Forward]]
> From Phase 14 an early payment may be part of the occurrence, and what a payday update says was
> not paid carries to the item's next payment.

## Context

SPECS decision 13 ([[ADR-0009 Conservative Safe To Spend Rules]]) keeps a bill marked paid held back
by the safe-to-spend number: the mark only labels the plan and the export, because the balance does
not show the payment until the next check-in. The owner asked on 2026-11-15 to pay upcoming bills
early ([[Pay A Bill Early]]). Under decision 13 an early payment leaves the number too high now, and
its own paycheck keeps reserving money that is already gone.

## Options

| Option | Pros | Cons |
|---|---|---|
| Keep the mark a label | No change to the engine; conservative | The number is wrong in two paychecks until a check-in |
| Count it like a logged expense: off at once, until a later balance takes over; no longer reserved in its own paycheck | The number is right the moment the owner pays; one rule the app already uses ([[ADR-0012 Logged Expenses Count Until The Next Balance]]) | A mark that is not a real payment makes the number too high; a mark made late can double count |

## Decision

Count it like a logged expense. The owner's choice, 2026-11-15, asked to pick between "take it off
now" and "only a label".

- A paid mark made **before the occurrence's due date** is an early payment, dated by
  `paid_mark.marked_at` in the owner's timezone.
- Made after the current balance's date, it lowers the number at once. Made on or before it, the
  balance already holds it.
- Either way the occurrence is no longer reserved in its own paycheck.
- Taking the mark off, or a check-in answering "did not go out", reserves it again.
- A mark made on or after the due date keeps decision 13: a label, held back until a check-in.

## Consequences

- SPECS decision 13 now applies only to marks made on or after the due date.
- The number trusts the owner's mark. The check-in of that paycheck still asks about every payment
  that was not paid early, and a check-in's answer outranks a mark.
- An early loan payment changes the loan's expected balance, so [[Loan Balances At Check-In]] expects
  the lower figure.
- Revisit if check-ins show spending negative by about one bill: marks made after the money left.

> [!note] Amended 2026-11-15, while Phase 7 was built
> - **The same day as the balance.** The day alone does not decide it. As for a logged expense
>   ([[ADR-0012 Logged Expenses Count Until The Next Balance]]), a mark made on the balance's own day
>   after the balance was read also comes off the number; with no read time it comes off, erring low.
>   A payday update does not subtract a mark made after its own balance was read: the next one does.
> - **For a loan**, a same-day early payment with no read time counts as already in the loan's
>   balance, so a debt is never shown lower than it is.
> - **A skip is refused** while the payment is marked paid early: the money has left, and a skip
>   would put it back in the number. Taking the mark off comes first.
> - **Marks made before Phase 7** that were made before their due date count as early payments, the
>   owner's choice; the live database had none.

> [!note] Amended 2026-12-06, while Phase 14 was built
> - **A date change or an Undo is refused** when it would put the payment's due date on or before
>   the day it was marked paid early. The mark would then read as a label, and when the new date is
>   on or before the balance's day the payment would count nowhere: the number would be too high by
>   the whole bill until the next balance. Found by the Phase 14 data review; a change to a later
>   date stays allowed. Taking the mark off comes first, as for a skip. The same holds for an edit
>   to how the bill repeats that would move or remove a payment marked paid early. Ending a bill
>   before such a payment is refused with the date to end on instead, since taking the mark off
>   and then ending would leave the same hole.

> [!note] Amended 2026-12-07, at the owner's request
> - **Where the money came from.** "Paid early" asks it: the account Payday follows (the default,
>   and every mark and part made before this amendment) or somewhere else, such as cash, another
>   account or a wallet. From the account, everything above holds. From somewhere else, the payment
>   is still paid (no longer reserved or saved for, ticked at the payday update), but nothing comes
>   off the number for it and the payday update does not subtract it from what the account should
>   hold: that money never left the account. So a bill due before the next payday, paid from
>   somewhere else, raises the number by what was paid and lowers "short by" by the same. The owner
>   asked that paying early on Home move those numbers; from the account it cannot without counting
>   the bill twice, and of three ways offered the owner chose this one. See [[Paid From Somewhere Else]].
