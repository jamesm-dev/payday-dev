---
title: ADR-0031 One Tag Per Bill And Expense
created: 2026-12-06
updated: 2026-12-06
tags: [adr, decision]
status: accepted
decision: One optional tag per bill and expense, from a starter list the person can change
supersedes:
superseded_by:
---

# ADR-0031 One Tag Per Bill And Expense

> [!note] Reverses a non-goal
> [[SPECS]] kept categories out of v1, and again on 2026-11-02 when expenses were logged from
> Phase 5. From Phase 15 bills and expenses carry tags, at the owner's request.

## Context

On 2026-12-06 the owner asked for an Analytics page that shows where the money goes, and "before
this implement a tagging feature for every bill or expense entry so I can group the items in to
general expenses, health, business, travel, etc etc" ([[Spending Tags]]). Bills already carry a
group name ([[Paid Optional And Grouped Bills]]), but a group such as "GCash" says where a bill is
paid from, not what it is for.

## Options

| Option | Pros | Cons |
|---|---|---|
| Reuse groups as tags | No new field | Mixes two meanings; the owner's paycheck list depends on groups as they are |
| Several tags per item | Flexible | A breakdown by tag counts an item twice, or must split it; more taps |
| One optional tag per item, from a starter list the person can change | Every amount counted once; no blank page to start from | One label must fit each item |

## Decision

One optional tag per bill and per expense.

- Each person starts with General, Food, Home, Transport, Health, Business, Travel, Family and Fun,
  as ordinary rows they can rename or remove, and can add their own.
- An item with no tag counts as "Untagged"; nothing is forced.
- Income takes no tag. Loan payments take no tag: the breakdown counts them as "Loans".
- Groups stay, unchanged.

## Consequences

- The [[SPECS]] non-goal "categories stay out" is superseded for tags. Budgets or limits per tag stay
  out.
- The expense form gains one optional field, remembered from the last expense; the offline queue's
  entries gain an optional tag, and old entries without one are still accepted.
- The backup format gains tags, as a new version; older backups restore untagged.
- Revisit if many expenses stay untagged after a few months: the breakdown would then mostly say
  "Untagged", and a default per bill or a quicker way to tag would be next.
