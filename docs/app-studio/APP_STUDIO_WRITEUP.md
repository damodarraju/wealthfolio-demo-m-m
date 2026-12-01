# AI App Studio: technical write-up

Before a risk review, a portfolio manager asks "what happens if stocks fall
10%?", then "what about 20%?", then "which positions drive it?". Today an
analyst answers from an Excel export that is stale as soon as it is made and
rebuilt for the next review. In this prototype the analyst describes the stress
test once in chat, Wealthfolio saves it, and at the next review they open it
from Custom Tools and it runs on that day's holdings, with no rebuild and no AI
call. Every decision below follows from that second visit.

Setup and reference detail are in the [README](README.md); the click-through is
in the [demo script](DEMO.md).

## 1. Architecture and implementation

1. **Prompt.** The workspace sends the prompt, plus the current definition when
   refining, to `POST /api/v1/app-studio/generate`.
2. **OpenAI.** The server calls `gpt-4o-mini` in JSON mode at temperature 0 with
   a fixed system prompt that lists the supported parts.
3. **Validated definition.** The reply must parse into a strict definition on
   the server and again on the client. Anything else is rejected whole.
4. **Preview and auto-save.** A valid definition is saved straight away. Only
   after the server confirms the write does the chat say what changed and show
   "Saved to Custom Tools".
5. **Reopen and recalculate.** `/app-studio/<id>` reads the saved definition,
   restores the saved portfolio scope, loads current holdings and recalculates.

The model controls the tool's shape: its title, the slider's range and starting
value, and which of two views appear. It also reports any security the analyst
named. Wealthfolio computes every number and supplies every table row from its
own holdings. A saved tool is a definition, not a snapshot; no values or results
are stored with it. The preview is an ordinary React component, not generated
code in an iframe, because nothing the model returns is executed.

## 2. Reused platform capabilities

| Need                | What I reused                                                                  |
| ------------------- | ------------------------------------------------------------------------------ |
| Holdings            | `useHoldings` and the holdings list API, the same query the Holdings page uses |
| Portfolio selection | `AccountScopeSelector` and the shared account-scope store                      |
| Formatting          | `AmountDisplay` and the date formatting hooks from `@wealthfolio/ui`           |
| UI                  | The shared page, card, table, alert, menu and tooltip components               |
| Routing             | React Router, following the `goals`, `goals/new`, `goals/:goalId` pattern      |
| Persistence         | The existing settings store in the profile database, so no migration           |
| Server              | An Axum router behind the existing auth/profile middleware and error envelope  |

Three files for the walkthrough:

- [`app_studio.rs`](../../apps/server/src/api/app_studio.rs): the system prompt
  (line 159), what is sent to the model (207), validation (60), and one tool per
  conversation (460).
- [`run-turn.ts`](../../apps/frontend/src/pages/app-studio/lib/run-turn.ts): one
  chat turn from generation to confirmed save (line 145).
- [`stress-calc.ts`](../../apps/frontend/src/pages/app-studio/lib/stress-calc.ts):
  the whole calculation (line 52).

## 3. Assumptions and trade-offs

| Option            | When it fits                         | What it costs                                         |
| ----------------- | ------------------------------------ | ----------------------------------------------------- |
| Excel template    | A one-off question; full flexibility | Manual export every time; stale data; rebuilt by hand |
| Fixed widget      | Every user asks the same question    | Engineering time per variant; analysts wait           |
| Chat-only preview | Exploring once                       | Gone when the chat ends; a model call every time      |
| Saved tool        | A recurring, analyst-specific job    | A deliberately small vocabulary to keep it safe       |

Persistence came first in the 4.5 hours because it is what separates this from a
chat demo. Tim's requirement is the return visit, so I chose one calculation
that saves, reopens and stays correct over several that do not.

The equity-shock calculation assumes one uniform percentage decline applied to
holdings Wealthfolio classifies as equities, with cash and everything else held
constant. A fund counts as 100% equity. Values are in the base currency, and
there is no correlation, currency or time dimension.

