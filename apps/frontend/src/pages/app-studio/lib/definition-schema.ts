import { z } from "zod";

/**
 * Validated App Studio definition. Mirrors `apps/server/src/api/app_studio.rs`:
 * the server validates the model output, and the client re-validates before
 * rendering so only known components reach the preview.
 */

/**
 * A view is only a request to render. It has no field for rows, securities or
 * values: those always come from the selected portfolio's holdings. Objects are
 * strict, so a payload carrying anything else fails validation as a whole.
 */
export const studioViewSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("summary") }),
  z.strictObject({ kind: z.literal("holdingsBreakdown") }),
]);

/** Plain text only: labels are rendered as text and never interpreted. */
export function isPlainLabel(value: string): boolean {
  if (value.trim().length === 0) return false;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f || "<>{}`".includes(char)) return false;
  }
  return !/(javascript|data|vbscript):/i.test(value);
}

export const shockControlSchema = z
  .strictObject({
    initialPercent: z.number().min(0).max(100),
    minPercent: z.number().min(0).max(100),
    maxPercent: z.number().min(0).max(100),
    stepPercent: z.number().positive(),
  })
  .refine((c) => c.minPercent < c.maxPercent, { message: "min must be below max" })
  .refine((c) => c.stepPercent <= c.maxPercent - c.minPercent, {
    message: "step must fit inside the range",
  })
  .refine((c) => c.initialPercent >= c.minPercent && c.initialPercent <= c.maxPercent, {
    message: "initial shock must be within bounds",
  });

export const studioAppDefinitionSchema = z.strictObject({
  version: z.literal(1),
  title: z.string().min(1).max(120).refine(isPlainLabel, { message: "title must be plain text" }),
  calculation: z.literal("equityShock"),
  control: shockControlSchema,
  views: z
    .array(studioViewSchema)
    .min(1)
    .max(2)
    .refine((views) => new Set(views.map((view) => view.kind)).size === views.length, {
      message: "a view may appear only once",
    }),
});

export type StudioView = z.infer<typeof studioViewSchema>;
export type ShockControl = z.infer<typeof shockControlSchema>;
export type StudioAppDefinition = z.infer<typeof studioAppDefinitionSchema>;

/** Sample definition used before the first model call and in tests. */
export const SAMPLE_DEFINITION: StudioAppDefinition = {
  version: 1,
  title: "Equity stress test",
  calculation: "equityShock",
  control: { initialPercent: 10, minPercent: 0, maxPercent: 50, stepPercent: 1 },
  views: [{ kind: "summary" }],
};
