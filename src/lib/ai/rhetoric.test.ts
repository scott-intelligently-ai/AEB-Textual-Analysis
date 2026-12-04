import { describe, expect, it } from "vitest";
import { RHETORIC } from "../text/ethnic";
import type { JevRequest } from "./jev";
import { classifyRhetoric, rhetoricInstructions, settledRhetoric } from "./rhetoric";
import { TONE_SETTLED_AT } from "./tone";

function answer(choice: string, probability: number) {
  return {
    type: "choice",
    choice,
    confidence: probability,
    probabilities: { EN: 0, EA: 0, AE: 0, NU: 0, PA: 0, NA: 0, U: 0, [choice]: probability },
  };
}

describe("settledRhetoric", () => {
  it("keeps a code at the threshold and treats anything weaker as undetermined", () => {
    expect(TONE_SETTLED_AT).toBe(0.7);
    expect(settledRhetoric(answer("EN", 0.7))).toBe("EN");
    expect(settledRhetoric(answer("PA", 0.91))).toBe("PA");
    expect(settledRhetoric(answer("NA", 0.699))).toBe("U");
    expect(settledRhetoric(answer("U", 0.8))).toBe("U");
    expect(settledRhetoric(answer("Positive", 0.99))).toBe("U");
    expect(settledRhetoric(undefined)).toBe("U");
    expect(settledRhetoric({ choice: "EN" })).toBe("U");
  });
});

describe("classifyRhetoric", () => {
  const text = "The tribe must rule. The nation holds together.";
  const targets = [
    { start: text.indexOf("tribe"), end: text.indexOf("tribe") + "tribe".length },
    { start: text.indexOf("nation"), end: text.indexOf("nation") + "nation".length },
  ];

  it("asks one choice per appearance and counts a missing answer as undetermined", async () => {
    const seen: JevRequest[] = [];
    const result = await classifyRhetoric({
      text,
      targets,
      purpose: " Ethnic appeals ",
      ask: async (request) => {
        seen.push(request);
        return { occurrence_1: answer("EN", 0.82) };
      },
    });

    expect(seen).toHaveLength(1);
    expect(seen[0].state.passage).toContain('<term n="1">tribe</term>');
    expect(seen[0].state.passage).toContain('<term n="2">nation</term>');
    expect(seen[0].state.purpose).toBe("Ethnic appeals");
    expect(seen[0].questions.occurrence_1).toMatchObject({
      type: "choice",
      instructions: rhetoricInstructions(1, true),
      criteria: Object.fromEntries(RHETORIC.map((item) => [item.code, item.definition])),
    });
    expect(RHETORIC.map((item) => item.definition)).toEqual([
      "Ethnonationalist. Promotes political mobilization, authority, or collective interests based on ethnicity.",
      "Ethnic accommodation. Recognizes or advocates accommodation of particular ethnic groups.",
      "Anti-ethnonationalist. Opposes tribalism or ethnically based political division.",
      "National unity. Invokes ethnicity to promote a broader national identity.",
      "Pan-African unity. Invokes ethnicity to promote broader African solidarity.",
      "No Relevant Appeal. Descriptive references or other rhetoric unrelated to the preceding classifications.",
      "Undetermined. Insufficient evidence to determine rhetorical purpose.",
    ]);
    expect(result).toEqual(["EN", "U"]);
  });

  it("does not mention a purpose that was not given", async () => {
    let instructions = "";
    await classifyRhetoric({
      text,
      targets: [targets[0]],
      ask: async (request) => {
        instructions = String(request.questions.occurrence_1.instructions);
        expect(request.state.purpose).toBeUndefined();
        return { occurrence_1: answer("NA", 0.9) };
      },
    });
    expect(instructions).toBe(rhetoricInstructions(1, false));
    expect(instructions).not.toContain("`purpose`");
  });

  it("does not call Jev when there is nothing to judge", async () => {
    const ask = async () => {
      throw new Error("should not be called");
    };
    await expect(classifyRhetoric({ text, targets: [], ask })).resolves.toEqual([]);
  });

  it("lets a failed call throw instead of inventing an answer", async () => {
    await expect(
      classifyRhetoric({
        text,
        targets,
        ask: async () => {
          throw new Error("Jev is down");
        },
      }),
    ).rejects.toThrow(/Jev is down/);
  });
});
