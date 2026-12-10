---
title: ADR-0031 One Tag Per Bill And Expense
created: 2026-12-06
updated: 2026-12-07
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

## Amendment 2026-12-07: several tags, General by default

Built and tried in Phase 15, the owner asked for the tag field to be "a component with multiple
groups comma separated that when a user add comma it becomes a pill with little x button", with
every item starting at General. Asked whether that meant groups or tags, they chose tags: several
per bill and expense, and a bill keeps one group. The decision above changes as follows; its title
keeps the original choice, for the record.

- **Several tags per bill, loan payment and expense**, kept in two join tables (`item_tag`,
  `expense_tag`, migration 0013). Up to 10 on one item, each up to 30 letters; 50 per person.
- **General by default.** A new bill or loan payment starts at General, guided setup's too, and so
  does an expense saved with none. Migration 0013 gives General to every existing item and expense
  that had no tag. If the person removed General, none means none. Pay still takes no tag.
- **Loan payments take tags** like bills; the earlier "Loans" bucket is gone.
- **The field**: with a script, each name becomes a pill with an × as the person types a comma or
  presses Enter, and Backspace takes the last off; without one, a plain box of names with commas
  between, which is what the form sends either way. A name that is not a tag yet becomes one on
  saving, rather than being refused. The expense form starts at the tags of the expense logged
  last.
- **Settings › Tags** counts what carries each tag; a rename shows everywhere, and a removal takes
  the tag off its items, which keep their other tags.
- Backups move to version 5 (`tagIds` on items and expenses); an older file restores with the
  starter tags and General on every bill, loan payment and expense.

Consequence for Analytics: with several tags an amount could be counted twice in a breakdown by tag.
The Analytics page must count each amount once, and says how it chooses when it is built.
