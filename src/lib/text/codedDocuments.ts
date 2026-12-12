import { Document, Packer, Paragraph, TextRun } from "docx";
import { zipSync } from "fflate";
import { Workbook } from "exceljs";

/** A term, already named with its equivalence group. An empty group name means the term stands alone. */
export interface CodedTerm {
  id: number;
  text: string;
  groupName: string;
}

export interface CodedGroup {
  number: number;
  /** The equivalence name, or the term itself when the term is not in a group. */
  name: string;
  termIds: number[];
}

export interface CodedDocumentInput {
  id: number;
  title: string;
  text: string;
}

/** One match already placed in the document text, with the tone score to encode. */
export interface CodedOccurrence {
  documentId: number;
  termId: number;
  start: number;
  end: number;
  score: number;
}

export interface ToneCounts {
  positive: number;
  zero: number;
  negative: number;
}

export type ToneLetter = "P" | "Z" | "N";

const CODE = /<([PZN])(\d+)>/g;

const COUNT_HEADERS = [
  "Group",
  "Name",
  "Positive in text",
  "Zero in text",
  "Negative in text",
  "Positive in application",
  "Zero in application",
  "Negative in application",
] as const;

/** Positive scores use P, negative scores use N, and zero uses Z. */
export function toneLetter(score: number): ToneLetter {
  if (score > 0) return "P";
  if (score < 0) return "N";
  return "Z";
}

export function inlineCode(letter: ToneLetter, groupNumber: number): string {
  return `<${letter}${groupNumber}>`;
}

/**
 * Numbers equivalence groups first, by name, then each term that is not in a
 * group. Every term in a group shares that group's number.
 */
export function assignGroupNumbers(terms: readonly CodedTerm[]): {
  groups: CodedGroup[];
  byTerm: Map<number, number>;
} {
  const grouped = new Map<string, { name: string; termIds: number[] }>();
  const alone: CodedTerm[] = [];
  for (const term of terms) {
    const name = term.groupName.trim();
    if (!name) {
      alone.push(term);
      continue;
    }
    const key = name.toLocaleLowerCase();
    const existing = grouped.get(key);
    if (existing) existing.termIds.push(term.id);
    else grouped.set(key, { name, termIds: [term.id] });
  }
  const named = [...grouped.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
  );
  const singles = [...alone].sort(
    (a, b) => a.text.localeCompare(b.text, undefined, { numeric: true, sensitivity: "base" }) || a.id - b.id,
  );
  const groups: CodedGroup[] = [];
  const byTerm = new Map<number, number>();
  let number = 1;
  for (const group of named) {
    groups.push({ number, name: group.name, termIds: group.termIds });
    for (const id of group.termIds) byTerm.set(id, number);
    number += 1;
  }
  for (const term of singles) {
    groups.push({ number, name: term.text, termIds: [term.id] });
    byTerm.set(term.id, number);
    number += 1;
  }
  return { groups, byTerm };
}

/** Inserts each code immediately after its match. Marks are applied from the end of the text. */
export function insertCodes(text: string, marks: readonly { end: number; code: string }[]): string {
  const ordered = [...marks].sort((a, b) => b.end - a.end || b.code.localeCompare(a.code));
  let out = text;
  for (const mark of ordered) {
    out = `${out.slice(0, mark.end)}${mark.code}${out.slice(mark.end)}`;
  }
  return out;
}

/** The document name on its own first paragraph, then the coded body. */
export function titledText(title: string, body: string): string {
  const heading = `TITLE: ${title}`;
  const rest = body.trim();
  return rest ? `${heading}\n\n${rest}` : heading;
}

/** One entry per paragraph. Blank lines separate paragraphs. */
export function paragraphsOf(text: string): string[] {
  return text.split(/\n\n+/).filter((paragraph) => paragraph.length > 0);
}

export function emptyCounts(): ToneCounts {
  return { positive: 0, zero: 0, negative: 0 };
}

function addLetter(counts: ToneCounts, letter: string): void {
  if (letter === "P") counts.positive += 1;
  else if (letter === "N") counts.negative += 1;
  else if (letter === "Z") counts.zero += 1;
}

/** Counts `<P#>`, `<Z#>`, and `<N#>` codes already written into the text. */
export function countCodes(text: string): Map<number, ToneCounts> {
  const totals = new Map<number, ToneCounts>();
  for (const match of text.matchAll(CODE)) {
    const number = Number(match[2]);
    const counts = totals.get(number) ?? emptyCounts();
    addLetter(counts, match[1]);
    totals.set(number, counts);
  }
  return totals;
}

export function totalCount(counts: ToneCounts): number {
  return counts.positive + counts.zero + counts.negative;
}

export interface CodedCountRow {
  number: number;
  name: string;
  text: ToneCounts;
  application: ToneCounts;
}

export function countRowsFor(
  groups: readonly CodedGroup[],
  fromText: ReadonlyMap<number, ToneCounts>,
  fromApplication: ReadonlyMap<number, ToneCounts>,
): { counts: CodedCountRow[]; noneZero: CodedCountRow[] } {
  const counts = groups.map((group) => ({
    number: group.number,
    name: group.name,
    text: fromText.get(group.number) ?? emptyCounts(),
    application: fromApplication.get(group.number) ?? emptyCounts(),
  }));
  return {
    counts,
    noneZero: counts.filter((row) => totalCount(row.text) > 0 || totalCount(row.application) > 0),
  };
}

function fileStem(title: string, id: number): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return cleaned || `document ${id}`;
}

