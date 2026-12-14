"use client";

import { useMemo, useState, type ReactNode } from "react";
import useSWR from "swr";
import { useFeedback } from "@/components/feedback";
import { DownloadIcon } from "@/components/icons";
import { Button, Card, ErrorBlock, LoadingBlock, TextInput } from "@/components/ui";
import { ApiError, fetcher } from "@/lib/client/api";
import type { Term, TermCategory, TermEquivalence } from "@/lib/client/types";
import { categoryPath } from "@/lib/text/categories";
import { termsForSelection } from "@/lib/text/sentences";

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

async function readError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const data = text ? (JSON.parse(text) as { error?: string }) : undefined;
    if (data?.error) return data.error;
  } catch {
    // The body is not JSON.
  }
  return `The request failed (${response.status} ${response.statusText}).`;
}

function toggle(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
}

export function SentenceExport() {
  const terms = useSWR<Term[]>("/api/terms", fetcher);
  const categories = useSWR<TermCategory[]>("/api/term-categories", fetcher);
  const groups = useSWR<TermEquivalence[]>("/api/term-equivalences", fetcher);
  const error = terms.error ?? categories.error ?? groups.error;

  return (
    <Card className="mt-4 p-5">
      <h2 className="text-sm font-semibold text-zinc-900">Sentences</h2>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-zinc-600">
        Download every sentence that contains the terms you select. Choose individual terms,
        equivalence groups, or whole categories. A category includes the terms in its
        subcategories. The spreadsheet lists each sentence once, with the document, the selected
        terms found in it, and the spellings that matched. Rows stay together by document.
      </p>
      {error ? (
        <div className="mt-3">
          <ErrorBlock error={error} />
        </div>
      ) : !terms.data || !categories.data || !groups.data ? (
        <LoadingBlock />
      ) : (
        <SentenceChooser terms={terms.data} categories={categories.data} groups={groups.data} />
      )}
    </Card>
  );
}

function SentenceChooser({
  terms,
  categories,
  groups,
}: {
  terms: Term[];
  categories: TermCategory[];
  groups: TermEquivalence[];
}) {
  const { notifyError } = useFeedback();
  const [termIds, setTermIds] = useState<number[]>([]);
  const [groupIds, setGroupIds] = useState<number[]>([]);
  const [categoryIds, setCategoryIds] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  const included = useMemo(
    () =>
      termsForSelection({
        terms,
        categories,
        termIds,
        groupIds,
        categoryIds,
      }).length,
    [terms, categories, termIds, groupIds, categoryIds],
  );

  const parents = categories
    .filter((category) => category.parentId === null)
    .sort((a, b) => byName.compare(a.name, b.name));
  const categoryRows = parents.flatMap((parent) => [
    parent,
    ...categories
      .filter((category) => category.parentId === parent.id)
      .sort((a, b) => byName.compare(a.name, b.name)),
  ]);
  const groupRows = [...groups].sort((a, b) => byName.compare(a.name, b.name));
  const needle = query.trim().toLowerCase();
  const termRows = [...terms]
    .filter((term) => needle === "" || term.text.toLowerCase().includes(needle))
    .sort((a, b) => byName.compare(a.text, b.text));
  const nothingSelected = termIds.length === 0 && groupIds.length === 0 && categoryIds.length === 0;

  async function download() {
    setBusy(true);
    try {
      const response = await fetch("/api/export/sentences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ termIds, groupIds, categoryIds }),
      });
      if (!response.ok) throw new ApiError(response.status, await readError(response));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "sentences.xlsx";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" busy={busy} disabled={included === 0} onClick={() => void download()}>
          {busy ? "Creating the list…" : <><DownloadIcon /> Download sentences</>}
        </Button>
        <button
          type="button"
          className="text-xs font-medium text-zinc-500 hover:text-zinc-800 disabled:text-zinc-300"
          disabled={nothingSelected || busy}
          onClick={() => {
            setTermIds([]);
            setGroupIds([]);
            setCategoryIds([]);
          }}
        >
          Clear selection
        </button>
      </div>
      {busy ? (
        <p className="mt-3 text-sm text-zinc-600" role="status" aria-live="polite">
          Finding the sentences. This can take a while.
        </p>
      ) : (
        <p className="mt-3 text-sm text-zinc-600">
          {included === 0
            ? nothingSelected
              ? "Nothing selected yet."
              : "That selection includes no terms."
            : `${included} ${included === 1 ? "term" : "terms"} included.`}
        </p>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <ChoiceList title="Categories">
          {categoryRows.length === 0 ? (
            <Empty>No categories yet.</Empty>
          ) : (
            categoryRows.map((category) => (
              <Choice
                key={category.id}
                checked={categoryIds.includes(category.id)}
                indented={category.parentId !== null}
                label={categoryPath(category, categories)}
                onChange={() => setCategoryIds((current) => toggle(current, category.id))}
              />
            ))
          )}
        </ChoiceList>
        <ChoiceList title="Term groups">
          {groupRows.length === 0 ? (
            <Empty>No equivalence groups yet.</Empty>
          ) : (
            groupRows.map((group) => (
              <Choice
                key={group.id}
                checked={groupIds.includes(group.id)}
                label={group.name}
                onChange={() => setGroupIds((current) => toggle(current, group.id))}
              />
            ))
          )}
        </ChoiceList>
        <ChoiceList
          title="Terms"
          extra={
            <TextInput
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a term"
              aria-label="Find a term"
            />
          }
        >
          {termRows.length === 0 ? (
            <Empty>{terms.length === 0 ? "No terms yet." : "No terms match."}</Empty>
          ) : (
            termRows.map((term) => (
              <Choice
                key={term.id}
                checked={termIds.includes(term.id)}
                label={term.text}
                onChange={() => setTermIds((current) => toggle(current, term.id))}
              />
            ))
          )}
        </ChoiceList>
      </div>
    </div>
  );
}

function ChoiceList({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <h3 className="text-xs font-medium text-zinc-600">{title}</h3>
      {extra ? <div className="mt-2">{extra}</div> : null}
      <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">{children}</ul>
    </div>
  );
}

function Choice({
  checked,
  label,
  indented = false,
  onChange,
}: {
  checked: boolean;
  label: string;
  indented?: boolean;
  onChange: () => void;
}) {
  return (
    <li>
      <label
        className={`flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-zinc-50 ${indented ? "pl-6" : ""}`}
      >
        <input
          type="checkbox"
          className="mt-0.5 size-4 rounded border-zinc-300 accent-indigo-600"
          checked={checked}
          onChange={onChange}
        />
        <span className="min-w-0 break-words text-zinc-800">{label}</span>
      </label>
    </li>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <li className="px-1.5 py-1 text-sm text-zinc-400">{children}</li>;
}
