---
title: ADR-0034 Part Payments And Unpaid Amounts Carry Forward
created: 2026-12-06
updated: 2026-12-07
tags: [adr, decision]
status: accepted
decision: An early payment may be a part; what is still unpaid shows with the item's next payment
supersedes:
superseded_by:
---

# ADR-0034 Part Payments And Unpaid Amounts Carry Forward

> [!note] Amends [[ADR-0020 Early Payments Count Until The Next Balance]]
> An early payment was the whole occurrence. From Phase 14 it may be a part, and what is still
> unpaid travels with the item's next payment.

## Context

The owner asked on 2026-12-06: "when paying early make it so that user can pay partial like if the
upcoming bill is 15000 and I paid early the 7500 so it should show 7500 for the upcoming and if I
did not pay it then the next upcoming should display 15000 + 7500 unpaid from before"
([[Pay Part Of A Bill]]).

Today "Paid early" is all or nothing. A payment a payday update answers "did not go out" is already
held back by the number until a later update says it was paid (`outstanding` in the engine), but it
is shown as a line of its own, apart from the bill's next payment, and only whole.

## Options

| Option | Pros | Cons |
|---|---|---|
| Part payments only; unpaid amounts shown as today | Small | The owner's second half: the next payment does not show what is owed from before |
| Part payments, and only the rest of a part payment travels with the next payment | Exactly the example | A whole payment not paid would show differently, an odd difference |
| Part payments, and any unpaid amount, whole or part, shows with the item's next payment | One rule; the number keeps holding it back as today ([[ADR-0009 Conservative Safe To Spend Rules]]) | A bill never paid grows at every payday |

## Decision

Any unpaid amount travels with the item's next payment; the owner's example read as the general
rule.

- **Part payments.** "Paid early" asks how much, starting at the whole amount. The part comes off
  the number at once, as a whole early payment does; the rest stays reserved for its due date.
  Several parts may add up to the whole, never more.
- **Unpaid amounts.** At the payday update a payment due since the last one is answered paid, not
  paid, or paid part with an amount. What was not paid stays held back by the number from that
  moment, as a missed payment is today, and is shown with the next payment of the same bill or loan
  as "15,000 + 7,500 unpaid from before". It is counted once: never as its own line and inside the
  next payment both.
- **Paying it.** A later payday update that answers the next payment paid clears what came with it;
  a part answer leaves the rest to travel on.
- **No next payment.** If the item has ended, the unpaid amount is shown on its own, as today, until
  a payday update says it was paid.
- **A skipped payment** passes on what it was given to the payment after it.
- **Old answers.** A payment answered "did not go out" before Phase 14 already holds the number
  back, and keeps doing so on a line of its own, as today; it never carries into a next payment. No
  number moves on the deploy.
- **Loans.** The same rule holds for a loan payment; the loan's balance at the payday update stays
  the truth for what is owed, fees and interest included.

## Consequences

- One walk over each item's occurrences feeds the number, the plan, the payday update and the
  paycheck list, so an unpaid amount is counted once everywhere.
- Each early part is a row of a new table, `paid_part`, with its amount and its day.
  `payment_confirmation` gains a nullable `paid_minor` and a `carries` flag, false on every existing
  answer. `paid_mark` is unchanged: still one whole-payment mark per payment, which now means "the
  rest is paid".
- So the deploy is safe: the old code, still answering while the new one is published, writes marks
  exactly as before ([[ADR-0015 Migrations Run At Deploy]]: add, then use, then remove).
- A person who skips the payday update records nothing as unpaid: the carry depends on the answer.
- Revisit if unpaid amounts pile up on bills the person has stopped paying: ending the bill then
  needs a clear "I will not pay this" answer.

## Amended 2026-12-06 while planning the build

Two changes, made before any code, by the Phase 14 build plan:

- **The parts get their own table.** The first draft gave `paid_mark` an amount and let one payment
  have several marks. That needs its "one mark per payment" index dropped, and the old code's
  "Paid early" relies on that index, so it would fail between the migration and the switch-over,
  which [[ADR-0015 Migrations Run At Deploy]] rules out.
- **Old answers stay on their own line**, as the epic's criterion on old answers says, rather than
  moving into the next payment. The number they hold back is the same either way.

## Amended 2026-12-06 after the payday update review

Three rules the first build of the payday update got wrong or left unsaid:

- **An old answer given again is a new answer.** A payment answered "did not go out" before Phase 14
  keeps its own line, but when a later payday update asks about it again and the person answers,
  that answer is a Phase 14 answer: what it leaves unpaid carries to the next payment. The total
  held back is the same; only where it is shown changes.
- **Paying an unpaid amount shown on its own line is a record of its own.** An amount can build up
  from more than one unpaid payment (October not paid, November paid, so October's rent is still
  owed in December). What a later update says is paid toward it is saved as its own row, a
  `carry_payment` (a new table, added by its own migration), against the payment the amount came
  out of, and lowers what that payment carries on; "not paid" saves nothing that moves money. Old
  answers are never rewritten. The first build spread the payment over the old answers instead,
  oldest first; two reviews found it could not hold an amount that had grown (a bill whose amount
  was raised), mixed up two unpaid amounts of one bill, and moved parts between the payment and
  what it carried, leaving the update unable to finish or the number wrong.
- **When an unpaid amount started stays fixed.** A part paid on the next payment after an unpaid
  answer pays the unpaid amount first. Answering that unpaid amount again later must not move its
  start, or parts already paid would be counted again against the payment's own amount, and the
  number would be too high.

## Amended 2026-12-07 after the full browser run

- **A balance for an earlier day re-opens updates already made.** The person can type a balance
  "true on" an earlier day, so a new payday update can cover days an earlier one already answered.
  A payment whose unpaid amount was since paid on its own line is settled: it is not asked again.
  What was paid on that line left the account by the day of the update that paid it, so when the new
  update's balance is older than that day, it comes off what the account should hold, as a part paid
  early does. The first build dropped it, and "You spent" came out too high by that amount.
