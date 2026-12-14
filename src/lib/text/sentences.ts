import { findOccurrences, type TermPattern } from "./match";

const CLOSERS = new Set(['"', "'", "\u201d", "\u2019", ")", "]"]);

/** Periods that close an abbreviation rather than a sentence. */
const ABBREVIATIONS = new Set([
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "prof",
  "sr",
  "jr",
  "st",
  "gen",
  "gov",
  "sen",
  "rep",
  "rev",
  "hon",
  "pres",
  "vs",
  "etc",
  "eg",
  "ie",
  "am",
  "pm",
  "us",
  "un",
  "no",
  "fig",
  "vol",
  "pp",
  "al",
  "cf",
  "ed",
  "eds",
]);

export interface TextSentence {
  start: number;
  end: number;
  text: string;
}

function isSentenceEnd(text: string, index: number): boolean {
  const punct = text[index];
  if (punct !== "." && punct !== "!" && punct !== "?") return false;
  let next = index + 1;
  while (next < text.length && CLOSERS.has(text[next])) next += 1;
  if (next < text.length && !/\s/u.test(text[next])) return false;
  if (punct !== ".") return true;
  const word = text.slice(0, index).match(/[\p{L}\p{N}]+$/u)?.[0] ?? "";
  if (word.length === 1 && /\p{Lu}/u.test(word)) return false;
  return !ABBREVIATIONS.has(word.toLowerCase());
}

/**
 * Splits text into sentences. A paragraph break starts a new sentence, and so
 * does . ! or ? when it is followed by a space. Abbreviations and initials stay
 * inside the sentence.
 */
export function sentencesOf(text: string): TextSentence[] {
  const sentences: TextSentence[] = [];
  let start = 0;

  function flush(end: number): void {
    const raw = text.slice(start, end);
    const leading = raw.match(/^\s*/u)?.[0].length ?? 0;
    const trailing = raw.match(/\s*$/u)?.[0].length ?? 0;
    const bodyStart = start + leading;
    const bodyEnd = end - trailing;
    if (bodyEnd > bodyStart) {
      sentences.push({
        start: bodyStart,
        end: bodyEnd,
        text: text.slice(bodyStart, bodyEnd).replace(/\s+/gu, " ").trim(),
      });
    }
    start = end;
  }

  for (let index = 0; index < text.length; index += 1) {
    const paragraph = text.startsWith("\r\n\r\n", index) || text.startsWith("\n\n", index);
    if (paragraph) {
      flush(index);
      while (index < text.length && /\s/u.test(text[index])) index += 1;
      start = index;
      index -= 1;
      continue;
    }
    if (!isSentenceEnd(text, index)) continue;
    let end = index + 1;
    while (end < text.length && CLOSERS.has(text[end])) end += 1;
    flush(end);
    index = end - 1;
  }
  flush(text.length);
  return sentences;
}

function sentenceIndex(sentences: readonly TextSentence[], offset: number): number {
  let low = 0;
  let high = sentences.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const sentence = sentences[mid];
    if (offset < sentence.start) high = mid - 1;
    else if (offset >= sentence.end) low = mid + 1;
    else return mid;
  }
  return -1;
}

export interface ListedSentence {
  sentence: string;
  /** Selected terms found in the sentence, in the order they first appear. */
  terms: string[];
  /** The spellings found in the sentence, in reading order. */
  matched: string[];
}

/** Sentences that contain at least one of the terms, in reading order. */
export function sentencesContaining(text: string, terms: readonly TermPattern[]): ListedSentence[] {
  if (terms.length === 0 || text.length === 0) return [];
  const names = new Map(terms.map((term) => [term.id, term.text]));
  const sentences = sentencesOf(text);
  const grouped = new Map<number, { terms: Map<number, string>; matched: string[] }>();
  for (const hit of findOccurrences(text, [...terms])) {
    const index = sentenceIndex(sentences, hit.start);
    if (index < 0) continue;
    const group = grouped.get(index) ?? { terms: new Map<number, string>(), matched: [] };
    const name = names.get(hit.termId);
    if (name) group.terms.set(hit.termId, name);
    group.matched.push(hit.text);
    grouped.set(index, group);
  }
  return [...grouped.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, group]) => ({
      sentence: sentences[index].text,
      terms: [...group.terms.values()],
      matched: group.matched,
    }));
}

export interface SelectableTerm {
  id: number;
  equivalenceId: number | null;
  categoryIds: readonly number[];
}

export interface SelectableCategory {
  id: number;
  parentId: number | null;
}

/**
 * Terms included by a mix of individual terms, equivalence groups, and
 * categories. A selected category also includes terms in its subcategories.
 */
export function termsForSelection(input: {
  terms: readonly SelectableTerm[];
  categories: readonly SelectableCategory[];
  termIds: readonly number[];
  groupIds: readonly number[];
  categoryIds: readonly number[];
}): number[] {
  const known = new Set(input.categories.map((category) => category.id));
  const chosenCategories = new Set<number>();
  for (const id of input.categoryIds) {
    if (!known.has(id)) continue;
    chosenCategories.add(id);
    for (const category of input.categories) {
      if (category.parentId === id) chosenCategories.add(category.id);
    }
  }
  const groups = new Set(input.groupIds);
  const direct = new Set(input.termIds);
  const ids: number[] = [];
  for (const term of input.terms) {
    const inCategory = term.categoryIds.some((id) => chosenCategories.has(id));
    const inGroup = term.equivalenceId !== null && groups.has(term.equivalenceId);
    if (direct.has(term.id) || inCategory || inGroup) ids.push(term.id);
  }
  return ids;
}
