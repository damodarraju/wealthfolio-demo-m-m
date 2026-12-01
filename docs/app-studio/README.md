# AI App Studio (prototype)

Create a small analytical tool through chat, save it in Wealthfolio, and reopen
it later without chat: it recalculates from your current holdings each time.
First use case: **portfolio stress testing** — "What happens if stocks fall
10%?"

## Run the demo locally

From a fresh checkout to a working demo. The steps were run end to end on
2026-12-01, on macOS, in a clean copy of the repository with an empty database.
Commands are for macOS or Linux; Windows was not tested (use WSL).

When you are done here: the [demo script](DEMO.md) is the full click-through,
and the [technical write-up](APP_STUDIO_WRITEUP.md) explains what was built and
why.

### Before you start

| You need           | Version                                             | Check             |
| ------------------ | --------------------------------------------------- | ----------------- |
| Node.js            | `24.22.2` (from `.node-version`)                    | `node --version`  |
| pnpm               | `10.34.9` (from `packageManager` in `package.json`) | `pnpm --version`  |
| Rust, via `rustup` | `1.99.1` (from `rust-toolchain.toml`)               | `rustc --version` |
| `openssl`, `curl`  | any                                                 | `openssl version` |
| An OpenAI API key  | your own                                            |                   |

- The test run used Node `22.14.0`, which also worked; the pinned version is the
  safe choice.
- This demo runs the web server only. It does not build the desktop app.
- Allow about 6 GB of disk for the first build (17 GB if you also run the Rust
  tests) and a few minutes for the first compile.

### 1. Get the code

```bash
git clone https://github.com/damodarraju/wealthfolio-demo-m-m.git
cd wealthfolio-demo-m-m
git checkout REPLACE_WITH_PROTOTYPE_BRANCH
```

> `REPLACE_WITH_PROTOTYPE_BRANCH` is a placeholder: the prototype branch had not
> been pushed when this was written. Ask for the branch name.

### 2. Install dependencies

```bash
pnpm install --frozen-lockfile
```

### 3. Create the two environment files

```bash
cp .env.web.example .env.web
cp .env.task.example .env.task
KEY=$(openssl rand -base64 32) && sed -i.bak "s|^WF_SECRET_KEY=.*|WF_SECRET_KEY=$KEY|" .env.web && rm .env.web.bak
```

Then open `.env.task` in an editor and paste your OpenAI key after
`OPEN_AI_KEY=`. Both files are git-ignored; never commit them.

- The third command fills in the existing `WF_SECRET_KEY=` line. Do not add a
  second `WF_SECRET_KEY` line at the end of the file: the first one wins.
- Leave `WF_AUTH_PASSWORD_HASH=` empty. With a password set, the seed script in
  step 5 fails with `GET /settings -> 401`.
- `OPEN_AI_KEY` is read only by the server and never reaches the browser. It is
  needed to create or refine a tool, not to open a saved one.

### 4. Terminal 1: start Wealthfolio

```bash
pnpm dev:web
```

Leave this terminal running. The first start compiles the Rust server; until it
finishes you will see `http proxy error … ECONNREFUSED 127.0.0.1:8088`, which is
normal. The API is ready when this line appears:

```text
Listening on 127.0.0.1:8088
```

You can also check from another terminal; it prints `ok` when ready:

```bash
curl http://127.0.0.1:8088/api/v1/readyz
```

### 5. Terminal 2: load the demo portfolio

Open a second terminal in the same repository folder:

```bash
node scripts/seed-stress-demo.mjs
```

Expected output ends with:

```text
Done. Select "Stress Demo (EUR)" in App Studio: €600 equities + €400 cash = €1000.
```

It creates the account **Stress Demo (EUR)**: €600 in two equities (DEMOEQ1
€360, DEMOEQ2 €240) and €400 cash. Running it again does nothing.

### 6. Browser: create a tool

1. Open `http://localhost:1420`.
2. On a new database Wealthfolio shows its welcome screens first. Press
   **Continue** three times, then **Get Started**. You land on Settings →
   Accounts.
3. Click **App Studio** in the left sidebar (the wand icon), then **New tool**.
4. In the selector at the top right, choose **Stress Demo (EUR)**.
5. Type **What happens if stocks fall 10%?** and press Enter.

Expected within a few seconds: a reply starting "Built …", the note "Saved to
Custom Tools", and three cards:

