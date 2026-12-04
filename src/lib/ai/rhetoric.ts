import { choice } from "@typesafe-ai/sdk";
import type { Span } from "../text/documents";
import { RHETORIC, RHETORIC_CODES, type RhetoricCode } from "../text/ethnic";
import { askJev, type JevRequest } from "./jev";
import { mapLimit } from "./models";
import { markPassage, planToneRequests, TONE_SETTLED_AT, type PlanOptions } from "./tone";

const CRITERIA = Object.fromEntries(RHETORIC.map((item) => [item.code, item.definition]));
const CODES = new Set<string>(RHETORIC_CODES);

/**
 * Question keys are not shown to Jev. The number matches the mark in the passage,
 * and backticks name state fields.
 */
export function rhetoricInstructions(n: number, hasPurpose: boolean): string {
  const purpose = hasPurpose ? " The purpose of the analysis is in `purpose`." : "";
  return `In \`passage\`, what rhetorical use does the author make of ethnicity with the term marked <term n="${n}">? Judge that one marked place from the surrounding sentences. The usual meaning of the word is not the use.${purpose}`;
}

/** The winning code when it is settled. Anything else is undetermined. */
export function settledRhetoric(answer: unknown): RhetoricCode {
  if (!answer || typeof answer !== "object") return "U";
  const { choice: selected, probabilities } = answer as {
    choice?: unknown;
    probabilities?: unknown;
  };
  if (typeof selected !== "string" || !CODES.has(selected)) return "U";
  if (!probabilities || typeof probabilities !== "object") return "U";
  const probability = (probabilities as Record<string, unknown>)[selected];
  if (typeof probability !== "number" || probability < TONE_SETTLED_AT) return "U";
  return selected as RhetoricCode;
}

export interface ClassifyRhetoricArgs {
  text: string;
  targets: Span[];
  purpose?: string;
  plan?: Partial<PlanOptions>;
  /** Test seam. The default sends the request to Jev. */
  ask?: (request: JevRequest) => Promise<Record<string, unknown>>;
}

/** One code per target, in the same order. A failed call throws. */
export async function classifyRhetoric({
  text,
  targets,
  purpose,
  plan,
  ask = askJev,
}: ClassifyRhetoricArgs): Promise<RhetoricCode[]> {
  if (targets.length === 0) return [];
  const purposeText = purpose?.trim() ?? "";
  const hasPurpose = purposeText.length > 0;
  const requests = planToneRequests(text, targets, plan);
  const batches = await mapLimit(requests, 4, async (request) => {
    const questions: JevRequest["questions"] = {};
    request.targets.forEach((_, index) => {
      const n = index + 1;
      questions[`occurrence_${n}`] = choice(rhetoricInstructions(n, hasPurpose), CRITERIA);
    });
    const state: Record<string, string> = { passage: markPassage(text, request) };
    if (hasPurpose) state.purpose = purposeText;
    const answers = await ask({ state, questions });
    return request.targets.map((_, index) => settledRhetoric(answers[`occurrence_${index + 1}`]));
  });
  return batches.flat();
}
