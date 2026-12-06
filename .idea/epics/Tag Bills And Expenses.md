---
title: Tag Bills And Expenses
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering]
status: planned
theme: Seeing And Steering The Money
phase: 15
sources: [Spending Tags]
---

# Tag Bills And Expenses

## Outcome

Every bill and every expense can carry one tag, from a starter list or the person's own, so money
can be counted by what it was for. Logging an expense is no slower than today, and everything that
exists stays as it was, untagged ([[ADR-0031 One Tag Per Bill And Expense]]).

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] Each person has a starter list of tags (General, Food, Home, Transport, Health, Business, Travel, Family, Fun) and can add, rename and remove tags in Settings › Tags; names are unique per person ignoring case, at most 30 characters; removing a tag leaves its bills and expenses untagged (3 pts) ^tsk-2d61fd
- [ ] A bill on the Bills page, and an expense when added or edited, can be given one tag or none, without JavaScript too; income and loan payments take no tag; a migration leaves every existing bill and expense untagged (3 pts) ^tsk-0f7eb8
- [ ] Logging an expense stays one screen and no slower: the tag is optional and starts at the one used last; an expense logged with no signal carries its tag when sent, and one queued by an older build still arrives, untagged (3 pts) ^tsk-7f2e98
- [ ] Tags and each item's tag go in the backup, as a new backup version, and come back on restore; an older backup restores untagged; deleting the account removes the person's tags; every query is scoped to the person (2 pts) ^tsk-f98326
- [ ] Browser tests tag a bill and an expense, rename a tag and remove one, at iPhone, Android and laptop sizes, with and without JavaScript (2 pts) ^tsk-66f65d

## Approach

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
