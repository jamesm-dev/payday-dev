---
title: ADR-0036 Linking A Bill Makes It A Loan Payment
created: 2026-12-07
updated: 2026-12-07
tags: [adr, decision]
status: accepted
decision: Connecting a bill to a loan turns it into a loan payment, and the number stays the same
supersedes:
superseded_by:
---

# ADR-0036 Linking A Bill Makes It A Loan Payment

## Context

On 2026-12-07 the owner linked a bill to a loan with "This is a loan" on the bill's page and asked
why it still did not appear under Loan payments on the bills page. The page sorts by kind, and
linking only recorded the loan's payment item; the bill stayed a bill. Payday has had a separate
kind for loan payments since [[Schedule Of Pay And Bills]], and the [[Loan Ledger]] already called
the linked bill the loan's payment.

## Options

| Option | Pros | Cons |
|---|---|---|
| Leave it a bill, and list linked bills under Loan payments too | No data change | The kind says one thing and the page another; every other screen still says bill |
| Make it a loan payment when linked (recommended, chosen) | One meaning everywhere; already-linked bills move with a migration | A yearly bill would stop holding set-asides, raising the number, unless loan payments hold them too |

## Decision

Linking a bill to a loan, when the loan is added or edited, turns it into a loan payment. Migration
0013 does the same for every bill already linked to an open loan; a closed loan's bill stays a bill.
An older backup is converted the same way on restore. To keep the owner's number exactly as it was,
quarterly and yearly loan payments now hold set-asides as bills do
([[ADR-0009 Conservative Safe To Spend Rules]], amended 2026-12-07).

## Consequences

- The bills page lists a linked bill under Loan payments, and its page and edit form call it one.
- Ending the link, or closing the loan, does not turn it back into a bill: the person can still
  edit or end it.
- The number does not move on linking; `loans.test.ts` proves it for a monthly and a yearly bill.
