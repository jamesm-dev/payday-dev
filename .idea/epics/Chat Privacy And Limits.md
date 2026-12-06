---
title: Chat Privacy And Limits
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering]
status: cut
theme: Seeing And Steering The Money
phase:
sources: [AI Chat About The Budget]
---

# Chat Privacy And Limits

## Outcome

The chat stays off until the owner sets the key, and off for each person until they turn it on
knowing their budget goes to Google. Its use is limited so the free allowance lasts, and Payday keeps
none of what is asked or answered ([[ADR-0033 AI Chat On Gemini Free Allowance]]).

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] Built switched off: with no `GEMINI_API_KEY` there is no chat button, no `/chat`, and no chat paragraph in the privacy notice; the key is declared in `env.ts` and read only on the server (2 pts) ^tsk-8e570e
- [ ] Each person turns the chat on before anything is sent, after a plain notice that their budget goes to Google, which may use it to improve its products and may have people read it; it can be turned off in Settings at any time; deleting the account removes the choice (3 pts) ^tsk-18b6a0
- [ ] Limits held in the database: questions per person per day, and for the whole site per minute, set under the free allowance the spike found; past either, a plain "try again later" (3 pts) ^tsk-5d36c3
- [ ] Payday stores and logs no question and no answer; the privacy notice and the terms say what is sent, to whom, when, and that Payday keeps none of it (2 pts) ^tsk-fe447f
- [ ] At release: the owner sets the key on Netlify, turns the chat on, and asks a real question on the live site (1 pt) ^tsk-3072c2

## Approach

The same switched-off pattern as Google sign-in ([[ADR-0028 Google Sign-In Built Switched Off]]):
the build works and is tested with the key set, and ships dark until the owner adds one variable.
The person's choice is a timestamp on their own row (`chat_on_at`), so turning it off is clearing it.
The limits use the database-backed limiter the sign-in limits use ([[ADR-0018 Password Checks Queue In The Database]]):
nothing is kept in memory between requests on Netlify. Error logs carry the request id and the
failure's kind, never the question or the summary.

## Dependencies

- Blocked by: [[Gemini Free Allowance Spike]] (the limits' numbers)
- Unblocks: [[Ask Payday Chat]]
- Builds on: [[Your Account And Your Data]] (deleting an account), [[Continue With Google]] (the switched-off pattern)

> [!warning] Risks
> - The privacy notice must be true for every build: with the key and without. Early warning: the
>   prerendered notice differs between the two builds only by the chat paragraph, as Google's does.
> - A log line that quotes a question would keep a person's budget. Early warning: a test that
>   reads the server's log output for a known question.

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
