import { Workbook } from "exceljs";
import { describe, expect, it } from "vitest";
import { findOccurrences } from "./match";
import { countRows, countWorkbookBytes } from "./counts";

const documents = [
  { id: 2, title: "Speech B" },
  { id: 1, title: "Speech A" },
];

const terms = [
  { id: 1, text: "quota", variants: ["quotas"], group: "Limits" },
  { id: 2, text: "ceiling", group: "Limits" },
  { id: 3, text: "tax", group: "" },
];

describe("countRows", () => {
  it("counts a variant toward its term and keeps a missing term at zero", () => {
    const found = findOccurrences("A quota and two quotas.", [
      { id: 1, text: "quota", variants: ["quotas"] },
      { id: 3, text: "tax" },
    ]);
    const rows = countRows({
      documents: [{ id: 1, title: "Speech A" }],
      terms,
      occurrences: found.map((occurrence) => ({ documentId: 1, termId: occurrence.termId })),
    });
    expect(rows).toEqual([
      {
        term: "quota",
        termWithVariants: "quota / quotas",
        group: "Limits",
        count: 2,
        document: "Speech A",
      },
      {
        term: "ceiling",
        termWithVariants: "ceiling",
        group: "Limits",
        count: 0,
        document: "Speech A",
      },
      {
        term: "tax",
        termWithVariants: "tax",
        group: "",
        count: 0,
        document: "Speech A",
      },
    ]);
  });

  it("sorts by document, then group, then count from highest to lowest", () => {
    const rows = countRows({
      documents,
      terms,
      occurrences: [
        { documentId: 2, termId: 3, score: 0 },
        { documentId: 2, termId: 1, score: 0 },
        { documentId: 1, termId: 2, score: 0 },
        { documentId: 1, termId: 1, score: 0 },
        { documentId: 1, termId: 1, score: 0 },
        { documentId: 1, termId: 3, score: 0 },
        { documentId: 1, termId: 3, score: 0 },
        { documentId: 1, termId: 3, score: 0 },
      ].map(({ documentId, termId }) => ({ documentId, termId })),
    });
    expect(rows.map((row) => [row.document, row.group, row.term, row.count])).toEqual([
      ["Speech A", "Limits", "quota", 2],
      ["Speech A", "Limits", "ceiling", 1],
      ["Speech A", "", "tax", 3],
      ["Speech B", "Limits", "quota", 1],
      ["Speech B", "Limits", "ceiling", 0],
      ["Speech B", "", "tax", 1],
    ]);
  });
});

describe("countWorkbookBytes", () => {
  it("writes one sheet with the count columns", async () => {
    const rows = countRows({
      documents,
      terms,
      occurrences: [{ documentId: 1, termId: 1 }],
    });
    const workbook = new Workbook();
    await workbook.xlsx.load((await countWorkbookBytes(rows)).buffer);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Counts"]);
    const sheet = workbook.worksheets[0];
    expect(cells(sheet, 1)).toEqual(["Term", "Term with variants", "Group", "Count", "Document"]);
    expect(cells(sheet, 2)).toEqual(["quota", "quota / quotas", "Limits", 1, "Speech A"]);
  });
});

function cells(sheet: Workbook["worksheets"][number], rowNumber: number): unknown[] {
  const row = sheet.getRow(rowNumber);
  return [1, 2, 3, 4, 5].map((column) => row.getCell(column).value);
}
