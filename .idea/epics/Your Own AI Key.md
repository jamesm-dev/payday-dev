---
title: Your Own AI Key
created: 2026-12-06
updated: 2026-12-06
tags: [epic, seeing-and-steering]
status: planned
theme: Seeing And Steering The Money
phase: 17
sources: [AI Chat About The Budget, Money Insights]
---

# Your Own AI Key

## Outcome

In Settings › AI a person picks Gemini, OpenAI or Claude, pastes their own key and picks a model,
and from then on the Analytics tips and the chat use it. The key is kept encrypted, never shown
back, and removable; without one, the AI parts say plainly that they need it
([[ADR-0035 AI Uses Each Person's Own Key]]).

## Acceptance criteria

Each carries **points** and a permanent task reference id. Points come first because a block
reference must be the last thing on the line. Write `1 pt`, and `N pts` for anything else. Assign the id once and never reassign it.

- [ ] Built switched off: with no `AI_KEY_SECRET` there is no Settings › AI, no tips section's AI, no chat button and no AI paragraph in the privacy notice; the secret is declared in `env.ts` and read only on the server (2 pts) ^tsk-fb4ed1
- [ ] Settings › AI: choose Gemini, OpenAI or Claude, paste a key, and Payday checks it by listing the models it can use; pick one; a key that does not work is refused in plain words and nothing is saved; plain steps say where each company gives out keys and that use is billed to the person's own account (5 pts) ^tsk-3650e4
- [ ] The key is stored encrypted (AES-256-GCM under `AI_KEY_SECRET`), used only by the server, never sent to a browser, never in a backup, a log or an error; Settings shows only its last four characters; it can be replaced or removed; deleting the account removes it; changing the key or the model is behind the 5-minute "confirm it is you" (3 pts) ^tsk-3ce689
- [ ] Without a key, the tips section and the chat show a short note: what the feature does, that it needs the person's own key, and a link to Settings › AI (2 pts) ^tsk-757adc
- [ ] A limit per person, held in the database, on AI calls per minute and per day, only to protect Payday's own free functions; past it, a plain "try again later"; when the company refuses the key or it runs out, the person is told which, in plain words (2 pts) ^tsk-032149
- [ ] The privacy notice and terms say what is sent, to which company, when, under whose key, and that Payday keeps none of it; browser tests against stand-in servers for all three companies at iPhone, Android and laptop sizes, with and without JavaScript (3 pts) ^tsk-108e2f

## Approach

One small module per company behind one function, `ask(provider, key, model, messages)`, returning
plain text or a kind of failure, calling each company's HTTP API with `fetch`; no SDKs. The shape
of each call, streaming and the time limit come from the [[AI Providers Spike]]. A table
`ai_key` (`owner_id` unique, `provider`, `model`, `key_ciphertext`, `key_nonce`, `key_last4`,
`created_at`) keeps one key per person. The browser tests point the server at stand-ins on
localhost, as the Google sign-in tests do.

## Dependencies

- Blocked by: [[AI Providers Spike]]
- Unblocks: [[Insights From Your Own Numbers]], [[Ask Payday Chat]]
- Builds on: [[Your Account And Your Data]] (deleting an account), [[Continue With Google]] (the switched-off pattern), [[Sign-In State In The Database]] (the limiter)

> [!warning] Risks
> - Payday holds keys that can spend people's money. Early warning: a key or its last characters
>   anywhere but the Settings line, in a test that searches the server's output, a backup and the
>   page source.
> - The privacy notice must be true for every build. Early warning: the prerendered notice differs
>   between a build with the secret and one without only by the AI paragraph.
> - Auth-adjacent: Settings › AI is on the Caution list's terms, so every change is reviewed.

## Related

- Theme: [[Seeing And Steering The Money]]
- From: [[AI Chat About The Budget]], [[Money Insights]]
- Decision: [[ADR-0035 AI Uses Each Person's Own Key]]
- Replaces: [[Chat Privacy And Limits]] (cut)
- Phase: [[ROADMAP]]