## 4. Prototype limitations

- **Supported:** one calculation (equity shock), one control (a shock slider),
  two views (loss summary, breakdown by holding).
- **Placeholders, marked in the UI:** voice input, "Connect another source", and
  Duplicate.
- **Deferred:** rename, revision history, sharing, deleting from the UI (tools
  are archived instead), and saving a slider move on its own; it is saved with
  the next refinement.
- **Not built:** the desktop build (web mode only) and translations (text is
  English only).
- **Single user in practice:** see the concurrency note in section 7.

## 5. Reliability and security

- **Validation.** Unknown fields, unsupported calculations or views, repeated
  views, out-of-range slider values and labels containing markup or script
  syntax are rejected on the server and again on the client, and on every save.
  Labels render as text.
- **Failed saves and retries.** If generation, validation or the save fails,
  nothing is applied: the last saved version stays on screen, no success is
  shown, and a Retry button repeats the step. A retried or repeated create
  updates the same tool rather than adding a second one.
- **Holdings.** Rows come only from the holdings query for the selected scope;
  the definition has no field for rows. A security the analyst names is checked
  against that portfolio, and "not held" changes nothing.
- **What goes to OpenAI.** The fixed system prompt, the analyst's prompt text,
  and the current definition. The generate endpoint rejects any other field, so
  holdings, balances and account identifiers cannot be attached. Anything the
  analyst types into the prompt is sent.
- **API key.** Read on the server from a git-ignored local file. It is not in
  the frontend, the diff, the logs or the built bundle; I checked each.

How this was verified:

- **Automated, stubbed model:** 54 frontend and 30 server tests on a synthetic
  portfolio. They cover invented holdings, slider preservation, invalid model
  output, failed saves, duplicate creates, and a prompt asking for the key.
- **Live, by hand in the UI:** create and auto-save; refine on the same tool;
  reopen after a server restart with no model call; a price change from 60 to 70
  moving the saved tool from €1,000 / €120 to €1,060 / €132 at a 20% shock.
- **Gaps:** no repeatable live-model eval, no end-to-end browser test, and no
  test of concurrent writes. One live call took about 32 seconds against a usual
  2–3. This is a prototype, not a security-reviewed system.

## 6. Improvements with more time

In order of analyst value:

1. **A repeatable live-model eval.** A prompt wording change once altered what
   the scripted demo produced, and only a manual run caught it.
2. **"Why this number" per row:** the classification and as-of date behind each
   value, which is what an analyst is asked to defend in the review.
3. **Per-asset-class shocks and a second calculation** (currency or rates),
   added as validated parts, never as free-form code.
4. **Duplicate and rename,** so a tool can be varied without starting over.

Before expanding scope I would ask analysts three things. Is the per-holding
table enough evidence for the review? Should a tool stay pinned to one portfolio
or follow the current selection? Do they trust auto-save, or want an explicit
save?

## 7. Production evolution

| Prototype limitation                                                                                                        | Production change                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| All tools, and all conversations, are each one JSON value rewritten on every save                                           | A table per record, with a migration, so a save touches one row                                                      |
| Two overlapping saves can drop one, and two tabs can overwrite each other's edit (found by code inspection, not reproduced) | Row-level writes in a transaction, plus a version on each tool so a stale save is refused                            |
| The demo runs with authentication off; tools belong to the profile, not a user                                              | Per-user ownership checked on every route, with explicit sharing                                                     |
| No limit on model calls                                                                                                     | Per-user rate limits and a spend cap on the generate route                                                           |
| Request logs show only route and latency; failures are invisible                                                            | Metrics for validation rejects, save failures and model latency, with alerts                                         |
| Model behaviour is checked by hand                                                                                          | A scheduled live eval on fixed prompts, run before any prompt or model change                                        |
| One hard-coded provider and model                                                                                           | Route through the existing AI provider service, which already handles keys and other providers (I have not wired it) |
