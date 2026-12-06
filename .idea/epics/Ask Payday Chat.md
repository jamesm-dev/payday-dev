---
title: Ask Payday Chat
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering]
status: planned
theme: Seeing And Steering The Money
phase: 17
sources: [AI Chat About The Budget]
---

# Ask Payday Chat

## Outcome

A chat button on every signed-in page opens a window over the page where the person asks about
their own budget, and their own AI, with the model they chose, answers with their Payday figures in
hand ([[ADR-0035 AI Uses Each Person's Own Key]]). Without a key the window says it needs one.

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] A chat button on every signed-in page opens the chat over the page as a dialog, usable by keyboard and screen reader; without JavaScript the button opens a `/chat` page that works as plain form posts; the chat's code loads only when opened, so the home screen's JavaScript grows by at most 1 KB (5 pts) ^tsk-335d42
- [ ] Each question is sent from the server with a summary of the person's own data — pay and paydays, the number, bills with their tags, loans and the debt-free date, recent expenses by tag, goals and the Analytics figures — and never their email, password, sign-in details, key or anyone else's data; the summary stays under a fixed size (5 pts) ^tsk-11e84b
- [ ] The answer is shown as plain text, never as HTML; the browser sends the last few turns with each question, since nothing is kept between requests; the answer comes in the language the person wrote in (3 pts) ^tsk-4241af
- [ ] When the company is slow, refuses the key, or the key has run out, or the phone has no signal, the chat says which in plain words and keeps the question typed (2 pts) ^tsk-6e2582
- [ ] The chat names the company and model answering, and says that answers can be wrong and amounts are best checked on Payday's own pages (1 pt) ^tsk-465276
- [ ] Unit tests for the summary's scope and size; browser tests against stand-in servers for all three companies at iPhone, Android and laptop sizes, with and without JavaScript (3 pts) ^tsk-05af6b

## Approach

Settled by the [[AI Providers Spike]] first: each company's call, whether the answer streams, and
the time limit. A server route builds the summary from the person's own rows, scoped like every
query, and asks through [[Your Own AI Key]]'s `ask`, which returns plain text. The model gets no
tools: it reads and talks, and can change nothing. The browser keeps the conversation while the
window is open and sends the last few turns back with each question. The button is a link to
`/chat`; with JavaScript it opens the dialog instead, and the dialog's code is a separate chunk
loaded on the first tap, so the home screen's budget holds.

## Dependencies

- Blocked by: [[AI Providers Spike]], [[Your Own AI Key]]
- Builds on: [[Tag Bills And Expenses]], [[Savings Goals And Deposits]], [[Insights From Your Own Numbers]], [[Loan Progress Charts]]

> [!warning] Risks
> - A model states a wrong amount. Early warning: the spike's checked answers; the summary carries
>   Payday's exact figures and the chat says it can be wrong.
> - The home screen has 5.1 KB of JavaScript headroom. Early warning: `budget.e2e.ts`; the button
>   is a link until the first tap.
> - Netlify's function time limit against a slow model. Early warning: the spike's timing; a
>   streamed answer if a full one does not fit.

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[AI Chat About The Budget]]
- Decision: [[ADR-0035 AI Uses Each Person's Own Key]]
- Phase: [[ROADMAP]]
