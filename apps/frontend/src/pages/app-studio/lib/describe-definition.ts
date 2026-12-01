import type { StudioAppDefinition, StudioView } from "./definition-schema";

const VIEW_NAMES: Record<StudioView["kind"], string> = {
  summary: "the loss summary",
  holdingsBreakdown: "a breakdown by holding",
};

function viewList(kinds: StudioView["kind"][]): string {
  return kinds.map((kind) => VIEW_NAMES[kind]).join(" and ");
}

function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

export interface SliderOutcome {
  /** Live slider value before the turn; null when there was no tool yet. */
  before: number | null;
  /** Slider value stored with the saved tool. */
  after: number;
}

/**
 * The assistant's confirmation for a turn that was applied and saved. It is
 * built only from the difference between the previously saved definition and
 * the one the server stored, plus what actually happened to the slider, so it
 * cannot claim a change that was not made.
 */
export function describeApplied(
  previous: StudioAppDefinition | null,
  saved: StudioAppDefinition,
  slider: SliderOutcome,
): string {
  const savedKinds = saved.views.map((view) => view.kind);
  const { control } = saved;

  if (!previous) {
    return (
      `Built “${saved.title}”. It starts at a ${slider.after}% equity decline ` +
      `(slider ${control.minPercent}–${control.maxPercent}%) and shows ${viewList(savedKinds)}.`
    );
  }

  const previousKinds = previous.views.map((view) => view.kind);
  const added = savedKinds.filter((kind) => !previousKinds.includes(kind));
  const removed = previousKinds.filter((kind) => !savedKinds.includes(kind));
  const changes: string[] = [];
  if (added.length > 0) changes.push(sentence(`added ${viewList(added)}`));
  if (removed.length > 0) changes.push(sentence(`removed ${viewList(removed)}`));
  if (saved.title !== previous.title) changes.push(sentence(`renamed from “${previous.title}”`));
  if (
    control.minPercent !== previous.control.minPercent ||
    control.maxPercent !== previous.control.maxPercent ||
    control.stepPercent !== previous.control.stepPercent
  ) {
    changes.push(
      sentence(
        `the slider now runs ${control.minPercent}–${control.maxPercent}% in steps of ${control.stepPercent}`,
      ),
    );
  }

  const sliderMoved = slider.before !== null && slider.before !== slider.after;
  if (sliderMoved) changes.push(sentence(`the slider is now at ${slider.after}%`));

  if (changes.length === 0) return `No change was needed to “${saved.title}”.`;
  const sliderNote = sliderMoved ? "" : " Your slider position is unchanged.";
  return `Updated “${saved.title}”. ${changes.join(" ")}${sliderNote}`;
}
