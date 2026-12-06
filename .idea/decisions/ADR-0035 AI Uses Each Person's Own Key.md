---
title: ADR-0035 AI Uses Each Person's Own Key
created: 2026-12-06
updated: 2026-12-06
tags: [adr, decision]
status: accepted
decision: The AI tips and the chat use each person's own Gemini, OpenAI or Claude key and model; without one, a note
supersedes: ADR-0033 AI Chat On Gemini Free Allowance
superseded_by:
---

# ADR-0035 AI Uses Each Person's Own Key

> [!note] Supersedes [[ADR-0033 AI Chat On Gemini Free Allowance]]
> Recorded the same day, before anything was built: the owner moved from a shared Gemini key to
> each person's own.

## Context

On 2026-12-06 the owner first chose a chat that needs no keys, on Gemini's free allowance
([[ADR-0033 AI Chat On Gemini Free Allowance]]). While the plan was being shaped, they changed it:
"the analytics page and the chat both uses AI, it should use the user's own AI (gemini, openai, or
claude) using API key, if no provided use gemini's free AI instead or my suggestion is to add a note
to these pages instead or widgets that it needs their API key to work. they can use their own models
too if possible".

So two parts use AI: the tips on the Analytics page ([[Money Insights]]) and the chat
([[AI Chat About The Budget]]). A Claude, ChatGPT or Gemini subscription cannot be used by another
app as a key; an API key from each company's developer site can, billed per use to its owner, with a
free allowance on Gemini's.

## Options

| Option | Pros | Cons |
|---|---|---|
| Own key; without one, Payday's shared Gemini key | Works for everyone | Google may use free-tier data; a small allowance shared by all; the owner holds a key for everyone |
| Own key; without one, a note saying a key is needed | No cost and no shared key; each person's data goes only where they chose | Nothing AI for people without a key |
| Where the key lives: on each device, sent through Payday with each question | Payday never stores a key | Typed again on every device, and after every sign-out on a shared phone |
| Where the key lives: in the account, encrypted, used only by the server | Typed once, works on every device | Payday holds keys that can spend people's money, so they must be encrypted and never shown back |
| Calls made from the browser straight to the company | Payday never sees the key | Needs each company to allow it from a web page (unconfirmed for Gemini), and the strict CSP opened to three hosts |

## Decision

The owner's suggestion: **each person's own key, and without one a note.** No shared key.

- **Three companies**: Google (Gemini), OpenAI and Anthropic (Claude). The person picks one, pastes a
  key, and picks a model from the list that key can use, so "their own models" means any model
  their key reaches. A model on another service, or one the person runs themselves, would need an
  address Payday calls on their behalf; that is left out until it can be made safe.
- **The key lives in the account**, encrypted with a server secret (`AI_KEY_SECRET`), used only by
  the server, never sent back to a browser; Settings shows only its last four characters. It can be
  replaced or removed; deleting the account removes it. Recommended over a key per device because
  the people Payday is for should not have to paste a key twice.
- **Built switched off** until the owner sets `AI_KEY_SECRET`, as Google sign-in is
  ([[ADR-0028 Google Sign-In Built Switched Off]]): with no secret there is no AI anywhere.
- **Without a key**, the tips section and the chat show a short note: what the feature does, that it
  needs the person's own key, and a link to Settings › AI.
- **Each call** goes from the server with a summary of the person's own data only, never their
  email, sign-in details or anyone else's data. The model has no tools and changes nothing.
- **Nothing kept.** Payday stores and logs no question, answer or tip text.
- **The tips** are written by the person's AI from figures Payday's engine works out exactly, so the
  amounts it is given are right ([[Insights From Your Own Numbers]]).

## Consequences

- The privacy notice says that when the person uses the AI parts, their summary goes to the company
  they chose, under that company's terms for their own key.
- A breach of the database and the server secret together would expose keys; keys are encrypted at
  rest, kept out of backups and logs, and the person can remove one at any time.
- Costs fall on each person's own account; Payday adds a modest limit per person only to protect its
  own free functions.