/** A unique file name for each document, safe to store in a zip. */
export function fileStems(documents: readonly { id: number; title: string }[]): Map<number, string> {
  const used = new Map<string, number>();
  const stems = new Map<number, string>();
  for (const document of documents) {
    const stem = fileStem(document.title, document.id);
    const key = stem.toLocaleLowerCase();
    const seen = used.get(key) ?? 0;
    used.set(key, seen + 1);
    stems.set(document.id, seen === 0 ? stem : `${stem} (${document.id})`);
  }
  return stems;
}

function copyBytes(buffer: ArrayBuffer | Uint8Array): Uint8Array<ArrayBuffer> {
  const view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const bytes = new Uint8Array(view.byteLength);
  bytes.set(view);
  return bytes;
}

function wordParagraph(text: string): Paragraph {
  const lines = text.split("\n");
  return new Paragraph({
    children: lines.flatMap((line, index) => {
      const run = new TextRun({ text: line });
      return index === 0 ? [run] : [new TextRun({ break: 1 }), run];
    }),
  });
}

/** Word paragraphs with a blank paragraph between each one. */
function wordParagraphs(paragraphs: readonly string[]): Paragraph[] {
  const content = paragraphs.length > 0 ? paragraphs : [""];
  const children: Paragraph[] = [];
  for (const [index, paragraph] of content.entries()) {
    if (index > 0) children.push(new Paragraph({}));
    children.push(wordParagraph(paragraph));
  }
  return children;
}

export async function wordBytes(paragraphs: readonly string[]): Promise<Uint8Array<ArrayBuffer>> {
  const doc = new Document({
    sections: [{ children: wordParagraphs(paragraphs) }],
  });
  return copyBytes(await Packer.toBuffer(doc));
}

function addCountSheet(workbook: Workbook, name: string, rows: readonly CodedCountRow[]): void {
  const sheet = workbook.addWorksheet(name);
  sheet.addRow([...COUNT_HEADERS]);
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow([
      row.number,
      row.name,
      row.text.positive,
      row.text.zero,
      row.text.negative,
      row.application.positive,
      row.application.zero,
      row.application.negative,
    ]);
  }
  sheet.getColumn(1).width = 12;
  sheet.getColumn(2).width = 36;
  for (let column = 3; column <= 8; column += 1) sheet.getColumn(column).width = 26;
}

export async function workbookBytes(input: {
  paragraphs: readonly string[];
  counts: readonly CodedCountRow[];
  noneZero: readonly CodedCountRow[];
}): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new Workbook();
  const text = workbook.addWorksheet("Text");
  for (const paragraph of input.paragraphs) {
    const row = text.addRow([paragraph]);
    row.getCell(1).alignment = { wrapText: true, vertical: "top" };
  }
  text.getColumn(1).width = 120;
  addCountSheet(workbook, "Counts", input.counts);
  addCountSheet(workbook, "None Zero Counts", input.noneZero);
  return copyBytes(await workbook.xlsx.writeBuffer());
}

export interface CodedFile {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** Plain text, Word, and Excel for every document, using one shared group numbering. */
export async function codedFiles(input: {
  documents: readonly CodedDocumentInput[];
  terms: readonly CodedTerm[];
  occurrences: readonly CodedOccurrence[];
}): Promise<CodedFile[]> {
  const { groups, byTerm } = assignGroupNumbers(input.terms);
  const stems = fileStems(input.documents);
  const byDocument = new Map<number, CodedOccurrence[]>();
  for (const occurrence of input.occurrences) {
    const list = byDocument.get(occurrence.documentId) ?? [];
    list.push(occurrence);
    byDocument.set(occurrence.documentId, list);
  }
  const files: CodedFile[] = [];
  for (const document of input.documents) {
    const marks = (byDocument.get(document.id) ?? []).flatMap((occurrence) => {
      const number = byTerm.get(occurrence.termId);
      if (number === undefined) return [];
      return [{ end: occurrence.end, code: inlineCode(toneLetter(occurrence.score), number) }];
    });
    const coded = titledText(document.title, insertCodes(document.text, marks));
    const paragraphs = paragraphsOf(coded);
    const text = paragraphs.join("\n\n");
    const fromText = countCodes(text);
    const fromApplication = new Map<number, ToneCounts>();
    for (const occurrence of byDocument.get(document.id) ?? []) {
      const number = byTerm.get(occurrence.termId);
      if (number === undefined) continue;
      const counts = fromApplication.get(number) ?? emptyCounts();
      addLetter(counts, toneLetter(occurrence.score));
      fromApplication.set(number, counts);
    }
    const { counts, noneZero } = countRowsFor(groups, fromText, fromApplication);
    const stem = stems.get(document.id) ?? fileStem(document.title, document.id);
    const workbook = await workbookBytes({ paragraphs, counts, noneZero });
    const word = await wordBytes(paragraphs);
    files.push(
      { name: `${stem}.txt`, bytes: copyBytes(new TextEncoder().encode(text)) },
      { name: `${stem}.docx`, bytes: word },
      { name: `${stem}.xlsx`, bytes: workbook },
    );
  }
  return files;
}

/** A zip of the plain text, Word, and Excel file for each document. */
export async function codedZipBytes(input: {
  documents: readonly CodedDocumentInput[];
  terms: readonly CodedTerm[];
  occurrences: readonly CodedOccurrence[];
}): Promise<Uint8Array<ArrayBuffer>> {
  const files = await codedFiles(input);
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) entries[file.name] = file.bytes;
  return copyBytes(zipSync(entries));
}
