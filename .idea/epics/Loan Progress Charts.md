---
title: Loan Progress Charts
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering, debt]
status: planned
theme: Seeing And Steering The Money
phase: 16
sources: [Loan Progress At A Glance]
---

# Loan Progress Charts

## Outcome

The Analytics page's loans section shows how far each loan is paid off and the total owed falling
over time, ending at the debt-free date, as pictures that add what the Loans page's table does not.

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] Each loan as a bar of how much is paid off, from its first known balance to its latest, with paid and left in words; a paid-off loan shows as done (2 pts) ^tsk-1aea66
- [ ] The total owed over time, from the balances saved at each payday update, as a line ending at the debt-free date, or "never at this pace" as the Loans page says it; with one saved balance, a single point and a plain note (3 pts) ^tsk-50018c
- [ ] Engine tests for a paid-off loan, a loan with one figure, a card balance that grew, and an informal loan with no interest; a browser test at iPhone size (2 pts) ^tsk-8ae26f

## Approach

The data exists: loan balances saved at each payday update with their read time, and the debt-free
projection ([[Debt Free Date Projection]]). This epic only shapes it for the bar and line components
from [[Analytics And Where The Money Goes]]. The debt-free date comes from the same function the
Loans page uses, never a second calculation.

## Dependencies

- Builds on: [[Loan Ledger]], [[Debt Free Date Projection]], [[Loan Balances At Check-In]]
- Blocked by: [[Analytics And Where The Money Goes]] (the page and the chart components)
- Unblocks: [[Insights From Your Own Numbers]]

> [!warning] Risks
> - A second copy of the Loans table. Early warning: the section has no picture over time; it must
>   add the line, not repeat the list.

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[Loan Progress At A Glance]]
- Sideways: [[Getting Out Of Debt]]
- Phase: [[ROADMAP]]
