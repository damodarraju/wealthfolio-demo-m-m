import { profileFetch } from "@/features/profiles/session";

import { z } from "zod";

import {
  isPlainLabel,
  studioAppDefinitionSchema,
  type StudioAppDefinition,
} from "./definition-schema";

const requestedHoldingsSchema = z.array(z.string().max(60).refine(isPlainLabel)).max(10);

/**
 * Calls the server-side generator (`POST /api/v1/app-studio/generate`). The
 * OpenAI key lives on the server; this client only ships the prompt and, when
 * refining, the current definition. The response is re-validated with zod so
 * the preview renders only definitions the UI supports.
 *
 * Prototype note: wired for web mode (`pnpm dev:web`), where every adapter
 * call goes through the same HTTP API.
 */

export type GenerateOutcome =
  | {
      status: "ok";
      definition: StudioAppDefinition;
      /**
       * Securities the analyst named, as plain text. Never rendered as rows:
       * the caller checks them against the selected portfolio's holdings.
       */
      requestedHoldings: string[];
    }
  | { status: "unsupported"; message: string };

export class GenerateError extends Error {}

export async function generateDefinition(
  prompt: string,
  currentDefinition: StudioAppDefinition | null,
): Promise<GenerateOutcome> {
  const response = await profileFetch("/api/v1/app-studio/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, currentDefinition }),
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // keep the status-based message
    }
    throw new GenerateError(message);
  }

  const body = (await response.json()) as
    | { status: "ok"; definition: unknown; requestedHoldings?: unknown }
    | { status: "unsupported"; message: string };

  if (body.status === "unsupported") {
    return { status: "unsupported", message: String(body.message) };
  }

  const parsed = studioAppDefinitionSchema.safeParse(body.definition);
  if (!parsed.success) {
    throw new GenerateError(
      "The generated app used components this preview does not support. Please retry.",
    );
  }
  // Required: a response without it must not pass as "no security was named".
  const requested = requestedHoldingsSchema.safeParse(body.requestedHoldings);
  if (!requested.success) {
    throw new GenerateError("The response named holdings in an unsupported form. Please retry.");
  }
  return { status: "ok", definition: parsed.data, requestedHoldings: requested.data };
}
