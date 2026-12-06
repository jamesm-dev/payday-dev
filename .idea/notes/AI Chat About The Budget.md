---
title: AI Chat About The Budget
created: 2026-12-06
updated: 2026-12-06
tags: [idea, seeing-and-steering, horizon-bet]
status: committed
theme: Seeing And Steering The Money
horizon: now
impact: 3
effort: 4
confidence: 2
epic: [AI Providers Spike, Your Own AI Key, Ask Payday Chat]
---

# AI Chat About The Budget

## Pitch

A chat window that opens over any page, where the person talks with their own AI (Gemini, OpenAI
or Claude, with the model they choose) after it has read their Payday data (pay, bills, loans,
expenses, goals), to brainstorm about their budget and spending. Each person brings their own key;
without one, the chat says it needs it.

The owner's words, 2026-12-06: "add chat overlay which is an AI ... that will have access to all
the user's payday data so user can brainstorm or talk to their own AI about their budgets, spending,
and other things". On how it connects, after hearing that a Claude subscription cannot be used by
other apps, first "no keys should be needed", then, the same day, the decision that stands: "it
should use the user's own AI (gemini, openai, or claude) using API key ... my suggestion is to add a
note to these pages instead or widgets that it needs their API key to work. they can use their own
models too if possible" ([[ADR-0035 AI Uses Each Person's Own Key]]).

## Why it might work

- A question like "can I afford a ₱3,000 trip in March?" needs the whole picture, which Payday
  already has and the person cannot easily paste anywhere.
- Each person's own key: no cost to the owner, and each budget goes only to the company its owner
  chose, under their own account's terms. Gemini's keys come with a free allowance.
- Models keep getting cheaper and better at plain-language money talk, in Filipino too.

## Why it might not

- Getting an API key is a technical step for the people Payday is for. Settings must say exactly
  where each company gives one out, and the chat must be useful enough to be worth it.
- Payday holds keys that can spend people's money: encrypted, never shown back, removable.
- A model can get a sum wrong. It must be given Payday's own figures, and say it can be wrong.
- A Claude or ChatGPT subscription is not an API key: Anthropic forbids other apps from using a
  Claude plan, and "Sign in with ChatGPT" is for OpenAI's partners.
- Netlify's functions have a time limit; a long answer may need to stream.

> [!warning] Riskiest assumption
> That people will get and paste an API key at all.

## What would raise confidence

- [ ] Send a fictional household's summary from `pnpm seed` to at least one company and ask five
  real questions; check every amount it states.
- [ ] Measure a full answer's time from a Netlify function on the free plan.
- [ ] Watch someone who did not build Payday get a Gemini key from its steps alone.

## Related

- Theme: [[Seeing And Steering The Money]]
- Builds on: [[Money Insights]], [[Where The Money Goes]], [[Savings Goals]]
- Tension with: [[AI Capture From Screenshots]] ("sending your finances to a hosted model is a privacy decision to make on purpose")
- Decision: [[ADR-0035 AI Uses Each Person's Own Key]], superseding [[ADR-0033 AI Chat On Gemini Free Allowance]]
- Session: [[2026-12-06 Brainstorm - Goals Analytics And AI Chat]]
