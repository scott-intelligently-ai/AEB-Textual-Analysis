import { inArray } from "drizzle-orm";
import { getDb, schema } from "../db";
import { classifyRhetoric } from "../lib/ai/rhetoric";
import { takeToneBatch } from "../lib/ai/tone";
import { formatTermCategories } from "../lib/text/categories";
import {
  emptyRhetoricCounts,
  ethnicBaseRows,
  ethnicCategoryIds,
  ethnicWorkbookBytes,
  fillRhetoricCounts,
  isEthnicTerm,
  RHETORIC_CODES,
  type RhetoricCode,
} from "../lib/text/ethnic";
import { findOccurrences, spanKey, type Occurrence, type TermPattern } from "../lib/text/match";
import type { ValenceOccurrence, ValenceTerm } from "../lib/text/valence";
import { getDocumentRow, getDocumentRows } from "./documents";
import { badRequest, HttpError } from "./http";
import { getSettings } from "./settings";
import { listCategories } from "./taxonomy";
import { listTerms } from "./terms";
import { listTones } from "./tones";

const LIBRARY_CHANGED =
  "A document changed while classification was running. Run Ethnic Test again.";

export interface EthnicCursor {
  documentId: number;
  after: number;
}

export interface EthnicBatchCount {
  documentId: number;
  termId: number;
  code: RhetoricCode;
  n: number;
}

export interface EthnicBatchResult {
  counts: EthnicBatchCount[];
  /** Appearances still to classify after this response. */
  remaining: number;
  documentId?: number;
  documentTitle?: string;
  /** Pass back with `documentId` to continue. */
  after?: number;
}

export interface EthnicCountInput {
  documentId: number;
  termId: number;
  EN: number;
  EA: number;
  AE: number;
  NU: number;
  PA: number;
  NA: number;
  U: number;
}

interface EthnicLibrary {
  documents: schema.DocumentRow[];
  terms: ValenceTerm[];
  ethnicTermIds: Set<number>;
  patterns: TermPattern[];
  toneById: Map<number, schema.Tone>;
  fallback: schema.Tone | undefined;
  tagged: Map<string, schema.Annotation>;
}

async function loadLibrary(): Promise<EthnicLibrary> {
  const [documents, categories, termList, tones] = await Promise.all([
    getDocumentRows(),
    listCategories(),
    listTerms(),
    listTones(),
  ]);
  const ethnicIds = ethnicCategoryIds(categories);
  const terms = termList
    .filter((term) => isEthnicTerm(term.categoryIds, ethnicIds))
    .map((term) => ({
      id: term.id,
      text: term.text,
      variants: term.variants,
      category: formatTermCategories(term.categoryIds, categories),
    }));
  const db = await getDb();
  const annotations =
    documents.length === 0
      ? []
      : await db
          .select()
          .from(schema.annotations)
          .where(
            inArray(
              schema.annotations.documentId,
              documents.map((document) => document.id),
            ),
          );
  return {
    documents,
    terms,
    ethnicTermIds: new Set(terms.map((term) => term.id)),
    patterns: termList.map(({ id, text, variants, caseSensitive }) => ({
      id,
      text,
      variants,
      caseSensitive,
    })),
    toneById: new Map(tones.map((tone) => [tone.id, tone])),
    fallback: tones.find((tone) => tone.isDefault),
    tagged: new Map(
      annotations.map((annotation) => [`${annotation.documentId}:${spanKey(annotation)}`, annotation]),
    ),
  };
}

/** Appearances the rest of the app would attribute to an ethnic term. */
function appearances(document: schema.DocumentRow, library: EthnicLibrary): Occurrence[] {
  return findOccurrences(document.text, library.patterns).filter((occurrence) =>
    library.ethnicTermIds.has(occurrence.termId),
  );
}

function scoreOf(documentId: number, occurrence: Occurrence, library: EthnicLibrary): number {
  const annotation = library.tagged.get(`${documentId}:${spanKey(occurrence)}`);
  const tone = annotation ? library.toneById.get(annotation.toneId) : library.fallback;
  return tone?.score ?? 0;
}

/**
 * Classifies the next few ethnic appearances. Pass the cursor from the previous
 * response to continue. Counts are for this batch only.
 */
export async function classifyEthnicBatch(cursor?: EthnicCursor): Promise<EthnicBatchResult> {
  const [library, settings] = await Promise.all([loadLibrary(), getSettings()]);
  if (cursor && !library.documents.some((document) => document.id === cursor.documentId)) {
    throw new HttpError(409, LIBRARY_CHANGED);
  }

  let started = cursor === undefined;
  let chosen: {
    document: schema.DocumentRow;
    batch: Occurrence[];
    after?: number;
  } | null = null;
  let remaining = 0;

  for (const document of library.documents) {
    let pending = appearances(document, library);
    if (!started) {
      if (document.id !== cursor?.documentId) continue;
      started = true;
      pending = pending.filter((occurrence) => occurrence.start > cursor.after);
    }
    if (!chosen) {
      const taken = takeToneBatch(document.text, pending);
      if (taken.batch.length === 0) continue;
      chosen = { document, batch: taken.batch, after: taken.after };
      remaining += taken.remaining;
    } else {
      remaining += pending.length;
    }
  }

  if (!chosen) return { counts: [], remaining: 0 };

  const codes = await classifyRhetoric({
    text: chosen.document.text,
    targets: chosen.batch,
    purpose: settings.analysisPurpose,
  });
  const current = await getDocumentRow(chosen.document.id);
  if (current.text !== chosen.document.text) throw new HttpError(409, LIBRARY_CHANGED);

  const batch = chosen;
  const aggregated = new Map<string, EthnicBatchCount>();
  batch.batch.forEach((occurrence, index) => {
    const code = codes[index] ?? "U";
    const key = `${occurrence.termId}:${code}`;
    const count = aggregated.get(key) ?? {
      documentId: batch.document.id,
      termId: occurrence.termId,
      code,
      n: 0,
    };
    count.n += 1;
    aggregated.set(key, count);
  });

  return {
    counts: [...aggregated.values()],
    remaining,
    ...(remaining > 0 && batch.after !== undefined
      ? { documentId: batch.document.id, documentTitle: batch.document.title, after: batch.after }
      : {}),
  };
}

/**
 * Rebuilds the Test 1 columns from the library and writes the supplied code
 * counts onto them. A row whose counts are short of its frequency gets the
 * difference as U. A term outside the ethnic categories is ignored.
 */
export async function ethnicWorkbook(counts: readonly EthnicCountInput[]): Promise<Uint8Array<ArrayBuffer>> {
  const library = await loadLibrary();
  const occurrences: ValenceOccurrence[] = [];
  for (const document of library.documents) {
    for (const occurrence of appearances(document, library)) {
      occurrences.push({
        documentId: document.id,
        termId: occurrence.termId,
        score: scoreOf(document.id, occurrence, library),
      });
    }
  }
  const provided = new Map<string, Record<RhetoricCode, number>>();
  for (const count of counts) {
    if (!library.ethnicTermIds.has(count.termId)) continue;
    const key = `${count.documentId}:${count.termId}`;
    const row = provided.get(key) ?? emptyRhetoricCounts();
    for (const code of RHETORIC_CODES) row[code] += count[code];
    provided.set(key, row);
  }
  let rows;
  try {
    rows = fillRhetoricCounts(
      ethnicBaseRows({ documents: library.documents, terms: library.terms, occurrences }),
      provided,
    );
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : "The counts do not match the appearances.");
  }
  return ethnicWorkbookBytes(rows);
}
