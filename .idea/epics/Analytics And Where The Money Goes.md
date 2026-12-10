---
title: Analytics And Where The Money Goes
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering]
status: planned
theme: Seeing And Steering The Money
phase: 16
sources: [Where The Money Goes]
---

# Analytics And Where The Money Goes

## Outcome

An Analytics page, after Goals in the menu, shows where the money went each month as simple
pictures with the numbers in words beside them: bills, loan payments, expenses and money put into
goals, and bills and expenses by tag. It is the first of the page's three sections.

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] An Analytics page after Goals in the menu, with three sections in order: where the money goes, loans, and insights; the charts are SVG drawn on the server, work without JavaScript, read at 375 px wide and in light and dark, and each has its numbers in words beside it (3 pts) ^tsk-6f31af
- [ ] Where the money goes, for this month and each of the five before: bills, loan payments, expenses and money put into goals, then bills and expenses by tag, biggest first and untagged last; a bill counts in the month it was due unless it was skipped or answered missed (5 pts) ^tsk-6c39f9
- [ ] Engine tests for the month totals: a skipped and a missed bill, an expense edited and one removed, an untagged item, a removed tag, a deposit and a withdrawal, in all three pay rhythms (3 pts) ^tsk-9a6ff8
- [ ] With five years of generated data the page's server time stays within the 150 ms p95 budget, and the home screen's JavaScript does not grow (2 pts) ^tsk-537b12
- [ ] Browser tests at iPhone, Android and laptop sizes, with and without JavaScript, and Lighthouse accessibility 100 on the page (2 pts) ^tsk-cb8f4d

## Approach

A pure `spending.ts` in the domain engine turns occurrences, check-in answers, expenses and goal
entries into month totals by kind and by tag; the route loads six months once. Charts are a few
small Svelte components in `#lib/charts/` (bar, ring, line) that write SVG on the server, with
colours only from `tokens.css`; no chart library ([[SPECS]], styling). Each chart carries a text
equivalent for screen readers, and the amounts are printed beside it, so the picture is never the
only way to read a number.

The figures are what the schedule and the person's own entries say went out, not a bank statement:
the page says so in one plain line.

## Dependencies

- Builds on: [[Tag Bills And Expenses]], [[Savings Goals And Deposits]], [[Paycheck Periods And Safe To Spend]], [[Payday Check-In Flow]]
- Blocked by: [[Tag Bills And Expenses]]
- Unblocks: [[Loan Progress Charts]], [[Insights From Your Own Numbers]]

> [!warning] Risks
> - Charts readable on a laptop can be unreadable on a small phone. Early warning: the iPhone
>   browser test's screenshot; the numbers in words are the fallback.
> - Six months of occurrences per request could break the server budget. Early warning:
>   `performance.test.ts`; the totals are computed once per request, never per chart.

> [!note] Amended 2026-12-07: where Analytics sits on a phone
> The owner kept the phone's tab bar at five: Home, Bills, Goals, Loans and More. On a phone,
> Analytics goes in the drawer that More opens, after Plan and Update. On the laptop's sidebar it
> sits after Goals, as the criterion says. See [[Savings Goals And Deposits]].

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[Where The Money Goes]]
- Sideways: [[Loan Progress Charts]], [[Insights From Your Own Numbers]]
- Phase: [[ROADMAP]]
