import { asc } from "drizzle-orm";
import { getDb, schema } from "../db";
import { countRows, countWorkbookBytes, type CountOccurrence } from "../lib/text/counts";
import { findOccurrences, normalizeTerm } from "../lib/text/match";
import { getDocumentRows } from "./documents";
import { badRequest } from "./http";

const tidy = (value: string) => value.trim().split(/\s+/).join(" ");

export interface CountTermInput {
  text: string;
  variants?: string[];
  equivalents?: string[];
  /** An explicit name for the group. When absent, a group of equivalents uses the first term. */
  equivalence?: string | null;
}

export interface CountTermView {
  id: number;
  text: string;
  variants: string[];
  groupId: number | null;
  group: string;
}

export interface CountList {
  terms: CountTermView[];
  groups: { id: number; name: string }[];
}

interface Draft {
  text: string;
  variants: string[];
  groupName: string | null;
}

/** The separate term list, with each term's group name. */
export async function listCountTerms(): Promise<CountList> {
  const db = await getDb();
  const groups = await db.select().from(schema.countGroups).orderBy(asc(schema.countGroups.name));
  const terms = await db.select().from(schema.countTerms).orderBy(asc(schema.countTerms.text));
  const names = new Map(groups.map((group) => [group.id, group.name]));
  return {
    groups,
    terms: terms.map((term) => ({
      id: term.id,
      text: term.text,
      variants: term.variants,
      groupId: term.groupId,
      group: term.groupId === null ? "" : (names.get(term.groupId) ?? ""),
    })),
  };
}

/**
 * Replaces the separate count list. The terms used for tone and valence are
 * not read or written.
 */
export async function replaceCountTerms(inputs: CountTermInput[]): Promise<CountList> {
  const drafts = draftsFrom(inputs);
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.delete(schema.countTerms);
    await tx.delete(schema.countGroups);
    const groupIds = new Map<string, number>();
    for (const draft of drafts) {
      if (!draft.groupName) continue;
      const key = normalizeTerm(draft.groupName);
      if (groupIds.has(key)) continue;
      const [group] = await tx
        .insert(schema.countGroups)
        .values({ name: draft.groupName })
        .returning({ id: schema.countGroups.id });
      groupIds.set(key, group.id);
    }
    if (drafts.length > 0) {
      await tx.insert(schema.countTerms).values(
        drafts.map((draft) => ({
          text: draft.text,
          variants: draft.variants,
          groupId: draft.groupName ? (groupIds.get(normalizeTerm(draft.groupName)) ?? null) : null,
        })),
      );
    }
  });
  return listCountTerms();
}

function draftsFrom(inputs: CountTermInput[]): Draft[] {
  const drafts: Draft[] = [];
  const byText = new Map<string, Draft>();

  const ensure = (raw: string): Draft | null => {
    const text = tidy(raw);
    const key = normalizeTerm(text);
    if (!key) return null;
    const existing = byText.get(key);
    if (existing) return existing;
    const draft: Draft = { text, variants: [], groupName: null };
    byText.set(key, draft);
    drafts.push(draft);
    return draft;
  };

  for (const input of inputs) ensure(input.text);
  for (const input of inputs) {
    for (const raw of input.equivalents ?? []) ensure(raw);
  }

  for (const input of inputs) {
    const draft = byText.get(normalizeTerm(tidy(input.text)));
    if (!draft) continue;
    const seen = new Set([normalizeTerm(draft.text), ...draft.variants.map((variant) => normalizeTerm(variant))]);
    for (const raw of input.variants ?? []) {
      const variant = tidy(raw);
      const key = normalizeTerm(variant);
      if (!variant || !key || seen.has(key) || byText.has(key)) continue;
      seen.add(key);
      draft.variants.push(variant);
    }
  }

  for (const input of inputs) {
    const primary = byText.get(normalizeTerm(tidy(input.text)));
    if (!primary) continue;
    const members = [primary];
    for (const raw of input.equivalents ?? []) {
      const peer = byText.get(normalizeTerm(tidy(raw)));
      if (!peer || members.includes(peer)) continue;
      members.push(peer);
    }
    const named = tidy(input.equivalence ?? "");
    if (!named && members.length < 2) continue;
    const name = named || primary.text;
    for (const member of members) {
      if (member.groupName === null) member.groupName = name;
    }
  }

  if (drafts.length > 5000) throw badRequest("A count list can have at most 5000 terms.");
  return drafts;
}

/** Counts for the separate list. Tone and valence are not read. */
export async function countTermsXlsx(): Promise<Uint8Array<ArrayBuffer>> {
  const [{ terms }, documents] = await Promise.all([listCountTerms(), getDocumentRows()]);
  const patterns = terms.map((term) => ({
    id: term.id,
    text: term.text,
    variants: term.variants,
  }));
  const occurrences: CountOccurrence[] = [];
  for (const document of documents) {
    for (const occurrence of findOccurrences(document.text, patterns)) {
      occurrences.push({ documentId: document.id, termId: occurrence.termId });
    }
  }
  return countWorkbookBytes(
    countRows({
      documents,
      terms: terms.map((term) => ({
        id: term.id,
        text: term.text,
        variants: term.variants,
        group: term.group,
      })),
      occurrences,
    }),
  );
}
