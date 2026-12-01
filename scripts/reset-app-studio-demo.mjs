#!/usr/bin/env node
// One-time reset of App Studio demo data. Not reachable from the app UI.
//
// What App Studio stores, all in the profile database's `app_settings` table:
//   app_studio_tools          saved tools, active and archived (archivedAt)
//   app_studio_conversations  chat history and drafts of the creation workspace
// Nothing else belongs to App Studio. This script reads and removes only those
// records, through the App Studio API, one record at a time. It never touches
// accounts, portfolios, holdings, activities, quotes or other settings.
//
// Usage (dev server must be running):
//   node scripts/reset-app-studio-demo.mjs              preview only, changes nothing
//   node scripts/reset-app-studio-demo.mjs --export     preview + write a backup file
//   node scripts/reset-app-studio-demo.mjs --confirm    write a backup, then reset
// Options: --out <file> chooses the backup path.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const BASE = process.env.WF_API_BASE ?? "http://127.0.0.1:8088/api/v1";
const args = process.argv.slice(2);
const confirm = args.includes("--confirm");
const wantsExport = confirm || args.includes("--export");
const outIndex = args.indexOf("--out");
const known = new Set(["--confirm", "--export", "--out"]);
const unknown = args.filter((arg, i) => !known.has(arg) && args[i - 1] !== "--out");
if (unknown.length > 0 || (outIndex !== -1 && !args[outIndex + 1])) {
  console.error(`Unknown or incomplete arguments: ${unknown.join(" ") || "--out"}`);
  console.error(
    "Usage: node scripts/reset-app-studio-demo.mjs [--export | --confirm] [--out <file>]",
  );
  process.exit(2);
}

async function api(method, path) {
  const response = await fetch(`${BASE}${path}`, { method });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}: ${text}`);
  return text ? JSON.parse(text) : undefined;
}

async function readState() {
  const [tools, conversations, accounts] = await Promise.all([
    api("GET", "/app-studio/tools"),
    api("GET", "/app-studio/conversations"),
    api("GET", "/accounts"),
  ]);
  return { tools, conversations, accounts };
}

function describe({ tools, conversations }) {
  const active = tools.filter((tool) => !tool.archivedAt);
  const archived = tools.filter((tool) => tool.archivedAt);
  const toolIds = new Set(tools.map((tool) => tool.id));
  const drafts = conversations.filter((c) => !c.toolId);
  const orphaned = conversations.filter((c) => c.toolId && !toolIds.has(c.toolId));
  const messages = conversations.reduce((sum, c) => sum + c.messages.length, 0);
  const title = (c) => c.definition?.title ?? c.messages[0]?.content ?? "(empty)";

  console.log(`Server: ${BASE}`);
  console.log("Stored in the profile database, table app_settings:");
  console.log(`  app_studio_tools          ${tools.length} record(s)`);
  console.log(
    `  app_studio_conversations  ${conversations.length} record(s), ${messages} message(s)`,
  );
  console.log("");
  console.log(`Active tools (${active.length}):`);
  for (const tool of active) console.log(`  - ${tool.name}  [${tool.id}]`);
  console.log(`Archived tools (${archived.length}):`);
  for (const tool of archived)
    console.log(`  - ${tool.name}  [${tool.id}]  archived ${tool.archivedAt}`);
  console.log(`Drafts, never saved as a tool (${drafts.length}):`);
  for (const c of drafts) console.log(`  - ${title(c)}  (${c.messages.length} messages)`);
  console.log(
    `Chat history of saved tools (${conversations.length - drafts.length - orphaned.length}):`,
  );
  for (const c of conversations.filter((c) => c.toolId && toolIds.has(c.toolId))) {
    console.log(`  - ${title(c)}  (${c.messages.length} messages)`);
  }
  console.log(`Chat history whose tool no longer exists (${orphaned.length}):`);
  for (const c of orphaned) console.log(`  - ${title(c)}  (${c.messages.length} messages)`);
}

function writeBackup(state) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = resolve(
    outIndex !== -1 ? args[outIndex + 1] : `db/app-studio-backups/app-studio-${stamp}.json`,
  );
  mkdirSync(dirname(file), { recursive: true });
  const backup = {
    exportedAt: new Date().toISOString(),
    source: BASE,
    settingKeys: { app_studio_tools: state.tools, app_studio_conversations: state.conversations },
  };
  writeFileSync(file, `${JSON.stringify(backup, null, 2)}\n`, { flag: "wx" });
  console.log(`Backup written: ${file}`);
  return file;
}

async function main() {
  const before = await readState();
  describe(before);
  console.log("");
  console.log(
    `Not touched: ${before.accounts.length} account(s), their holdings and activities, and all other settings.`,
  );
  console.log("");

  if (!wantsExport) {
    console.log("Preview only. Nothing was changed.");
    console.log("Add --export to write a backup, or --confirm to back up and reset.");
    return;
  }

  writeBackup(before);
  if (!confirm) {
    console.log("Nothing was changed. Run with --confirm to reset.");
    return;
  }

  // One record at a time: each call rewrites its list on the server.
  for (const conversation of before.conversations) {
    await api("DELETE", `/app-studio/conversations/${encodeURIComponent(conversation.id)}`);
  }
  for (const tool of before.tools) {
    await api("DELETE", `/app-studio/tools/${encodeURIComponent(tool.id)}`);
  }

  const after = await readState();
  console.log("");
  console.log(
    `Removed ${before.tools.length} tool(s) and ${before.conversations.length} conversation(s).`,
  );
  console.log(
    `Remaining: ${after.tools.length} tool(s), ${after.conversations.length} conversation(s).`,
  );
  console.log(`Accounts before / after: ${before.accounts.length} / ${after.accounts.length}.`);
  if (after.tools.length > 0 || after.conversations.length > 0) {
    throw new Error("Reset incomplete: App Studio records remain. Run the preview to see them.");
  }
  if (after.accounts.length !== before.accounts.length) {
    throw new Error(
      "Account count changed during the reset. This script does not touch accounts; investigate.",
    );
  }
  console.log("App Studio is clean.");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
