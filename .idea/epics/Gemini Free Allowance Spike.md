---
title: Gemini Free Allowance Spike
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering, spike]
status: cut
theme: Seeing And Steering The Money
phase:
sources: [AI Chat About The Budget]
---

# Gemini Free Allowance Spike

## Outcome

A written decision says whether Gemini's free allowance can carry Payday's chat, and with which
model, limits, key and time limit, before any of the chat is built. A spike: its exit is a decision,
not a feature. Timeboxed to one day.

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] An amendment to [[ADR-0033 AI Chat On Gemini Free Allowance]], from the official docs and one real call: the Gemini model on the free allowance today, its limits per minute and per day, the key type the API accepts since September 2026, what Google's terms say about free-tier data, and whether a function on Netlify's free plan waits long enough for a full answer or the answer must stream (3 pts) ^tsk-d74c7d
- [ ] Five real questions about the fictional household from `pnpm seed`, asked with a draft summary of its data; every amount in the answers checked, and the result written into the same amendment (2 pts) ^tsk-c494f8

## Approach

Read Google's Gemini API pricing, rate-limit and terms pages and Netlify's functions limits; record
each fact with its source and the date read. Make one call with the owner's key from a throwaway
script outside `app/`, then one from a function deployed to a Netlify preview only if the owner
agrees to spend the build credits. Nothing in `app/` changes. If the allowance cannot carry the chat,
the decision says so and names the next option recorded in the ADR: Claude Haiku paid by the owner
with a monthly cap.

## Dependencies

- Needs: a Gemini API key from the owner's Google account (Google AI Studio), kept out of the
  repository.
- Unblocks: [[Ask Payday Chat]], [[Chat Privacy And Limits]]
- Blocked by: nothing. Sequenced into Phase 14, three phases ahead of the chat, because it is the riskiest
  assumption of the three phases.

> [!warning] Risks
> - Google changes the free allowance or its terms after the spike. Early warning: the docs' "last
>   updated" date moving; the ADR names the fallback.
> - A real question with real data during the spike would send the owner's budget to Google. Only
>   the fictional household is sent.

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[AI Chat About The Budget]]
- Decision: [[ADR-0033 AI Chat On Gemini Free Allowance]]
- Phase: [[ROADMAP]]

## Why cut

Cut on 2026-12-06, the day it was written, before any work: the owner chose each person's own AI
key over a shared Gemini key ("it should use the user's own AI (gemini, openai, or claude) using API
key ... my suggestion is to add a note to these pages instead or widgets that it needs their API key
to work"). Replaced by [[AI Providers Spike]] and [[Your Own AI Key]], under
[[ADR-0035 AI Uses Each Person's Own Key]].
