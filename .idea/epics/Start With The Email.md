---
title: Start With The Email
created: 2026-12-06
updated: 2026-12-07
tags: [epic, many-people]
status: in-progress
theme: Many People And Any Device
phase: 13
sources: [Email First Sign-In]
---

# Start With The Email

## Outcome

`/signin` is one door. A visitor types only their email; an email with an account goes on to the
password, and one without goes on to "new password" and "type it again", which creates the
account as sign-up does today. A device that has signed in before opens straight at the password,
its email locked in the box and an edit icon inside it to change the email. Checking emails is
limited per address, and nothing else on the
page says whether an email has an account
([[ADR-0030 Email First Sign-In Says Whether An Account Exists]]).

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [x] The email step: `/signin` asks only for the email; an email with an account goes on to the password step and one without to "new password" and "type it again"; a blank or malformed email is refused in plain words; every step works as a plain form post without JavaScript and keeps what was typed; pressing Enter in any box submits that step, never the edit icon — verified by signin-email.e2e.ts, people-signin-email.e2e.ts and people-signup.e2e.ts with and without JavaScript, and the sign-in page's +page.server.test.ts, 2026-12-06 (5 pts) ^tsk-b04b9c
- [x] Email checks are limited per address (IPv6 by /48) in the database: each check waits after 10 in 10 minutes and is refused in plain words past 30 in an hour, and a check that ends in a sign-in or a new account gives its place back; a password posted for an email with no account still gets "That email or password is not right" after the dummy hash — verified by emailCheck.test.ts, the sign-in page's +page.server.test.ts and people-signin-email.e2e.ts, 2026-12-06 (3 pts) ^tsk-e90cc7
- [x] The new-password step signs up by the same path as today: the 100-account cap, the sign-up limits, a taken email, recovery codes shown once, the device offer (which asks only for ES256 or RS256 keys and only for this device's own authenticator, so Windows 10's Windows Hello offers the PIN instead of a security key, found by the owner 2026-12-06; a computer with no built-in PIN, fingerprint or face can no longer add a passkey from a phone or a USB key, as the button's words already say), then guided setup; sign-up being full is said at the email step; on a site with no accounts it also asks for the setup code — verified by people-signin-email.e2e.ts, the sign-in page's +page.server.test.ts and webauthn.test.ts, 2026-12-06 (3 pts) ^tsk-87ef96
- [x] After any sign-in or new account the device remembers the email in a cookie holding only the email (HttpOnly, Secure, SameSite=Lax, one year); `/signin` then opens at the password step showing it; opening there looks nothing up; deleting the account forgets it. A checked or remembered email stays in its box, locked (read-only), with an edit icon inside the box on its right, named "Change email" for screen readers, that forgets the remembered email and unlocks the box with the email kept, without JavaScript too — verified by rememberedEmail.test.ts, the sign-in page's +page.server.test.ts and signin-email.e2e.ts, with and without JavaScript, 2026-12-06 (3 pts) ^tsk-c34f6f
- [x] The device's PIN, fingerprint or face, "Continue with Google" while it is on, and "Forgot your password? Use a recovery code" work from the new steps; `/signin/new` and the product page's "Create a free account" open the same email-first page — verified by signin-email.e2e.ts, landing.e2e.ts, Landing.test.ts and the sign-in page's +page.server.test.ts, 2026-12-06 (2 pts) ^tsk-ca957b
- [x] The privacy notice says the device remembers the email after a sign-in, and how to make it forget — verified by the privacy page's +page.server.test.ts, 2026-12-06 (1 pt) ^tsk-bcfec7
- [x] Every browser test that signs in goes through the two steps; the flow passes on iPhone, Android and laptop, with and without JavaScript; the password step carries the email as `autocomplete="username"` so a password manager fills it — verified by signin-email.e2e.ts and people-signin-email.e2e.ts on iPhone, Android and laptop, with and without JavaScript, and by every browser test signing in through the two steps (719 passing), 2026-12-06 (3 pts) ^tsk-620e05
- [x] Recovery codes can be saved wherever they are shown (after sign-up, after a Google newcomer, new codes in Settings › Security): tapping any code copies the whole set, with "Copied all N codes" said aloud; a plain "Download as a text file" link under the page's continue button (under the codes in Settings) saves a dated file that says what they are and that each works once; without JavaScript the codes stay as selectable text (the owner's request and design, 2026-12-06) — verified by people-recovery-codes.e2e.ts and recoveryText.test.ts, 2026-12-06 (2 pts) ^tsk-019607
- [ ] At release: the owner signs in on the live site through the email step, and the next visit opens at the password (1 pt) ^tsk-c258d9

## Approach

One page, `/signin`, with a new `?/email` action that normalises the email, charges the email-check
limiter (a new scope beside the sign-in and sign-up limiters in `rateLimit.ts`), looks the email up
once, and answers with the next step and the email. The password step posts to the existing
`?/password`; the new-password step posts to a sign-up action that calls the same `signUp` as
`/signin/new` does today, or to `?/register` on an empty site. The step lives in the form result
and a hidden field, never in the URL, so no email reaches a log. The remembered email is read by
`load`, which shows the password step without a lookup. `signInLookup.ts`'s comment and the dummy
hash path stay true for the password step.

## Dependencies

- Builds on: [[Sign Up With Email And Password]], [[Continue With Google]], [[Offline Number And Expenses]] (the sign-in page shows unsent expenses)
- Blocked by: nothing

> [!warning] Risks
> - People on one mobile network share an address. Early warning: "Too many tries" reported by
>   someone who checked one email; the give-back is the guard, and the numbers can rise.
> - A password manager may fill a two-step form badly. Early warning: the owner's own phone at
>   release; the hidden username field is the usual fix.
> - Every browser test signs in, so the sign-in helpers change everywhere at once. Early warning: a
>   failing suite that is not about sign-in.
> - Auth and the sign-in page are on the Caution list: every change is reviewed.

## Related

- Theme: [[Many People And Any Device]]
- From: [[Email First Sign-In]]
- Decision: [[ADR-0030 Email First Sign-In Says Whether An Account Exists]]
- Phase: [[ROADMAP]]
