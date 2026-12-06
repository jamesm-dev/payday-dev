---
title: BLOCKERS
created: 2026-11-01
updated: 2026-12-07
tags: [blockers, management]
status: active
---

# BLOCKERS

> [!warning] [ATT-4CB25C](#checks-only-a-person-with-real-phones-can-do) keeps Phases 1, 2, 4 and 5 in progress: their last criteria need a person and real phones. Phase 11 adds a real iPhone with no signal, and Phase 13 the Windows Hello check. [ATT-5703D8](#the-ai-spike-needs-a-working-ai-key) keeps Phase 14 from being verified.

### Checks only a person with real phones can do

- **Reference:** `ATT-4CB25C` · **Severity:** warning
- **Since:** 2026-11-01
- **Holds up:** [Private Single User Access](../.idea/epics/Private%20Single%20User%20Access.md) — TSK-D7D015, a passkey on both real phones, and the timed criteria in Phases 1, 2, 4 and 5: setup timed by someone else, a five-minute payday update, the three downloads opened on the laptop, an expense logged in under ten seconds; Phase 11's real iPhone with no signal; and Phase 13's check that Windows 10 offers the Windows Hello PIN
- **Next action:** Payday is live, so these can be done now. On 2026-11-15 adding a passkey on the owner's Windows 10 laptop (Chrome 157) failed: Chrome showed its list of where to save, and nothing reached Payday. Phase 13 asks only for this device's own PIN, fingerprint or face, so Windows 10 should offer the Windows Hello PIN: retry on the laptop once it is live. Next: add each phone's passkey on the phone itself, then time setup, a payday update and an expense.

### The AI spike needs a working AI key

- **Reference:** `ATT-5703D8` · **Severity:** warning
- **Since:** 2026-12-06
- **Holds up:** [AI Providers Spike](../.idea/epics/AI%20Providers%20Spike.md) — TSK-94ED1C, the real call, and with it Phase 14's last exit criterion; then Phase 17's [Your Own AI Key](../.idea/epics/Your%20Own%20AI%20Key.md), [Insights From Your Own Numbers](../.idea/epics/Insights%20From%20Your%20Own%20Numbers.md) and [Ask Payday Chat](../.idea/epics/Ask%20Payday%20Chat.md)
- **Next action:** The owner's Gemini key cannot be used for now. Any of the three companies will do: a Gemini key from a working Google project, or an OpenAI or Claude key. It is used from the owner's own machine, never pasted in chat or written to the repository, and only the made-up household from `pnpm seed` is sent.

### The home screen is at its 60 KB JavaScript limit

- **Reference:** `ATT-293004` · **Severity:** warning
- **Since:** 2026-12-07
- **Holds up:** Phase 15's criterion "The home screen's JavaScript stays within 60 KB" and Phase 17's chat button, which may add at most 1 KB ([Ask Payday Chat](../.idea/epics/Ask%20Payday%20Chat.md))
- **Next action:** 60.0 KB after Phase 14, about 39 KB of it Svelte and SvelteKit. Load the date picker only when "Update my balance" or "Another day" opens (about 1.5 to 2.5 KB back, to be measured) before Phase 15 adds anything to the home screen. Do not raise the limit or change how it is measured.

### Pull request #13 shows one red check

- **Reference:** `ATT-18A052` · **Severity:** warning
- **Since:** 2026-12-06
- **Holds up:** [Start With The Email](../.idea/epics/Start%20With%20The%20Email.md) — merging Phase 13, and Phase 14 after it
- **Next action:** CI ran twice on the same commit, 2c6c722: the push run passed, and the pull-request run failed one browser test, people-offline.e2e.ts on the phone, with "Frame load interrupted" (a page opened while the last was still starting). It passed locally on 2026-12-07. Re-run the failed job; if it fails again, make that test wait for start-up like the others.

## Notes

Hand-written notes below this heading are kept when `/setup` regenerates this file.
