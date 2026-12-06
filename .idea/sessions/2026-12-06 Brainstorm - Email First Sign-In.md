---
title: 2026-12-06 Brainstorm - Email First Sign-In
created: 2026-12-06
updated: 2026-12-06
tags: [session, brainstorm]
status: done
---

# 2026-12-06 Brainstorm - Email First Sign-In

A capture for `/epic`, not a full divergence session.

## The ask

The owner first asked: "why is there no login in payday? only sign up?" They were looking at the
first-account form, which shows only while a database has no accounts. The live site was down at
the time: Supabase had paused the free project after a quiet week, and it was restored the same
day. Then:

> back to sign-in, do this: first show only the email input if user is not known so that user
> fills up the email first then we check if the email already exist or assocated to an account we
> will know what to show next (a password input or a new password and type it again inputs)

## Intent ledger

- **Real goal:** one obvious way in for everyone, new or returning, without choosing between
  "Sign in" and "Create a free account" first.
- **Success in 6 months:** nobody asks where the sign-in is; the owner on their own phone types
  only a password.
- **Binding constraint:** no email service and no domain ([[ADR-0026 Email And Password Sign-Up For Now]]),
  and the limits must still hold on Netlify, where every request may be a fresh function.
- **Explicitly not:** email checks, password reset by email, or any change to the account limit.
- **Corrections from the user:** none.

## Ideas produced

### [[Many People And Any Device]]

- [[Email First Sign-In]] — the email first, then a password or a new password, and a remembered
  email on a device that has signed in.

## Decisions

The owner's answers, 2026-12-06:

- **Say whether an email has an account**, with a limit on how many emails one visitor can check,
  slowed and then refused ([[ADR-0030 Email First Sign-In Says Whether An Account Exists]]).
- **Remember the email** on a device after a sign-in, so the page opens at the password box, with
  "Not you?" to forget it.
- **A locked email with an edit icon**, in place of "Not you?" or a "Use a different email" button:
  "once an email is entered and search on the server it will be 'locked' then there's an edit icon
  on the right side inside the input that when clicked will trigger the 'use a different email'
  function".

- **Recovery codes can be saved**, added during the build: "add a way to download recovery code
  into a txt file or copy it to copyboarad into a text or doc because right now there is no way to
  do that than to manually copy it or screenshot".

## Next steps

- [x] Turn [[Email First Sign-In]] into [[Start With The Email]], Phase 13 of the [[ROADMAP]].
- [ ] Build it with `/work-on`, on branch `email-first-signin`.
