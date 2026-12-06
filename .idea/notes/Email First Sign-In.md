---
title: Email First Sign-In
created: 2026-12-06
updated: 2026-12-06
tags: [idea, many-people]
status: committed
theme: Many People And Any Device
horizon: now
impact: 3
effort: 2
confidence: 4
epic: Start With The Email
---

# Email First Sign-In

## Pitch

The sign-in page asks for the email first, and only the email. Payday then knows what to show
next: a password box for an email that has an account, or "new password" and "type it again" for
one that does not. On a phone or computer that has signed in before, the page opens straight at
the password box. Once checked, the email stays in its box, locked, with an edit icon inside the
box to change it (the owner's request the same day, in place of a "Use a different email" button).

The owner's words, 2026-12-06: "first show only the email input if user is not known so that user
fills up the email first then we check if the email already exist or assocated to an account we
will know what to show next (a password input or a new password and type it again inputs)".

## Why it might work

- One door instead of two. Today a new person must find "Create a free account" and a returning
  one must not; the owner asked why there was "no login, only sign up" while looking at the
  first-account form. Starting from the email removes the choice.
- Sign-up and sign-in already share the email rules, the limits and the hash queue
  ([[Sign Up With Email And Password]]), so the second step reuses what exists.
- A remembered email makes the everyday case, the owner on their own phone, one box shorter.

## Why it might not

- It says whether an email has an account. The sign-in form was written never to say that
  ([[ADR-0026 Email And Password Sign-Up For Now]], amended); sign-up already did, when an email
  was taken. The owner accepted it with a limit per visitor
  ([[ADR-0030 Email First Sign-In Says Whether An Account Exists]]).
- Two steps where there was one: a person with a password manager may find the split form fills
  less smoothly.
- A remembered email on a shared phone shows who used it last.

> [!warning] Riskiest assumption
> That a limit per address stops someone checking a list of emails without turning away people who
> share one mobile network's address.

## What would raise confidence

- [ ] A browser test where a password manager's saved email and password still fill both steps.

## Related

- Theme: [[Many People And Any Device]]
- Builds on: [[Many People On One Site]], [[Sign Up With Email And Password]]
- Tension with: [[ADR-0026 Email And Password Sign-Up For Now]] (nothing says whether an email has an account)
- Session: [[2026-12-06 Brainstorm - Email First Sign-In]]
