import { Workbook } from "exceljs";
import type { NamedCategory } from "./categories";
import type { ValenceDocument, ValenceOccurrence, ValenceRow, ValenceTerm } from "./valence";
import { formatTermWithVariants } from "./variants";

/** Categories whose appearances Ethnic Test classifies. */
export const ETHNIC_CATEGORY_NAMES = [
  "Ethnic Divides and Tribalism",
  "Racial and Ethnic Dynamics",
] as const;

export const RHETORIC_CODES = ["EN", "EA", "AE", "NU", "PA", "NA", "U"] as const;
export type RhetoricCode = (typeof RHETORIC_CODES)[number];

/** The code, and the description Jev uses to choose it. */
export const RHETORIC: readonly { code: RhetoricCode; definition: string }[] = [
  {
    code: "EN",
    definition:
      "Ethnonationalist. Promotes political mobilization, authority, or collective interests based on ethnicity.",
  },
  {
    code: "EA",
    definition:
      "Ethnic accommodation. Recognizes or advocates accommodation of particular ethnic groups.",
  },
  {
    code: "AE",
    definition:
      "Anti-ethnonationalist. Opposes tribalism or ethnically based political division.",
  },
  {
    code: "NU",
    definition: "National unity. Invokes ethnicity to promote a broader national identity.",
  },
  {
    code: "PA",
    definition: "Pan-African unity. Invokes ethnicity to promote broader African solidarity.",
  },
  {
    code: "NA",
    definition:
      "No Relevant Appeal. Descriptive references or other rhetoric unrelated to the preceding classifications.",
  },
  {
    code: "U",
    definition: "Undetermined. Insufficient evidence to determine rhetorical purpose.",
  },
];

export function emptyRhetoricCounts(): Record<RhetoricCode, number> {
  return { EN: 0, EA: 0, AE: 0, NU: 0, PA: 0, NA: 0, U: 0 };
}

/** The named categories and any subcategory under them. */
export function ethnicCategoryIds(categories: readonly NamedCategory[]): Set<number> {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const names = new Set<string>(ETHNIC_CATEGORY_NAMES);
  const ethnic = (id: number, seen = new Set<number>()): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    const category = byId.get(id);
    if (!category) return false;
    if (names.has(category.name)) return true;
    return category.parentId !== null && ethnic(category.parentId, seen);
  };
  const ids = new Set<number>();
  for (const category of categories) {
    if (ethnic(category.id)) ids.add(category.id);
  }
  return ids;
}

export function isEthnicTerm(categoryIds: readonly number[], ethnicIds: ReadonlySet<number>): boolean {
  return categoryIds.some((id) => ethnicIds.has(id));
}

/** One Test 1 row, plus a count for each rhetorical code. The counts add up to frequency. */
export interface EthnicRow extends ValenceRow {
  EN: number;
  EA: number;
  AE: number;
  NU: number;
  PA: number;
  NA: number;
  U: number;
}

export interface EthnicOccurrence {
  documentId: number;
  termId: number;
  /** +1 for a positive tone, 0 for neutral, −1 for negative. */
  score: number;
  code: RhetoricCode;
}

const HEADERS = [
  "Term",
  "Term with variants",
  "Frequency",
  "Category",
  "Valence",
  "Document",
  ...RHETORIC_CODES,
] as const;

/** Empty categories sort after every named one. */
function categoryKey(category: string): string {
  return category.trim() ? category : "\uFFFF";
}

function compareRows(a: EthnicRow & { documentId: number }, b: EthnicRow & { documentId: number }): number {
  const byDocument = a.document.localeCompare(b.document, undefined, {
    numeric: true,
    sensitivity: "base",
  });
  if (byDocument !== 0) return byDocument;
  if (a.documentId !== b.documentId) return a.documentId - b.documentId;
  const category = categoryKey(a.category).localeCompare(categoryKey(b.category), undefined, {
    numeric: true,
    sensitivity: "base",
  });
  if (category !== 0) return category;
  if (a.frequency !== b.frequency) return b.frequency - a.frequency;
  return a.term.localeCompare(b.term, undefined, { numeric: true, sensitivity: "base" });
}

/** A sheet row that still knows which document and term it came from. */
export interface EthnicKeyedRow extends EthnicRow {
  documentId: number;
  termId: number;
}

/**
 * One row per term that appears, with the code counts still empty. Sorted like
 * the Test 1 sheet: document title, then category, then frequency from highest
 * to lowest.
 */
