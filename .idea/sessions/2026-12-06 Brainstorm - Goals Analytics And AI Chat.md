---
title: 2026-12-06 Brainstorm - Goals Analytics And AI Chat
created: 2026-12-06
updated: 2026-12-06
tags: [session, brainstorm]
status: done
---

# 2026-12-06 Brainstorm - Goals Analytics And AI Chat

A capture for `/shape`, not a full divergence session: the owner named what they want.

## The ask

> add anothe feature. create another section after the "Loans" for analytics, basically a page that
> has these sections:
>
> 1. a section that shows where money mostly goes into (bills, loans and expenses) but before this
> implement a tagging feature for every bill or expense entry so I can group the items in to general
> expenses, health, business, travel, etc etc
>
> 2. a section about loans, track the progression of loan payments, and estimates when will I be
> free from my loans
>
> 3. a section for insights, financial insights about incoming money, tips, or suggestions on how to
> cover all the bills and expenses well to save money or utilitize money efficiently that also
> considers my goals and how to achieve my goals.
>
> also build a "Goals" feature after before the Analytics, basically I can set goals, amount tied to
> that goal and then when I add entry to that goal it subtracts the amount to my balance (cannot add
> if balance is negative) and then shows me how much more I need to add to that savings goal to
> achieve it.
>
> make the analytics and goals page pretty, simple but visual. also add chat overlay which is an AI
> that uses uses user's existing Claude, Gemini or OpenAI accout that will have access to all the
> user's payday data so user can brainstorm or talk to their own AI about their budgets, spending,
> and other things

## Intent ledger

- **Real goal:** go past "what is safe until payday" to seeing where the money goes and steering it:
  saving toward things, getting out of debt sooner, with someone to think it through with.
- **Success in 6 months:** the owner can say which kind of spending is biggest, has a goal funded on
  schedule, and has asked the chat a real question about their budget and acted on the answer.
- **Binding constraint:** $0 to run for the owner (Netlify's and Supabase's free plans; each person's AI on their own key);
  nothing that needs a daily habit ([[Tracking Without Willpower]]); 5.1 KB of the home screen's
  60 KB JavaScript budget left, and the chat button sits on every page.
- **Explicitly not:** spending limits per tag or alerts, bank import, investing, goals shared
  between people, or an AI that changes anything; the chat reads and talks only.
- **Corrections from the user:** the chat was first "uses user's existing Claude, Gemini or OpenAI
  account"; told that a Claude plan cannot be used by other apps, the owner chose "no keys should be
  needed instead the chat works like a wrapper of the AI with context related to payday".

## Ideas produced

### [[Seeing And Steering The Money]]

- [[Spending Tags]] — one tag per bill or expense, from a starter list or the person's own.
- [[Where The Money Goes]] — Analytics, section 1: bills, loans and expenses, and by tag.
- [[Loan Progress At A Glance]] — Analytics, section 2: each loan's progress and the debt-free date, over time.
- [[Money Insights]] — Analytics, section 3: a few exact tips from the person's own numbers, goals included.
- [[Savings Goals]] — goals with a target; a deposit comes off the number at once, never below zero.
- [[AI Chat About The Budget]] — a chat over any page, the person's own AI and model, their data attached.

### [[Paycheck And Bills Out Of Sync]]

Added by the owner while this session was being shaped:

> Add this also, when paying early make it so that user can pay partial like if the upcoming bill
> is 15000 and I paid early the 7500 so it should show 7500 for the upcoming and if I did not pay it
> then the next upcoming should display 15000 + 7500 unpaid from before

- [[Pay Part Of A Bill]] — "Paid early" for part of a bill; what is not paid carries to its next payment.

## Decisions

The owner's answers, 2026-12-06:

- **Tags,** reversing the [[SPECS]] non-goal "categories stay out" — the owner's request.
- **Goal money moves to a separate savings account or wallet.** A deposit comes off the number at
  once, like a logged expense, and the next balance no longer holds it. A deposit bigger than the
  number is refused, so it never pushes the number below zero.
- **Menu order:** Loans, then Goals, then Analytics.
- **The chat needs no key from anyone.** Payday calls the AI itself, with the person's data attached.
- **Gemini's free allowance**, chosen over Claude Haiku paid by the owner with a cap, and over "Sign
  in with ChatGPT". The owner accepted that Google may use free-tier data to improve its products.
- **Superseded later the same day: each person's own AI.** "the analytics page and the chat both
  uses AI, it should use the user's own AI (gemini, openai, or claude) using API key, if no provided
  use gemini's free AI instead or my suggestion is to add a note to these pages instead or widgets
  that it needs their API key to work. they can use their own models too if possible". Taken as: own
  key and model, a note where there is none, no shared key
  ([[ADR-0035 AI Uses Each Person's Own Key]], superseding [[ADR-0033 AI Chat On Gemini Free Allowance]]).
  The tips on the Analytics page are written by the person's AI from figures Payday works out.
- **The sign-in work was committed first** and its pull request opened, so the two stay apart.

Proposed by Claude, not yet confirmed:

- The key is kept in the account, encrypted, rather than typed on every device.
- The engine works out the figures; the AI only words them as tips.
- A chat is not stored by Payday; it lasts while the window is open.
- Any unpaid amount carries forward, a whole payment not paid as well as the rest of a part, for
  bills and loan payments alike; only answers given after it ships carry
  ([[ADR-0034 Part Payments And Unpaid Amounts Carry Forward]]).
- Part payments go first, as Phase 14, because they change the same engine goals change next.

## Next steps

- [x] `/shape` these into the [[SPECS]] and new phases of the [[ROADMAP]]: Phases 14 to 17.
- [ ] The [[AI Providers Spike]], in Phase 14: how Payday calls each company with a person's key,
  and a Netlify function's time limit.
- [ ] Build Phase 14 with `/setup`, on its own branch.
