---
title: Seeing And Steering The Money
created: 2026-12-06
updated: 2026-12-06
tags: [moc, theme]
status: active
---

# Seeing And Steering The Money

## Thesis

The number says what is safe to spend until payday, but nothing shows where the money goes, nothing
puts money toward what the person wants, and there is nobody to think it through with. Without
those, a budget keeps the bills paid and never gets anywhere.

## Ideas

| Idea | Horizon | I / E / C | Status |
|---|---|---|---|
| [[Spending Tags]] | now | 3 / 2 / 4 | committed |
| [[Where The Money Goes]] | now | 4 / 3 / 3 | committed |
| [[Loan Progress At A Glance]] | now | 3 / 2 / 4 | committed |
| [[Savings Goals]] | now | 4 / 3 / 4 | committed |
| [[Money Insights]] | now | 4 / 3 / 2 | committed |
| [[AI Chat About The Budget]] | now | 3 / 4 / 2 | committed |

The order matters: tags come before the breakdown that sorts by them, and goals come before the
insights that weigh them.

## Committed epics

Shaped on 2026-12-06.

| Epic | Phase |
|---|---|
| [[AI Providers Spike]] | 14 |
| [[Gemini Free Allowance Spike]] | cut 2026-12-06 |
| [[Tag Bills And Expenses]] | 15 |
| [[Savings Goals And Deposits]] | 15 |
| [[Analytics And Where The Money Goes]] | 16 |
| [[Loan Progress Charts]] | 16 |
| [[Insights From Your Own Numbers]] | 17 |
| [[Ask Payday Chat]] | 17 |
| [[Your Own AI Key]] | 17 |
| [[Chat Privacy And Limits]] | cut 2026-12-06 |

## Open questions

> [!question]
> - Will people get and paste an API key? Settings must say where each company gives one out.
> - How long can a Netlify function wait for an answer on the free plan, and must it stream? The
>   [[AI Providers Spike]] answers it.
> - A model on another service, or one a person runs, needs an address Payday calls for them; left
>   out until that can be made safe ([[ADR-0035 AI Uses Each Person's Own Key]]).

## Related themes

- [[Getting Out Of Debt]] — the loan section and the payoff tips build on the ledger and the debt-free date.
- [[Tracking Without Willpower]] — tags must not turn into a daily chore.
- [[Paycheck And Bills Out Of Sync]] — a goal deposit is one more thing the safe-to-spend number must count once.