| Current portfolio value | Estimated loss | Projected portfolio value |
| ----------------------- | -------------- | ------------------------- |
| €1,000                  | €60            | €940                      |

(Number formatting follows your locale, for example `€1,000.00` or
`1.000,00 €`.)

### 7. Slider, restart, reopen

1. Drag the slider to 20%. The cards change at once to loss €120, projected
   €880. **This alone is not saved.**
2. In terminal 1 press Ctrl+C, then run `pnpm dev:web` again and wait for
   `Listening on 127.0.0.1:8088`.
3. Reload the browser, open **App Studio** and press **Open** on "Portfolio
   Stress Test" (the name the AI chose; yours may differ). The tool opens on its
   own page with no chat box, on Stress Demo (EUR), **at 10% with a €60 loss**.
4. To save a different slider position, press **Refine**, drag the slider to
   20%, and send **Add a breakdown by holding**. The reply says "Added a
   breakdown by holding. Your slider position is unchanged." A refinement saves
   the tool together with the slider position at that moment, so from now on it
   reopens at 20% with the table, including after a restart.

### 8. Check that a saved tool uses current holdings

1. Go to **Activities** → **Add Activities** → **Add Transaction** →
   **Deposit**. The account is already Stress Demo (EUR). Enter amount `100` and
   press **Add Deposit**.
2. Open the saved tool again from **App Studio**.

Expected with the slider at 20%: current value **€1,100**, loss still **€120**
(cash is not shocked), projected **€980**, and the cash row at €500. No AI call
is made; only the saved settings were stored, not the numbers.

### How it works

The AI turns the chat request into settings; Wealthfolio validates and saves
those settings, then runs the calculation on current holdings.

| Step                              | Start reading here                                                                                                                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat screen and one chat turn     | [`app-studio-workspace-page.tsx`](../../apps/frontend/src/pages/app-studio/app-studio-workspace-page.tsx), [`run-turn.ts`](../../apps/frontend/src/pages/app-studio/lib/run-turn.ts) (`runTurn`)   |
| Request to the AI and its prompt  | [`app_studio.rs`](../../apps/server/src/api/app_studio.rs) (`SYSTEM_PROMPT`, `build_model_request`, `generate_with`)                                                                               |
| Validating the settings           | [`app_studio.rs`](../../apps/server/src/api/app_studio.rs) (`validate`), [`definition-schema.ts`](../../apps/frontend/src/pages/app-studio/lib/definition-schema.ts)                               |
| Saving                            | [`app_studio.rs`](../../apps/server/src/api/app_studio.rs) (`upsert_tool`), [`tools-client.ts`](../../apps/frontend/src/pages/app-studio/lib/tools-client.ts)                                      |
| Reopening a saved tool            | [`app-studio-tool-page.tsx`](../../apps/frontend/src/pages/app-studio/app-studio-tool-page.tsx)                                                                                                    |
| The calculation and what is drawn | [`stress-calc.ts`](../../apps/frontend/src/pages/app-studio/lib/stress-calc.ts) (`runEquityShock`), [`stress-preview.tsx`](../../apps/frontend/src/pages/app-studio/components/stress-preview.tsx) |

### Run the tests

No key and no network needed; the AI is stubbed and the portfolio is synthetic.

```bash
pnpm --filter frontend exec vitest run src/pages/app-studio
cargo test --locked -p wealthfolio-server app_studio
```

Expected: 54 frontend tests and 30 server tests pass.

### If something goes wrong

| Symptom                                      | Cause and fix                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Seed script prints `GET /settings -> 401`    | `WF_AUTH_PASSWORD_HASH` is set in `.env.web`. Clear it and restart terminal 1                                |
| Seed script cannot connect                   | The API is not ready yet. Wait for `Listening on 127.0.0.1:8088`                                             |
| Chat reply says "OpenAI key not configured"  | `OPEN_AI_KEY` is missing in `.env.task`. Add it and restart terminal 1                                       |
| Every page redirects to `/onboarding`        | Finish the welcome screens (step 6.2)                                                                        |
| No "App Studio" text in the sidebar          | The sidebar shows icons only: it is the wand icon. On a narrow window it is under the four-dot **More** menu |
| A reply takes much longer than a few seconds | The AI provider is slow. The limit is 40 seconds; then use **Retry**                                         |

## User story

As a portfolio analyst preparing for a risk review, I want to estimate how a
stock-market decline could affect my portfolio and see which holdings contribute
most to the loss, so I can answer follow-up questions during the review.

