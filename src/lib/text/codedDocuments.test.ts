import { unzipSync, strFromU8 } from "fflate";
import { Workbook } from "exceljs";
import { describe, expect, it } from "vitest";
import { findOccurrences } from "./match";
import {
  assignGroupNumbers,
  codedZipBytes,
  countCodes,
  inlineCode,
  insertCodes,
  paragraphsOf,
  titledText,
  toneLetter,
} from "./codedDocuments";

const terms = [
  { id: 2, text: "conflict", groupName: "Limits" },
  { id: 1, text: "war", groupName: "Limits" },
  { id: 3, text: "tax", groupName: "" },
];

describe("assignGroupNumbers", () => {
  it("gives every term in a group the same number, then numbers terms that stand alone", () => {
    const { groups, byTerm } = assignGroupNumbers(terms);
    expect(groups.map((group) => [group.number, group.name])).toEqual([
      [1, "Limits"],
      [2, "tax"],
    ]);
    expect(byTerm.get(1)).toBe(1);
    expect(byTerm.get(2)).toBe(1);
    expect(byTerm.get(3)).toBe(2);
  });
});

describe("inline codes", () => {
  it("writes the tone letter and the group number after the matched word", () => {
    expect(toneLetter(1)).toBe("P");
    expect(toneLetter(0)).toBe("Z");
    expect(toneLetter(-1)).toBe("N");
    const found = findOccurrences("The wars ended.", [{ id: 1, text: "war", variants: ["wars"] }]);
    const coded = insertCodes(
      "The wars ended.",
      found.map((occurrence) => ({ end: occurrence.end, code: inlineCode("N", 1) })),
    );
    expect(coded).toBe("The wars<N1> ended.");
    expect(titledText("Speech A", coded)).toBe("TITLE: Speech A\n\nThe wars<N1> ended.");
    expect(paragraphsOf(titledText("Speech A", "One.\n\nTwo."))).toEqual([
      "TITLE: Speech A",
      "One.",
      "Two.",
    ]);
  });
});

describe("codedZipBytes", () => {
  it("packs text, Word, and Excel, and counts codes in the text separately from the application", async () => {
    const body = "The wars ended.\n\nA later <P1> remains.";
    const found = findOccurrences(body, [
      { id: 1, text: "war", variants: ["wars"] },
      { id: 3, text: "tax" },
    ]);
    const zip = await codedZipBytes({
      documents: [{ id: 10, title: "Speech A", text: body }],
      terms,
      occurrences: found.map((occurrence) => ({
        documentId: 10,
        termId: occurrence.termId,
        start: occurrence.start,
        end: occurrence.end,
        score: occurrence.termId === 1 ? -1 : 0,
      })),
    });
    const unpacked = unzipSync(zip);
    expect(Object.keys(unpacked).sort()).toEqual(["Speech A.docx", "Speech A.txt", "Speech A.xlsx"]);
    const text = strFromU8(unpacked["Speech A.txt"]);
    expect(text).toBe("TITLE: Speech A\n\nThe wars<N1> ended.\n\nA later <P1> remains.");
    expect(countCodes(text).get(1)).toEqual({ positive: 1, zero: 0, negative: 1 });

    const xml = strFromU8(unzipSync(unpacked["Speech A.docx"])["word/document.xml"]);
    expect(wordParagraphTexts(xml)).toEqual([
      "TITLE: Speech A",
      "",
      "The wars<N1> ended.",
      "",
      "A later <P1> remains.",
    ]);

    const workbook = new Workbook();
    await workbook.xlsx.load(unpacked["Speech A.xlsx"].buffer);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Text", "Counts", "None Zero Counts"]);
    const sheet = workbook.getWorksheet("Text");
    expect(sheet?.rowCount).toBe(3);
    expect(sheet?.getCell("A1").value).toBe("TITLE: Speech A");
    expect(sheet?.getCell("A2").value).toBe("The wars<N1> ended.");
    expect(sheet?.getCell("A3").value).toBe("A later <P1> remains.");

    const counts = workbook.getWorksheet("Counts");
    expect(row(counts, 1)).toEqual([
      "Group",
      "Name",
      "Positive in text",
      "Zero in text",
      "Negative in text",
      "Positive in application",
      "Zero in application",
      "Negative in application",
    ]);
    expect(row(counts, 2)).toEqual([1, "Limits", 1, 0, 1, 0, 0, 1]);
    expect(row(counts, 3)).toEqual([2, "tax", 0, 0, 0, 0, 0, 0]);
    const present = workbook.getWorksheet("None Zero Counts");
    expect(present?.rowCount).toBe(2);
    expect(row(present, 2)).toEqual([1, "Limits", 1, 0, 1, 0, 0, 1]);
  });
});

function wordParagraphTexts(xml: string): string[] {
  return [...xml.matchAll(/<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g)].map((match) => {
    const inner = match[1] ?? "";
    return [...inner.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
      .map((text) => text[1].replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"))
      .join("");
  });
}

function row(sheet: Workbook["worksheets"][number] | undefined, rowNumber: number): unknown[] {
  const cells = sheet?.getRow(rowNumber);
  return [1, 2, 3, 4, 5, 6, 7, 8].map((column) => cells?.getCell(column).value);
}