- Revisit for a model on another service: an OpenAI-compatible address, once calls to addresses a
  person types can be limited to safe public hosts.

## Amended 2026-12-06 by the AI Providers Spike

From each company's official pages, read on 2026-12-06 ([[AI Providers Spike]], TSK-65e704). No page
showed a "last updated" date unless noted.

| | Gemini | OpenAI | Claude |
|---|---|---|---|
| Key | header `x-goog-api-key` | `Authorization: Bearer <key>` | `x-api-key` and `anthropic-version` (the overview now also documents `Authorization: Bearer`) |
| List models | `GET /v1beta/models`, `name` and `displayName`, paged by `pageToken` | `GET /v1/models`, `id` only, not paged; lists non-chat models too | `GET /v1/models`, `id` and `display_name`, paged by `after_id` |
| Answer | `POST /v1beta/models/{model}:generateContent`, `systemInstruction` and `contents`; text in `candidates[0].content.parts[].text` | `POST /v1/responses`, `instructions` and `input`; text in the `output_text` parts of `output[]` | `POST /v1/messages`, `system`, alternating `messages`, `max_tokens` required; text in `content[]` blocks of type `text` |
| Streaming | `streamGenerateContent` exists; its event format not confirmed | SSE, `response.output_text.delta` | SSE, `content_block_delta` with `text_delta` |
| Bad key / limit / out of credit | 401 / 429 / 402 (an older page says 429 `RESOURCE_EXHAUSTED` and 403: handle both) | 401 / 429 / `credit_balance_exhausted` | 401 / 429 / 402 `billing_error`, and 529 overloaded |

Sources: [Gemini API keys](https://aistudio.google.com/docs/api-key),
[Gemini models](https://aistudio.google.com/api-reference/models/list-models),
[Gemini generateContent](https://aistudio.google.com/api-reference/generate-content/generate-content),
[Gemini errors](https://aistudio.google.com/docs/api-errors),
[Gemini terms](https://aistudio.google.com/docs/terms) (effective 2026-03-23),
[OpenAI models](https://developers.openai.com/api/reference/resources/models/methods/list),
[OpenAI responses](https://developers.openai.com/api/reference/resources/responses/methods/create),
[OpenAI errors](https://developers.openai.com/api/docs/guides/error-codes),
[Claude API overview](https://platform.claude.com/docs/en/api/overview),
[Claude models](https://platform.claude.com/docs/en/api/models/list),
[Claude messages](https://platform.claude.com/docs/en/api/messages/create),
[Claude errors](https://platform.claude.com/docs/en/api/errors),
[Netlify functions limits](https://docs.netlify.com/build/functions/configuration/),
[SvelteKit adapter-netlify](https://svelte.dev/docs/kit/adapter-netlify).

What this settles:

- **Gemini keys.** Every key made in Google AI Studio since 2026-05-28 is an "auth key" (starting
  `AQ.`), sent the same way, in `x-goog-api-key`. Unrestricted older "standard" keys are refused.
  The "September 2026" date could not be found on an official page.
- **Gemini's free tier on the person's own key.** Free-tier content is used to improve Google's
  products and may be read by people; paid content is not. Settings › AI says so beside Gemini, so a
  person with a free key chooses knowingly.
- **Time.** A Netlify function may run for 60 seconds, and may stream up to 20 MB. A full answer,
  capped in length, fits; streaming is the fallback, and whether a SvelteKit route streams on
  Netlify is checked when the chat is built.
- **OpenAI's model list** carries no names and includes models that cannot chat; Settings shows the
  ids and lets the person type one.
- **No call from the browser.** Claude allows it only with a header it warns against; Gemini and
  OpenAI are unconfirmed. Calls stay on the server, as decided.
- **Encryption.** AES-256-GCM from `node:crypto`: a 32-byte key from `AI_KEY_SECRET` (base64), a
  fresh 12-byte nonce per stored key, the 16-byte tag kept with the ciphertext, and the owner's id as
  associated data, so a stored key cannot be moved to another person's row and still open.
- **Still open** (TSK-94ed1c): five questions about the fictional household asked through one
  company with a key the owner lends, each amount checked.