## Pages

| Route                               | Page                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `/app-studio`                       | **Custom tools**: saved tools, drafts, and **New tool**                    |
| `/app-studio/new?conversation=<id>` | Creation workspace: chat history, composer, live preview; saves on its own |
| `/app-studio/:toolId`               | One saved tool: name, scope, slider, results. No chat, no list             |

## Demo prompts

| Step             | Prompt / action                                           | Expected                                                                                            |
| ---------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Create           | “Build a tool that shows what happens if stocks fall 10%” | Slider at 10%, loss €60, projected €940, summary only (no table)                                    |
| Explore          | Move the slider to 20%                                    | Loss €120, projected €880 — instant, no model call                                                  |
| Refine           | “Add a breakdown by holding”                              | Table appears (DEMOEQ1 −€72, DEMOEQ2 −€48, cash unchanged); slider stays at 20%                     |
| Unsupported      | “Add a Monte Carlo simulation”                            | Clear "not supported" message; preview unchanged                                                    |
| Saved            | Nothing to press                                          | After the first build: “Saved to Custom Tools” and an **Open tool** link; you stay in the workspace |
| Not held         | “add breakdown for nvidia”                                | “nvidia” is not held in “Stress Demo (EUR)”, so nothing was changed                                 |
| Open             | Press **Open tool**                                       | The tool's own page, `/app-studio/<id>`                                                             |
| Back             | Press **Back to Custom Tools**                            | The list shows the new tool                                                                         |
| Restart          | Stop and rerun `pnpm dev:web`, reload the tool URL        | Tool name, scope Stress Demo (EUR), slider at 20%, loss €120, breakdown table. No model call        |
| History          | Tool page → **Refine**                                    | The workspace opens with the prompts and responses that built the tool                              |
| Current holdings | Add a holding or change a quote, reopen the tool          | Figures follow the holdings; only the definition is stored                                          |

## What is reused from Wealthfolio

- **Holdings data path**: `useHoldings` → `POST /api/v1/holdings/list/query`,
  the same query the Holdings page uses, including base-currency conversion.
- **Classification**: `holdingType` (cash vs security),
  `instrument.instrumentType` (`EQUITY`), and `AssetKind.INVESTMENT` as the
  manual-asset fallback — the same fields the Holdings page groups by.
- **Scope selection**: `AccountScopeSelector` + `useAccountScopeStore`
  (portfolio/account picker shared with Holdings, Insights, …).
- **Formatting**: `AmountDisplay` from `@wealthfolio/ui` (locale- and
  currency-aware).
- **UI kit**: `Page`, `Card`, `Table`, `Alert`, `Button`, `Textarea`, `Spinner`.
- **Server conventions**: a self-contained Axum router module
  (`apps/server/src/api/app_studio.rs`) merged in `api.rs` behind the existing
  auth/profile middleware; errors use the standard `ApiError` envelope.

## Architecture

```
prompt ──▶ POST /api/v1/app-studio/generate  (server)
             │  system prompt = supported components + data field names
             │  + current definition when refining
             ▼
           OpenAI chat completions (OPEN_AI_KEY, JSON mode, temperature 0)
             │
             ▼
           serde-validated StudioAppDefinition ──▶ client re-validates (zod)
                                                      │
holdings (real, local) ──▶ deterministic equityShock ─┴─▶ live preview
```

- The **model decides** the definition: title, control bounds, initial shock,
  and which views render. The app renders only what the validated definition
  says.
- The **calculation is deterministic and local**: shock × equity market value,
  other assets constant. Holdings values never leave Wealthfolio; the model sees
  only field _names_.
- The **live slider value is UI state**, separate from the definition, so a view
  refinement preserves the analyst's current scenario.

### Saved tools

```
auto-save ──▶ POST /api/v1/app-studio/tools ──▶ settings key `app_studio_tools`
                (definition re-validated)        (profile SQLite database)

/app-studio/<id>  ──▶ GET /api/v1/app-studio/tools ──▶ zod re-validation
                        │
current holdings (useHoldings, saved scope) ──▶ equityShock ──▶ preview
```

- A saved tool is the **definition plus the account scope and the slider
  position at save time**. No holdings values or results are stored, so every
  open recalculates from current holdings.
- Tools are stored as one JSON value under the existing settings store, in the
  profile database. They survive restarts and need no schema migration.
