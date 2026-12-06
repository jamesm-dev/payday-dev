---
title: Money Insights
created: 2026-12-06
updated: 2026-12-06
tags: [idea, seeing-and-steering]
status: committed
theme: Seeing And Steering The Money
horizon: now
impact: 4
effort: 3
confidence: 2
epic: [Insights From Your Own Numbers, AI Providers Spike, Your Own AI Key]
---

# Money Insights

## Pitch

The third section of the Analytics page: a few short, plain tips worked out from the person's own
numbers. How much of each paycheck the bills take; which loan costs the most interest and what an
extra payment would save; how much each paycheck needs to reach each goal by its date; which kind of
spending grew.

The owner's words, 2026-12-06: "a section for insights, financial insights about incoming money,
tips, or suggestions on how to cover all the bills and expenses well to save money or utilitize
money efficiently that also considers my goals and how to achieve my goals." Later the same day:
"the analytics page and the chat both uses AI, it should use the user's own AI" — so Payday works
the figures out exactly and the person's own AI words them as tips; without a key the section says
it needs one ([[ADR-0035 AI Uses Each Person's Own Key]]).

## Why it might work

- Each figure is a sum Payday can do exactly from data it holds, so the AI is never handed a wrong
  amount.
- It turns the other sections from pictures into something to do next.
- The extra-payment tip is the first piece of the [[Debt Payoff Planner]] seed.

## Why it might not

- Generic advice ("spend less on food") is noise. Every tip must name the person's own amount and
  one action, or it is left out.
- Too many tips and none is read. A handful, most useful first.

> [!warning] Riskiest assumption
> That rules written in advance can say something the person did not already know.

## What would raise confidence

- [ ] Write the tips by hand for the owner's real numbers and ask which ones they would act on.

## Related

- Theme: [[Seeing And Steering The Money]]
- Builds on: [[Where The Money Goes]], [[Loan Progress At A Glance]], [[Savings Goals]], [[Debt Payoff Planner]], [[Cash Flow Runway]]
- Sideways: [[AI Chat About The Budget]] (for the questions rules cannot answer)
- Session: [[2026-12-06 Brainstorm - Goals Analytics And AI Chat]]
