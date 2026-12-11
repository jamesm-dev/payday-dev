---
title: Tag Bills And Expenses
created: 2026-12-06
updated: 2026-12-07
tags: [epic, seeing-and-steering]
status: in-progress
theme: Seeing And Steering The Money
phase: 15
sources: [Spending Tags]
---

# Tag Bills And Expenses

## Outcome

Every bill, loan payment and expense carries one or more tags, General unless the person chooses,
from a starter list or the person's own, so money can be counted by what it was for. Logging an
expense is no slower than today ([[ADR-0031 One Tag Per Bill And Expense]], amended 2026-12-07:
several tags, General by default, typed as pills).

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] Each person has a starter list of tags (General, Food, Home, Transport, Health, Business, Travel, Family, Fun) and can add, rename and remove tags in Settings › Tags; names are unique per person ignoring case, at most 30 characters; removing a tag takes it off its bills and expenses, which keep their other tags (3 pts) ^tsk-2d61fd
- [ ] A bill or loan payment, and an expense when added or edited, can be given several tags, typed with commas (pills with an × with JavaScript, a plain box without), a new name becoming a tag and none saving as General; income takes no tag; a migration gives General to every existing bill, loan payment and expense without a tag (3 pts) ^tsk-0f7eb8
- [ ] Logging an expense stays one screen and no slower: in the Add an expense box, the tags start at those of the expense logged last; an expense logged with no signal carries its tags when sent, and one queued by an older build still arrives, with General (3 pts) ^tsk-7f2e98
- [ ] Tags and each item's tag go in the backup, as a new backup version, and come back on restore; an older backup restores with the starter tags and General on every bill, loan payment and expense; deleting the account removes the person's tags; every query is scoped to the person (2 pts) ^tsk-f98326
- [ ] Browser tests tag a bill and an expense, rename a tag and remove one, at iPhone, Android and laptop sizes, with and without JavaScript (2 pts) ^tsk-66f65d

## Approach

> [!note] Amended 2026-12-07
> The single `tag_id` below became two join tables, `item_tag` and `expense_tag` (migration 0013),
> when the owner asked for several tags per item and General by default; loan payments take tags;
> a name typed in the field becomes a tag. See the amendment in
> [[ADR-0031 One Tag Per Bill And Expense]]. The original approach is kept below for the record.

A `tag` table per owner (`id`, `owner_id`, `name`, `created_at`; unique on the owner and the
lower-cased name). The starter tags are ordinary rows: the migration writes them for every existing
owner, and sign-up and the first registration write them for a new one, so the person can rename or
remove any of them. A nullable `tag_id` on `schedule_item` and on `expense`; removing a tag clears
it on both in the same transaction. A tag id from a form or the offline queue is used only if it is
the person's own, otherwise the item is saved untagged.

Groups (`group_name`) stay as they are: a group says where a bill is paid from, a tag says what it
is for. Loan payments are counted as "Loans" by the breakdown, so they take no tag. Income is not
spending.

The offline queue's entries gain an optional tag id ([[ADR-0029 Offline Copy In Local Storage]]);
the server accepts an entry without one, so a phone still running the old build is never refused.

## Dependencies

- Builds on: [[Schedule Of Pay And Bills]], [[Daily Expense Log]], [[Offline Number And Expenses]], [[Backup Download And Restore]], [[Every Budget Has Its Owner]]
- Unblocks: [[Analytics And Where The Money Goes]], [[Insights From Your Own Numbers]], [[Ask Payday Chat]]
- Blocked by: nothing

> [!warning] Risks
> - Tagging becomes a daily chore, against [[Tracking Without Willpower]]. Early warning: the
>   expense form needs a second tap. The tag is optional and remembered.
> - A migration on Supabase is never edited once run. Early warning: a review asking to change the
>   starter list after the deploy; the list is data, so a later change is a new migration or the
>   person's own edit.
> - The offline queue is shared with older builds on people's phones. Early warning: a test that
>   sends an old-format entry and sees it refused.

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[Spending Tags]]
- Decision: [[ADR-0031 One Tag Per Bill And Expense]]
- Phase: [[ROADMAP]]