- There is no Save button. The first valid generation in a conversation creates
  the tool; every later successful refinement updates the same tool. The
  workspace shows “Saved to Custom Tools” and **Open tool** only after the
  server confirmed the write.
- Creation is idempotent per conversation: the tool records the conversation
  that created it, and a create repeated for that conversation updates the
  existing tool. A retry, a double submit or a lost response cannot add a
  duplicate. A new conversation gets a new tool id.
- If generation, validation or the save fails, nothing is applied: the preview
  keeps showing the last saved version, the reply says what failed, and a
  **Retry** / **Retry saving** button repeats the step. Retrying a save does not
  call the model again.
- Opening a tool makes **no model call** and works without `OPEN_AI_KEY`. The
  tool page has no chat; **Refine** opens the tool's conversation in the
  workspace.
- Old `/app-studio?tool=<id>` links redirect to `/app-studio/<id>`.
- The scope is saved because Wealthfolio's scope selection is session-only and
  resets to All Accounts on relaunch.

### Archive

- **Archive** (a tool's **⋮** menu, in the list or on its page) sets
  `archivedAt` on the existing record through
  `PUT /api/v1/app-studio/tools/<id>/archive`. Nothing else on the record
  changes, so the definition, scope and conversation are kept.
- Custom Tools shows **Active** and **Archived** (`/app-studio?view=archived`).
  Archived rows offer **Restore**, which clears the timestamp.
- An archived tool's URL still opens: the page states that it is archived, shows
  its results from current holdings, and offers **Restore**. Refine is hidden,
  and the server refuses changes to an archived tool until it is restored.
- The app has no delete. Records are removed only by the reset script below.

### Resetting demo data

App Studio stores exactly two values, both in the profile database's
`app_settings` table: `app_studio_tools` (saved tools, active and archived) and
`app_studio_conversations` (chat history and drafts). The reset is a script, not
a UI action, and touches only those records, one at a time, through the App
Studio API. Accounts, holdings, activities and all other settings are left
alone.

```
node scripts/reset-app-studio-demo.mjs             # preview: what would be cleared
node scripts/reset-app-studio-demo.mjs --export    # preview + JSON backup
node scripts/reset-app-studio-demo.mjs --confirm   # backup, then reset
```

The dev server must be running. Backups go to `db/app-studio-backups/`
(gitignored) unless `--out <file>` is given. A backup is a JSON export of both
values; there is no import command.

### Chat history

```
prompt / response ──▶ PUT /api/v1/app-studio/conversations/<id>
                        ──▶ settings key `app_studio_conversations`
workspace open    ──▶ GET /api/v1/app-studio/conversations
```

- A conversation holds its messages in order, the latest draft definition, the
  slider position, the scope, and the id of the tool it was saved as. The
  workspace URL carries the conversation id, so separate drafts never share
  history.
- It uses the same settings store as saved tools: no migration, survives
  navigation, reload, and restart. The AI Assistant's thread storage was not
  reused because those threads belong to the assistant's agent and thread list.
- The model returns a definition, not prose. A confirmation is written only
  after the save succeeded, from the difference between the previously saved
  definition and the one the server stored, plus what happened to the slider. It
  says “Your slider position is unchanged” only when the value is the same
  before and after. “Not supported” replies are the model's own message, shown
  as plain text.
- History is display only: it is never sent back to the model, and a saved tool
  renders from its own definition whether or not its conversation exists.
- The 20 most recently updated conversations are kept.

### Grounding in holdings

- Every row of the breakdown, with its symbol, name and values, comes from the
  holdings query for the selected scope (`useHoldings`). A view in the
  definition is only `{ "kind": "holdingsBreakdown" }`: there is no field for
  rows, securities or amounts, and both validators reject unknown fields.
- The model also returns `requestedHoldings`: the securities the analyst named,
  as text. The workspace checks each against the selected scope's holdings (by
  symbol, or by a match in the instrument name). If one is not held, nothing is
  changed or saved and the reply says it is not held there; an empty portfolio
  says it has no holdings.
- If a named security is held, the table is added and the reply notes that it
  lists every holding: a view cannot be limited to one security.
- A security appears in a table only if the scope in effect holds it. With **All
  Accounts** selected (the default after a reload) that includes every account.

## Trade-offs

- **Direct OpenAI call with a fixed model (`gpt-4o-mini`)** instead of
  Wealthfolio's multi-provider AI stack: smallest integration for a 4.5-hour
  window; the existing `crates/ai` provider registry is the obvious next step.
