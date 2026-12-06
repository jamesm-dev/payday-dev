---
title: AI Providers Spike
created: 2026-12-06
updated: 2026-12-07
tags: [epic, seeing-and-steering, spike]
status: in-progress
theme: Seeing And Steering The Money
phase: 14
sources: [AI Chat About The Budget, Money Insights]
---

# AI Providers Spike

## Outcome

A written decision says how Payday calls Gemini, OpenAI and Claude with a person's own key, before
any AI part is built. A spike: its exit is a decision, not a feature. Timeboxed to one day.

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [x] An amendment to [[ADR-0035 AI Uses Each Person's Own Key]], from each company's official docs, each fact with its source and the date read: how a key is sent, how to list the models a key can use, how to ask a question and whether the answer can stream, how a refused or exhausted key answers; and whether a function on Netlify's free plan waits long enough for a full answer or the answer must stream — written as the amendment of 2026-12-06 to ADR-0035, each fact with its source and the date read, 2026-12-06 (3 pts) ^tsk-65e704
- [ ] How the key is encrypted at rest with `node:crypto` (AES-256-GCM under `AI_KEY_SECRET`, a fresh nonce per key) written into the same amendment, and five questions about the fictional household from `pnpm seed` asked through at least one company with a key the owner provides, every amount in the answers checked (2 pts) ^tsk-94ed1c

## Approach

Read; then try with throwaway scripts outside `app/`. Nothing in `app/` changes. A key the owner
lends for the spike is used from their own machine only and never written to the repository. Only
the fictional household is ever sent.

## Dependencies

- Needs: a key from at least one of the three companies, from the owner, for the real call.
- Unblocks: [[Your Own AI Key]], [[Ask Payday Chat]], [[Insights From Your Own Numbers]]
- Blocked by: nothing. Sequenced into Phase 14, ahead of the AI parts, because it is the riskiest
  assumption of the four phases.

> [!warning] Risks
> - An API changes after the spike. Early warning: a "last updated" date moving on a page the
>   amendment cites; each company sits behind one function, so a change stays small.

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[AI Chat About The Budget]], [[Money Insights]]
- Decision: [[ADR-0035 AI Uses Each Person's Own Key]]
- Replaces: [[Gemini Free Allowance Spike]] (cut)
- Phase: [[ROADMAP]]
