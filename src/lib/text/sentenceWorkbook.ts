import { Workbook } from "exceljs";
import { sentencesContaining } from "./sentences";
import type { TermPattern } from "./match";
import { formatTermWithVariants } from "./variants";

export interface SentenceDocument {
  id: number;
  title: string;
  text: string;
}

const HEADERS = ["Term group", "Document", "Sentence", "Matched words"] as const;

const byTitle = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** A copy whose type is a plain byte array, so it can be a response body. */
function copyBytes(buffer: ArrayBuffer | Uint8Array): Uint8Array<ArrayBuffer> {
  const view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const bytes = new Uint8Array(view.byteLength);
  bytes.set(view);
  return bytes;
}

/**
 * One worksheet. Each row is a sentence where one term group appears. A term
 * group is the term and its variants. Rows stay together by term group, then
 * by document.
 */
export async function sentenceWorkbookBytes(input: {
  documents: readonly SentenceDocument[];
  terms: readonly TermPattern[];
}): Promise<Uint8Array<ArrayBuffer>> {
  const documents = [...input.documents].sort(
    (a, b) => byTitle.compare(a.title, b.title) || a.id - b.id,
  );
  const terms = [...input.terms].sort((a, b) => byTitle.compare(a.text, b.text) || a.id - b.id);
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Sentences");
  sheet.addRow([...HEADERS]);
  sheet.getRow(1).font = { bold: true };
  for (const term of terms) {
    const label = formatTermWithVariants(term.text, term.variants);
    for (const document of documents) {
      for (const sentence of sentencesContaining(document.text, [term])) {
        const row = sheet.addRow([
          label,
          document.title,
          sentence.sentence,
          sentence.matched.join("; "),
        ]);
        row.getCell(3).alignment = { wrapText: true, vertical: "top" };
      }
    }
  }
  sheet.getColumn(1).width = 32;
  sheet.getColumn(2).width = 36;
  sheet.getColumn(3).width = 88;
  sheet.getColumn(4).width = 28;
  return copyBytes(await workbook.xlsx.writeBuffer());
}