- **One calculation, one control, two views**: a closed vocabulary makes
  validation airtight and the demo reliable; breadth comes later.
- **Saved tools live in a settings value**, not their own table: no migration
  and enough for a handful of tools (capped at 50). Revision history, cloning,
  and sharing are deferred.
- **Web mode only**: the desktop (Tauri) build would need an equivalent command;
  web mode is what runs in this environment.

## Limitations

- Equity detection uses `instrumentType === "EQUITY"` with an
  `AssetKind.INVESTMENT` fallback; mixed ETFs are treated as 100% equity.
- A refinement replaces the whole definition (the model is instructed to make
  minimal edits; the server cannot diff-check).
- No streaming; generation typically takes 1–3 s.
- Saved tools are reachable from the Custom tools list and by URL only; they are
  not listed in the sidebar. There is no rename.
- Placeholders, marked "Coming soon" and not functional: **Duplicate** in a
  tool's action menu, the **Voice input** button, and “Connect another source”
  under **Add data source**.
- A slider move is stored with the next successful refinement, not on its own. A
  tool created at 10% and dragged to 20% reopens at 10%; after a refinement made
  with the slider at 20% it reopens at 20%.
- Whether the analyst named a security is decided by the model
  (`requestedHoldings`); whether it is held is decided locally. A name the model
  fails to report is not checked.
- A tool whose saved account was deleted opens with an empty-holdings message.
  Picking another scope on the tool page shows results for it, but the tool
  keeps its saved scope until it is refined with the new one selected.

## Reliability & security

- `OPEN_AI_KEY` is read on the server only, never logged or returned. OpenAI
  error bodies and parse errors are not forwarded to the client.
- The request to OpenAI holds the fixed system prompt (the supported schema),
  the analyst's prompt, and the current definition when refining. The function
  that builds it has no access to holdings, balances, account ids or the key,
  and the generate endpoint rejects any request field besides `prompt` and
  `currentDefinition`.
- The definition is validated at the backend boundary and again on the client:
  only the `equityShock` calculation, one shock slider and the two views are
  allowed; unknown fields, repeated views, out-of-range or non-finite slider
  values are rejected, as are labels containing markup, template syntax, control
  characters or script URLs. The same validation runs on every save.
- Labels from the model (title, refusal message, named securities) are rendered
  as text.
- Unsupported requests, including requests to reveal the key or raw portfolio
  data, return a structured `unsupported` outcome.
- Prompt length is capped (2000 chars); request timeout 40 s.

## Evals

All run without the network or API credits: the model is a stub and holdings are
synthetic (`lib/eval-fixtures.ts`, a portfolio with no NVIDIA).

```
pnpm --filter frontend exec vitest run src/pages/app-studio
cargo test --locked -p wealthfolio-server app_studio
```

| Area                | Where                                                                                       | What is asserted                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Holdings grounding  | `lib/run-turn.test.ts`, `components/stress-preview.test.tsx`, `lib/generate-client.test.ts` | A request for NVIDIA changes and saves nothing; the table lists only actual holdings; a payload with an invented NVIDIA row is rejected by both validators and ignored by the renderer |
| Refinement          | `lib/run-turn.test.ts`, `app-studio-pages.test.tsx`                                         | Adding the table keeps the live slider value and reports only that change; an invalid response or failed save keeps the last saved tool and shows no success                           |
| Persistence         | `app_studio.rs` tests, `app-studio-pages.test.tsx`                                          | A generation saves once, a refinement updates the same id, a repeated create adds nothing, a reopened tool follows current holdings with no model call                                 |
| Definition boundary | `app_studio.rs` tests                                                                       | Unknown fields, unsupported controls, calculations and views, invalid slider values and executable content are rejected                                                                |
| Data boundary       | `app_studio.rs` tests                                                                       | The model request holds only schema, prompt and current definition; the generate request cannot carry portfolio data; a prompt asking for the key or raw data cannot get either        |

## How it could evolve

- Clone a saved tool as the starting point for a new one, add revision history,
  and list saved tools in the sidebar (the addon runtime already supports
  dynamic routes).
- Extend the definition vocabulary: multiple controls (per-asset-class shocks),
  more views (chart over shock range), more calculations (FX shock, rate shock)
  — each added as a validated component, never free-form code.
- Route generation through `crates/ai`'s provider service for provider choice
  and streaming.
- Classification-aware shocks using Wealthfolio taxonomies (e.g. shock only
  "North America equities").
