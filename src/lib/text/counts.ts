import { Workbook } from "exceljs";
import { formatTermWithVariants } from "./variants";

/** A document whose text can be counted. */
export interface CountDocument {
  id: number;
  title: string;
}

/** A term from the separate count list, with its group name already written out. */
export interface CountTerm {
  id: number;
  text: string;
  variants?: readonly string[];
  /** Empty when the term is not in a group. */
  group: string;
}

/** One appearance of a count term or a variant, already attributed to that term. */
export interface CountOccurrence {
  documentId: number;
  termId: number;
}

export interface CountRow {
  term: string;
  termWithVariants: string;
  group: string;
  count: number;
  document: string;
}

const HEADERS = ["Term", "Term with variants", "Group", "Count", "Document"] as const;
const SHEET_NAME = "Counts";

/** An empty group sorts after every named one. */
function groupKey(group: string): string {
  return group.trim() ? group : "\uFFFF";
}

/**
 * One row for every count term in every document, including a count of 0 when
 * the term does not appear. Sorted by document title, then group, then count
 * from highest to lowest.
 */
export function countRows(input: {
  documents: readonly CountDocument[];
  terms: readonly CountTerm[];
  occurrences: readonly CountOccurrence[];
}): CountRow[] {
  const known = new Set(input.terms.map((term) => term.id));
  const totals = new Map<string, number>();
  for (const occurrence of input.occurrences) {
    if (!known.has(occurrence.termId)) continue;
    const key = `${occurrence.documentId}:${occurrence.termId}`;
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }

  const rows: (CountRow & { documentId: number })[] = [];
  for (const document of input.documents) {
    for (const term of input.terms) {
      const count = totals.get(`${document.id}:${term.id}`) ?? 0;
      rows.push({
        term: term.text,
        termWithVariants: formatTermWithVariants(term.text, term.variants),
        group: term.group,
        count,
        document: document.title,
        documentId: document.id,
      });
    }
  }
  rows.sort((a, b) => {
    const byDocument = a.document.localeCompare(b.document, undefined, {
      numeric: true,
      sensitivity: "base",
    });
    if (byDocument !== 0) return byDocument;
    if (a.documentId !== b.documentId) return a.documentId - b.documentId;
    const group = groupKey(a.group).localeCompare(groupKey(b.group), undefined, {
      numeric: true,
      sensitivity: "base",
    });
    if (group !== 0) return group;
    if (a.count !== b.count) return b.count - a.count;
    return a.term.localeCompare(b.term, undefined, { numeric: true, sensitivity: "base" });
  });
  return rows.map((row) => ({
    term: row.term,
    termWithVariants: row.termWithVariants,
    group: row.group,
    count: row.count,
    document: row.document,
  }));
}

/** An .xlsx file with every document's separate-list counts on one sheet. */
export async function countWorkbookBytes(rows: readonly CountRow[]): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new Workbook();
  const worksheet = workbook.addWorksheet(SHEET_NAME);
  worksheet.addRow([...HEADERS]);
  worksheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    worksheet.addRow([row.term, row.termWithVariants, row.group, row.count, row.document]);
  }
  worksheet.getColumn(1).width = 28;
  worksheet.getColumn(2).width = 48;
  worksheet.getColumn(3).width = 28;
  worksheet.getColumn(4).width = 12;
  worksheet.getColumn(5).width = 36;
  const buffer = await workbook.xlsx.writeBuffer();
  const view = new Uint8Array(buffer);
  const bytes = new Uint8Array(view.byteLength);
  bytes.set(view);
  return bytes;
}
