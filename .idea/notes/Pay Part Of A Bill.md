---
title: Pay Part Of A Bill
created: 2026-12-06
updated: 2026-12-06
tags: [idea, paycheck-and-bills]
status: committed
theme: Paycheck And Bills Out Of Sync
horizon: now
impact: 4
effort: 3
confidence: 3
epic: Part Payments Carry Forward
---

# Pay Part Of A Bill

## Pitch

"Paid early" can be part of a bill: pay 7,500 of a 15,000 bill and the bill shows 7,500 still to
pay. Whatever is not paid by the time it is due carries into that bill's next payment, which then
shows "15,000 + 7,500 unpaid from before".

The owner's words, 2026-12-06: "when paying early make it so that user can pay partial like if the
upcoming bill is 15000 and I paid early the 7500 so it should show 7500 for the upcoming and if I
did not pay it then the next upcoming should display 15000 + 7500 unpaid from before".

## Why it might work

- Real bills are paid in parts when money is tight; today "Paid early" is all or nothing, so a part
  payment is either hidden or overstated.
- An unpaid bill is still owed, and the number already holds a payment answered "did not go out"
  back until it is paid. What is missing is showing it where the owner looks for it: with the
  bill's next payment, and in part.
- It reuses the early-payment rule ([[ADR-0020 Early Payments Count Until The Next Balance]]): the
  part paid comes off the number at once, as a whole payment does today.

## Why it might not

- A bill that is never paid keeps growing at every payday; the plan must say plainly why.
- A missed payment shown with the next payment must still be counted once, never as its own line
  and inside the next payment both.
- For a loan, the lender may add a fee or interest to what was missed; Payday carries only the
  amount, and the loan's balance at the payday update stays the truth.

> [!warning] Riskiest assumption
> That "not paid" is known: carrying forward depends on the payday update's answer, so a person who
> skips the update carries nothing.

## What would raise confidence

- [ ] Walk the owner's own example through the plan and the payday update on paper and check every
  number with them.

## Related

- Theme: [[Paycheck And Bills Out Of Sync]]
- Builds on: [[Pay A Bill Early]], [[Payday Check-In]], [[Handwritten Paycheck List]]
- Decision: [[ADR-0034 Part Payments And Unpaid Amounts Carry Forward]]
- Session: [[2026-12-06 Brainstorm - Goals Analytics And AI Chat]]
