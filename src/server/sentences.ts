import { getDocumentRows } from "./documents";
import { badRequest } from "./http";
import { listCategories } from "./taxonomy";
import { listTerms } from "./terms";
import { sentenceWorkbookBytes } from "../lib/text/sentenceWorkbook";
import { termsForSelection } from "../lib/text/sentences";

export async function sentenceExport(selection: {
  termIds: number[];
  groupIds: number[];
  categoryIds: number[];
}): Promise<Uint8Array<ArrayBuffer>> {
  const [terms, categories, documents] = await Promise.all([
    listTerms(),
    listCategories(),
    getDocumentRows(),
  ]);
  const chosen = new Set(
    termsForSelection({
      terms,
      categories,
      termIds: selection.termIds,
      groupIds: selection.groupIds,
      categoryIds: selection.categoryIds,
    }),
  );
  const patterns = terms
    .filter((term) => chosen.has(term.id))
    .map(({ id, text, variants, caseSensitive }) => ({ id, text, variants, caseSensitive }));
  if (patterns.length === 0) throw badRequest("Choose at least one term.");
  return sentenceWorkbookBytes({
    documents: documents.map((document) => ({
      id: document.id,
      title: document.title,
      text: document.text,
    })),
    terms: patterns,
  });
}
