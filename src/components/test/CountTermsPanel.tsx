"use client";

import { useState } from "react";
import useSWR from "swr";
import { DownloadIcon, UploadIcon } from "@/components/icons";
import { Button, Card, ErrorBlock, LoadingBlock, TextArea } from "@/components/ui";
import { downloadText, errorMessage, fetcher, send } from "@/lib/client/api";
import { countTermsToImport, parseTermList, toCsv } from "@/lib/text/csv";
import { EQUIVALENCE_MEANING, VARIANT_MEANING } from "@/lib/text/explanations";
import { formatTermWithVariants } from "@/lib/text/variants";

interface CountList {
  terms: { id: number; text: string; variants: string[]; group: string }[];
  groups: { id: number; name: string }[];
}

const TEMPLATE = toCsv([
  [
    "note",
    "One term per row. This list stays apart from the terms used for tone and valence. Separate items in a cell with /. The first item under terms is the term and the rest are variants. Equivalents are separate terms counted on their own; they share a group. Only the terms and equivalents columns are read.",
  ],
  ["terms", "equivalents"],
  ["quota(s)", "ceiling"],
  ["tax(es)", ""],
]);

export function CountTermsPanel() {
  const list = useSWR<CountList>("/api/count-terms", fetcher);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = parseTermList(input, "terms");
  const count = countTermsToImport(parsed);

  async function readFile(file: File | undefined) {
    if (!file) return;
    setInput(await file.text());
    setError(null);
  }

  async function upload() {
    setBusy(true);
    setError(null);
    try {
      await send("PUT", "/api/count-terms", {
        terms: parsed.map((term) => ({
          text: term.text,
          variants: term.variants,
          equivalents: term.equivalents,
          equivalence: term.equivalence ?? null,
        })),
      });
      setInput("");
      await list.mutate();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (list.error) return <ErrorBlock error={list.error} />;
  if (!list.data) return <LoadingBlock />;

  const stored = list.data.terms.length;
  const groups = list.data.groups.length;

  return (
    <Card className="mt-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href="/api/export/count-terms"
          download="term-counts.xlsx"
          className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-indigo-500"
        >
          <DownloadIcon /> Download counts
        </a>
        <Button size="sm" onClick={() => downloadText("count-terms-template.csv", TEMPLATE)}>
          <DownloadIcon /> Template
        </Button>
      </div>
      <div className="mt-3 max-w-3xl space-y-2 text-sm leading-6 text-zinc-600">
        <p>
          Upload a separate set of terms and term groups. Highlighting, tone, and valence keep
          using the existing term list, so uploading here leaves those results as they are. Download
          counts writes every stored term in every document. A term that does not appear has a count
          of 0.
        </p>
        <p>
          {VARIANT_MEANING} {EQUIVALENCE_MEANING} Here, equivalents stay separate terms and share a
          group name. Each term is counted on its own, including its variants. Uploading replaces
          this set.
        </p>
      </div>
      <p className="mt-3 text-sm font-medium text-zinc-900">
        {stored === 0
          ? "No terms stored yet."
          : `${stored} term${stored === 1 ? "" : "s"} stored${
              groups > 0 ? ` in ${groups} group${groups === 1 ? "" : "s"}` : ""
            }.`}
      </p>
      {stored > 0 ? (
        <ul className="mt-3 max-h-48 overflow-auto text-sm leading-6 text-zinc-800">
          {list.data.terms.map((term) => (
            <li key={term.id}>
              {formatTermWithVariants(term.text, term.variants)}
              {term.group ? ` — ${term.group}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      <TextArea
        rows={6}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder={"terms,equivalents\nquota(s),ceiling\ntax(es),"}
        aria-label="Separate terms to upload"
        className="mt-3 font-mono"
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="cursor-pointer rounded-md bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 shadow-sm ring-1 ring-zinc-300 ring-inset hover:bg-zinc-50">
          Choose file
          <input
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className="sr-only"
            onChange={(event) => void readFile(event.target.files?.[0])}
          />
        </label>
        <Button variant="primary" busy={busy} disabled={count === 0} onClick={() => void upload()}>
          <UploadIcon /> Upload {count} term{count === 1 ? "" : "s"}
        </Button>
      </div>
      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
    </Card>
  );
}
