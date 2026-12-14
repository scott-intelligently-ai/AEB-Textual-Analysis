import { describe, expect, it } from "vitest";
import { Workbook } from "exceljs";
import { sentenceWorkbookBytes } from "./sentenceWorkbook";
import { sentencesContaining, sentencesOf, termsForSelection } from "./sentences";

describe("sentencesOf", () => {
  it("keeps abbreviations and initials inside the sentence", () => {
    expect(sentencesOf("Mr. Smith saw the U.S. flag. He waved.").map((sentence) => sentence.text)).toEqual([
      "Mr. Smith saw the U.S. flag.",
      "He waved.",
    ]);
  });

  it("splits questions, exclamations, and paragraphs", () => {
    expect(sentencesOf('He asked "Why?"\n\nShe said no! Then she left.').map((sentence) => sentence.text)).toEqual([
      'He asked "Why?"',
      "She said no!",
      "Then she left.",
    ]);
  });

  it("keeps a paragraph without a closing mark as one sentence", () => {
    expect(sentencesOf("Peace now\n\nWar later.").map((sentence) => sentence.text)).toEqual([
      "Peace now",
      "War later.",
    ]);
  });
});

describe("sentencesContaining", () => {
  it("lists a sentence once, with every selected term found in it", () => {
    const found = sentencesContaining("The wars ended. Taxes rose after the war.", [
      { id: 1, text: "war", variants: ["wars"] },
      { id: 2, text: "tax", variants: ["taxes"] },
    ]);
    expect(found).toEqual([
      { sentence: "The wars ended.", terms: ["war"], matched: ["wars"] },
      { sentence: "Taxes rose after the war.", terms: ["tax", "war"], matched: ["Taxes", "war"] },
    ]);
  });
});

describe("termsForSelection", () => {
  const terms = [
    { id: 1, equivalenceId: 10, categoryIds: [2] },
    { id: 2, equivalenceId: 10, categoryIds: [3] },
    { id: 3, equivalenceId: null, categoryIds: [1] },
    { id: 4, equivalenceId: null, categoryIds: [] },
  ];
  const categories = [
    { id: 1, parentId: null },
    { id: 2, parentId: 1 },
    { id: 3, parentId: null },
  ];

  it("includes a category, its subcategories, a group, and a single term", () => {
    expect(
      termsForSelection({
        terms,
        categories,
        termIds: [4],
        groupIds: [],
        categoryIds: [1],
      }),
    ).toEqual([1, 3, 4]);
    expect(
      termsForSelection({
        terms,
        categories,
        termIds: [],
        groupIds: [10],
        categoryIds: [],
      }),
    ).toEqual([1, 2]);
    expect(
      termsForSelection({
        terms,
        categories,
        termIds: [1],
        groupIds: [10],
        categoryIds: [3],
      }),
    ).toEqual([1, 2]);
  });
});

describe("sentenceWorkbookBytes", () => {
  it("lists each term group's matches, kept together, then by document", async () => {
    const bytes = await sentenceWorkbookBytes({
      documents: [
        { id: 2, title: "Speech B", text: "We want peace." },
        { id: 1, title: "Speech A", text: "The wars ended. Later, peace." },
        { id: 3, title: "Speech C", text: "Nothing here about it." },
      ],
      terms: [
        { id: 1, text: "war", variants: ["wars"] },
        { id: 2, text: "peace" },
      ],
    });
    const workbook = new Workbook();
    await workbook.xlsx.load(bytes.buffer);
    const sheet = workbook.getWorksheet("Sentences");
    expect(values(sheet, 1)).toEqual(["Term group", "Document", "Sentence", "Matched words"]);
    expect(values(sheet, 2)).toEqual(["peace", "Speech A", "Later, peace.", "peace"]);
    expect(values(sheet, 3)).toEqual(["peace", "Speech B", "We want peace.", "peace"]);
    expect(values(sheet, 4)).toEqual(["war / wars", "Speech A", "The wars ended.", "wars"]);
    expect(sheet?.rowCount).toBe(4);
  });
});

function values(sheet: Workbook["worksheets"][number] | undefined, rowNumber: number): unknown[] {
  const row = sheet?.getRow(rowNumber);
  return [1, 2, 3, 4].map((column) => row?.getCell(column).value);
}
