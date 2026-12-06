---
title: ADR-0033 AI Chat On Gemini Free Allowance
created: 2026-12-06
updated: 2026-12-06
tags: [adr, decision]
status: superseded
decision: Payday calls Gemini on its free allowance with the owner's key; no keys for people; each person opts in
supersedes:
superseded_by: ADR-0035 AI Uses Each Person's Own Key
---

# ADR-0033 AI Chat On Gemini Free Allowance

> [!warning] Superseded by [[ADR-0035 AI Uses Each Person's Own Key]]
> The same day, before anything was built, the owner chose each person's own key instead, with a
> note where there is none. Kept for the facts checked below and the options weighed.

## Context

On 2026-12-06 the owner asked for a chat over the app, "an AI that uses user's existing Claude,
Gemini or OpenAI accout that will have access to all the user's payday data"
([[AI Chat About The Budget]]). Checked the same day:

- Anthropic forbids other apps from using a Claude Free, Pro or Max plan's sign-in; other apps use
  API keys billed per use ([The Register, 2026-02-20](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access)).
- OpenAI's "Sign in with ChatGPT" lets a ChatGPT Plus or Pro plan's allowance be used in
  participating apps ([OpenAI help](https://help.openai.com/en/articles/20001410-sign-in-with-chatgpt));
  whether Payday could take part was not checked.
- Google AI Studio gives free Gemini API keys; on the free allowance Google's pricing page marks the
  data as used to improve its products ([Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)).
- Claude Haiku 5.5 costs $0.10 per million input tokens and $0.50 per million output tokens for
  prompts under 100K ([Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing)).

Told that a Claude plan cannot be used, the owner answered: "no keys should be needed instead the
chat works like a wrapper of the AI with context related to payday".

## Options

| Option | Pros | Cons |
|---|---|---|
| Each person pastes their own API key | No cost to the owner; each person's data under their own account | Keys are what the owner ruled out; hard for the people Payday is for |
| Payday pays for Claude Haiku, with limits and a monthly cap | Anthropic does not train on API data; about a tenth of a cent a question | Costs the owner money: about $40 a month if all 100 people asked 10 questions a day, before the cap |
| Payday uses Gemini's free allowance with the owner's key | $0, like the rest of Payday's free plans | Google may use what is sent, people's budgets included, to improve its products; a small allowance shared by everyone |
| "Sign in with ChatGPT" | Each person's own plan, no cost to the owner | Only people with ChatGPT Plus or Pro; Payday's eligibility unknown |
| Payday as a connector inside Claude or ChatGPT | Each person's own plan | No chat inside Payday; a paid plan needed; the largest build |

## Decision

The owner's choice, 2026-12-06: **Gemini's free allowance**, with the owner's key on the server.
The owner accepted that Google may use free-tier data to improve its products.

Settled with it, proposed by Claude and part of the plan the owner signs off:

- **Each person opts in.** Nothing is sent until the person turns the chat on, after a plain notice
  that their budget goes to Google, which may use it and may have people read it. Off at any time.
- **Built switched off** until `GEMINI_API_KEY` is set, as Google sign-in is
  ([[ADR-0028 Google Sign-In Built Switched Off]]).
- **The server calls Gemini** with `fetch`, no SDK, and a summary of the person's own data only;
  never their email, sign-in details or anyone else's data.
- **Read and talk only.** The model has no tools; it changes nothing.
- **Nothing kept.** Payday stores and logs no question and no answer; the open window holds the
  conversation.
- **Limits in the database**, per person per day and for the site per minute, under the allowance.
- **Insights are Payday's own rules**, not the AI ([[Insights From Your Own Numbers]]): exact, free,
  and there for people who never turn the chat on.

The [[Gemini Free Allowance Spike]] confirms the model, the limits, the key type and Netlify's time
limit before the chat is built, and amends this record.

## Consequences

- The privacy notice and the terms gain a chat section, shown only in a build with the key.
- At busy times people see "try again later".
- If Google ends or shrinks the free allowance, or its terms change, the next option is Claude Haiku
  paid by the owner with a monthly cap; the chat's code calls one function, so the change is small.
