import { inArray } from "drizzle-orm";
import { getDb, schema } from "../db";
import { codedZipBytes, type CodedOccurrence } from "../lib/text/codedDocuments";
import { findOccurrences, spanKey } from "../lib/text/match";
import { getDocumentRows } from "./documents";
import { listEquivalences } from "./taxonomy";
import { listTerms, termPatterns } from "./terms";
import { listTones } from "./tones";

/**
 * A zip of plain text, Word, and Excel for each document. `limit` keeps the
 * first documents in title order. Omit it to include the whole library.
 */
export async function codedDocumentsZip(limit?: number): Promise<Uint8Array<ArrayBuffer>> {
  const documents = await getDocumentRows();
  const chosen = limit === undefined ? documents : documents.slice(0, limit);
  const [terms, equivalences, patterns, tones] = await Promise.all([
    listTerms(),
    listEquivalences(),
    termPatterns(),
    listTones(),
  ]);
  const groupName = new Map(equivalences.map((group) => [group.id, group.name]));
  const toneById = new Map(tones.map((tone) => [tone.id, tone]));
  const fallback = tones.find((tone) => tone.isDefault);
  const db = await getDb();
  const annotations =
    chosen.length === 0
      ? []
      : await db
          .select()
          .from(schema.annotations)
          .where(
            inArray(
              schema.annotations.documentId,
              chosen.map((document) => document.id),
            ),
          );
  const tagged = new Map(
    annotations.map((annotation) => [`${annotation.documentId}:${spanKey(annotation)}`, annotation]),
  );
  const occurrences: CodedOccurrence[] = [];
  for (const document of chosen) {
    for (const occurrence of findOccurrences(document.text, patterns)) {
      const annotation = tagged.get(`${document.id}:${spanKey(occurrence)}`);
      const tone = annotation ? toneById.get(annotation.toneId) : fallback;
      occurrences.push({
        documentId: document.id,
        termId: occurrence.termId,
        start: occurrence.start,
        end: occurrence.end,
        score: tone?.score ?? 0,
      });
    }
  }
  return codedZipBytes({
    documents: chosen.map((document) => ({
      id: document.id,
      title: document.title,
      text: document.text,
    })),
    terms: terms.map((term) => ({
      id: term.id,
      text: term.text,
      groupName: term.equivalenceId === null ? "" : (groupName.get(term.equivalenceId) ?? ""),
    })),
    occurrences,
  });
}