export function ethnicBaseRows(input: {
  documents: readonly ValenceDocument[];
  terms: readonly ValenceTerm[];
  occurrences: readonly ValenceOccurrence[];
}): EthnicKeyedRow[] {
  const known = new Map(input.terms.map((term) => [term.id, term]));
  const totals = new Map<string, { frequency: number; valence: number }>();
  for (const occurrence of input.occurrences) {
    if (!known.has(occurrence.termId)) continue;
    const key = `${occurrence.documentId}:${occurrence.termId}`;
    const current = totals.get(key) ?? { frequency: 0, valence: 0 };
    current.frequency += 1;
    current.valence += occurrence.score;
    totals.set(key, current);
  }

  const rows: EthnicKeyedRow[] = [];
  for (const document of input.documents) {
    for (const term of input.terms) {
      const total = totals.get(`${document.id}:${term.id}`);
      if (!total || total.frequency <= 0) continue;
      rows.push({
        term: term.text,
        termWithVariants: formatTermWithVariants(term.text, term.variants),
        frequency: total.frequency,
        category: term.category,
        valence: total.valence,
        document: document.title,
        documentId: document.id,
        termId: term.id,
        ...emptyRhetoricCounts(),
      });
    }
  }
  rows.sort(compareRows);
  return rows;
}

/**
 * One row per ethnic term that appears in a document. Sorted like the Test 1
 * sheet: document title, then category, then frequency from highest to lowest.
 * Appearances with no settled code count as U.
 */
export function ethnicRows(input: {
  documents: readonly ValenceDocument[];
  terms: readonly ValenceTerm[];
  occurrences: readonly EthnicOccurrence[];
}): EthnicRow[] {
  const known = new Map(input.terms.map((term) => [term.id, term]));
  const totals = new Map<string, { frequency: number; valence: number; counts: Record<RhetoricCode, number> }>();
  for (const occurrence of input.occurrences) {
    if (!known.has(occurrence.termId)) continue;
    const key = `${occurrence.documentId}:${occurrence.termId}`;
    const current = totals.get(key) ?? {
      frequency: 0,
      valence: 0,
      counts: emptyRhetoricCounts(),
    };
    current.frequency += 1;
    current.valence += occurrence.score;
    current.counts[occurrence.code] += 1;
    totals.set(key, current);
  }

  const rows: EthnicKeyedRow[] = [];
  for (const document of input.documents) {
    for (const term of input.terms) {
      const total = totals.get(`${document.id}:${term.id}`);
      if (!total || total.frequency <= 0) continue;
      rows.push({
        term: term.text,
        termWithVariants: formatTermWithVariants(term.text, term.variants),
        frequency: total.frequency,
        category: term.category,
        valence: total.valence,
        document: document.title,
        documentId: document.id,
        termId: term.id,
        ...total.counts,
      });
    }
  }
  rows.sort(compareRows);
  return rows.map(sheetRow);
}

/** Puts classified counts onto rows. A shortfall is U. More counts than appearances is refused. */
export function fillRhetoricCounts(
  rows: readonly EthnicKeyedRow[],
  counts: ReadonlyMap<string, Partial<Record<RhetoricCode, number>>>,
): EthnicRow[] {
  return rows.map((row) => {
    const provided = counts.get(`${row.documentId}:${row.termId}`) ?? {};
    const filled = emptyRhetoricCounts();
    for (const code of RHETORIC_CODES) filled[code] = provided[code] ?? 0;
    const sum = RHETORIC_CODES.reduce((total, code) => total + filled[code], 0);
    if (sum > row.frequency) {
      throw new Error(`"${row.term}" in "${row.document}" has more classifications than appearances.`);
    }
    filled.U += row.frequency - sum;
    return { ...sheetRow(row), ...filled };
  });
}

function sheetRow(row: EthnicKeyedRow): EthnicRow {
  return {
    term: row.term,
    termWithVariants: row.termWithVariants,
    frequency: row.frequency,
    category: row.category,
    valence: row.valence,
    document: row.document,
    EN: row.EN,
    EA: row.EA,
    AE: row.AE,
    NU: row.NU,
    PA: row.PA,
    NA: row.NA,
    U: row.U,
  };
}

/** An .xlsx file with one sheet, in the same shape as Test 1 plus the code counts. */
export async function ethnicWorkbookBytes(rows: readonly EthnicRow[]): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new Workbook();
  const worksheet = workbook.addWorksheet("Ethnic");
  worksheet.addRow([...HEADERS]);
  worksheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    worksheet.addRow([
      row.term,
      row.termWithVariants,
      row.frequency,
      row.category,
      row.valence,
      row.document,
      ...RHETORIC_CODES.map((code) => row[code]),
    ]);
  }
  worksheet.getColumn(1).width = 28;
  worksheet.getColumn(2).width = 48;
  worksheet.getColumn(3).width = 12;
  worksheet.getColumn(4).width = 36;
  worksheet.getColumn(5).width = 12;
  worksheet.getColumn(6).width = 36;
  for (let column = 7; column <= HEADERS.length; column += 1) worksheet.getColumn(column).width = 8;
  return copyBytes(await workbook.xlsx.writeBuffer());
}

/** A copy whose type is a plain byte array, so it can be a response body. */
function copyBytes(source: ArrayBuffer): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(source.byteLength);
  bytes.set(new Uint8Array(source));
  return bytes;
}
