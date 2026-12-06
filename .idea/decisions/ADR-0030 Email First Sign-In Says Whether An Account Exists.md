---
title: ADR-0030 Email First Sign-In Says Whether An Account Exists
created: 2026-12-06
updated: 2026-12-06
tags: [adr, decision]
status: accepted
decision: Ask the email first, say whether it has an account, limit the checks
supersedes:
superseded_by:
---

# ADR-0030 Email First Sign-In Says Whether An Account Exists

> [!note] Amends [[ADR-0026 Email And Password Sign-Up For Now]]
> Its amendment says "a wrong email and a wrong password still get the same words", and
> `signInLookup.ts` says nothing there tells whether an email has an account. From Phase 13 the
> email step does say so, under the limit below. The password step's words do not change.

## Context

On 2026-12-06 the owner asked why Payday had "no login, only sign up". They were looking at the
first-account form, which shows only while a database has no accounts. They then asked for the
email first: "we check if the email already exist or assocated to an account we will know what to
show next (a password input or a new password and type it again inputs)". Choosing the next step
from the email means answering whether the email has an account, which the sign-in form was
written never to do. Sign-up already answered it, by refusing a taken email in plain words, under
its own limit of 3 an hour per address ([[Sign Up With Email And Password]]).

## Options

| Option | Pros | Cons |
|---|---|---|
| Keep one form that never says (today) | Reveals nothing on sign-in | Two doors; a person must know which one is theirs; the owner's question |
| Email first, always a password box, "New here?" beside it | Reveals nothing | Does not pick the next step, which is the point of the ask |
| Email first, say whether it has an account, limit the checks | One door; the right next step; the owner's choice | Anyone can learn whether an email uses Payday, a few emails at a time |

## Decision

The owner's choice, 2026-12-06, asked as "OK to reveal it, with a limit on how many emails one
visitor can check?": **yes, with a limit.**

- **The email step.** `/signin` asks only for the email. An email with an account goes on to the
  password; one without goes on to "new password" and "type it again", which signs up by the same
  path as today (the 100-account cap, the sign-up limits, recovery codes shown once). When sign-up
  is full, the email step says so.
- **The limit**, kept in the database ([[ADR-0018 Password Checks Queue In The Database]]), per
  address (IPv6 by /48, like the sign-in limits): after **10 checks in 10 minutes** each further check
  waits a few seconds; past **30 in an hour** checks are refused in plain words until the hour
  passes. A check that ends in a sign-in or a new account gives its place back, so people who share
  one mobile network's address do not use up each other's checks.
- **No second way to check.** A password posted for an email with no account still gets "That
  email or password is not right" after the same work, a dummy hash, as today. Only the email step
  answers the question.
- **The remembered email.** After any sign-in or new account, the device keeps the email in a
  cookie holding only the email (HttpOnly, Secure, SameSite=Lax, one year). `/signin` then opens at
  the password step showing that email. Opening there looks
  nothing up, so the cookie is not a way around the limit; a wrong one just fails like a wrong
  password. Signing out keeps it; deleting the account forgets it.
- **The locked email.** Once checked, or when remembered, the email stays in its box, locked, with
  an edit icon inside the box on its right (the owner's request, 2026-12-06, in place of a "Not
  you?" or "Use a different email" button). The icon forgets the remembered email and unlocks the
  box, keeping what was typed, so a typo is fixed in place. It is a real button, so it works
  without JavaScript, and its name for screen readers is "Change email".
- Everything else stays: plain form posts without JavaScript, the device's PIN, fingerprint or
  face, "Continue with Google" while it is on, recovery codes, and the setup code for the first
  account on an empty site.

## Consequences

- Someone can learn whether a given email uses Payday, about 30 emails an hour from one address.
  For a budgeting app with unchecked emails, the owner judged that acceptable.
- A remembered email on a shared phone shows who used it last; the edit icon is in the same box.
- The privacy notice names the remembered-email cookie.
- Every browser test that signs in goes through two steps.
- Revisit if email checks arrive in bursts from many addresses, which a per-address limit does not
  stop; a site-wide ceiling would be the next step. Revisit too when a domain allows email links.
