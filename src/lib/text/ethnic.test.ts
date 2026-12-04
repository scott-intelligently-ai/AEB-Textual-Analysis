import { Workbook } from "exceljs";
import { describe, expect, it } from "vitest";
import {
  ethnicBaseRows,
  ethnicCategoryIds,
  ethnicRows,
  ethnicWorkbookBytes,
  fillRhetoricCounts,
  isEthnicTerm,
  RHETORIC_CODES,
  type RhetoricCode,
} from "./ethnic";

const categories = [
  { id: 1, name: "Ethnic Divides and Tribalism", parentId: null },
  { id: 2, name: "Northern groups", parentId: 1 },
  { id: 3, name: "Racial and Ethnic Dynamics", parentId: null },
  { id: 4, name: "Economy", parentId: null },
  { id: 5, name: "Trade", parentId: 4 },
];

describe("ethnicCategoryIds", () => {
  const ethnic = ethnicCategoryIds(categories);

  it("includes the named categories and a subcategory, and leaves the others out", () => {
    expect([...ethnic].sort()).toEqual([1, 2, 3]);
    expect(isEthnicTerm([2, 4], ethnic)).toBe(true);
    expect(isEthnicTerm([5], ethnic)).toBe(false);
    expect(isEthnicTerm([], ethnic)).toBe(false);
  });

  it("stops if categories point at each other", () => {
    expect(
      ethnicCategoryIds([
        { id: 1, name: "Loop", parentId: 2 },
        { id: 2, name: "Back", parentId: 1 },
      ]).size,
    ).toBe(0);
  });
});

describe("ethnicRows", () => {
  const documents = [
    { id: 2, title: "Speech B" },
    { id: 1, title: "Speech A" },
  ];
  const terms = [
    { id: 10, text: "tribe", variants: ["tribes"], category: "Ethnic Divides and Tribalism" },
    { id: 11, text: "nation", category: "Racial and Ethnic Dynamics; Economy" },
    { id: 12, text: "tax", category: "Economy" },
  ];

  it("sums the codes to the frequency and keeps the full category list", () => {
    const rows = ethnicRows({
      documents: [documents[1]],
      terms,
      occurrences: [
        { documentId: 1, termId: 10, score: 1, code: "EN" },
        { documentId: 1, termId: 10, score: 0, code: "EN" },
        { documentId: 1, termId: 10, score: -1, code: "NA" },
        { documentId: 1, termId: 10, score: 0, code: "U" },
        { documentId: 1, termId: 11, score: 1, code: "NU" },
      ],
    });

    expect(rows).toHaveLength(2);
    const tribe = rows.find((row) => row.term === "tribe");
    expect(tribe).toMatchObject({
      termWithVariants: "tribe / tribes",
      frequency: 4,
      category: "Ethnic Divides and Tribalism",
      valence: 0,
      document: "Speech A",
      EN: 2,
      EA: 0,
      AE: 0,
      NU: 0,
      PA: 0,
      NA: 1,
      U: 1,
    });
    expect(RHETORIC_CODES.reduce((sum, code) => sum + (tribe?.[code] ?? 0), 0)).toBe(4);
    expect(rows.find((row) => row.term === "nation")?.category).toBe(
      "Racial and Ethnic Dynamics; Economy",
    );
    expect(rows.find((row) => row.term === "tax")).toBeUndefined();
  });

  it("sorts by document title, then category, then frequency", () => {
    const rows = ethnicRows({
      documents,
      terms,
      occurrences: [
        { documentId: 1, termId: 11, score: 1, code: "NU" },
        { documentId: 1, termId: 10, score: 0, code: "NA" },
        { documentId: 1, termId: 10, score: 0, code: "NA" },
        { documentId: 2, termId: 10, score: -1, code: "AE" },
      ],
    });
    expect(rows.map((row) => [row.document, row.category, row.term, row.frequency])).toEqual([
      ["Speech A", "Ethnic Divides and Tribalism", "tribe", 2],
      ["Speech A", "Racial and Ethnic Dynamics; Economy", "nation", 1],
      ["Speech B", "Ethnic Divides and Tribalism", "tribe", 1],
    ]);
  });

  it("breaks a title tie by document id", () => {
    const rows = ethnicBaseRows({
      documents: [
        { id: 2, title: "Speech" },
        { id: 1, title: "Speech" },
      ],
      terms: [terms[0]],
      occurrences: [
        { documentId: 2, termId: 10, score: 1 },
        { documentId: 1, termId: 10, score: -1 },
      ],
    });
    expect(rows.map((row) => [row.documentId, row.valence])).toEqual([
      [1, -1],
      [2, 1],
    ]);
  });
});

describe("fillRhetoricCounts", () => {
  const rows = ethnicBaseRows({
    documents: [{ id: 1, title: "Speech A" }],
    terms: [{ id: 10, text: "tribe", category: "Ethnic Divides and Tribalism" }],
    occurrences: [
      { documentId: 1, termId: 10, score: 1 },
      { documentId: 1, termId: 10, score: 0 },
      { documentId: 1, termId: 10, score: -1 },
    ],
  });

  it("counts a shortfall as undetermined", () => {
    const filled = fillRhetoricCounts(
      rows,
      new Map([["1:10", { EN: 1, U: 0 }]]),
    );
    expect(filled[0]).toMatchObject({ frequency: 3, valence: 0, EN: 1, U: 2, NA: 0 });
    const sum = RHETORIC_CODES.reduce((total, code) => total + filled[0][code], 0);
    expect(sum).toBe(3);
  });

  it("refuses more classifications than appearances", () => {
    expect(() => fillRhetoricCounts(rows, new Map([["1:10", { EN: 4 }]]))).toThrow(/more classifications/);
  });
});

describe("ethnicWorkbookBytes", () => {
  it("writes Test 1's columns and then the seven codes", async () => {
    const rows = ethnicRows({
      documents: [{ id: 1, title: "Speech A" }],
      terms: [{ id: 10, text: "tribe", variants: ["tribes"], category: "Ethnic Divides and Tribalism" }],
      occurrences: [{ documentId: 1, termId: 10, score: 1, code: "PA" satisfies RhetoricCode }],
    });
    const workbook = new Workbook();
    await workbook.xlsx.load((await ethnicWorkbookBytes(rows)).buffer);
    const sheet = workbook.worksheets[0];
    expect(sheet.name).toBe("Ethnic");
    expect(values(sheet, 1)).toEqual([
      "Term",
      "Term with variants",
      "Frequency",
      "Category",
      "Valence",
      "Document",
      "EN",
      "EA",
      "AE",
      "NU",
      "PA",
      "NA",
      "U",
    ]);
    expect(values(sheet, 2)).toEqual([
      "tribe",
      "tribe / tribes",
      1,
      "Ethnic Divides and Tribalism",
      1,
      "Speech A",
      0,
      0,
      0,
      0,
      1,
      0,
      0,
    ]);
  });
});

function values(sheet: Workbook["worksheets"][number], rowNumber: number): unknown[] {
  const row = sheet.getRow(rowNumber);
  return Array.from({ length: 13 }, (_, index) => row.getCell(index + 1).value);
}
