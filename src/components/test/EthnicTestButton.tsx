"use client";

import { useState } from "react";
import { useFeedback } from "@/components/feedback";
import { DownloadIcon } from "@/components/icons";
import { Button } from "@/components/ui";
import { ApiError } from "@/lib/client/api";
import { emptyRhetoricCounts, RHETORIC_CODES, type RhetoricCode } from "@/lib/text/ethnic";

interface BatchCount {
  documentId: number;
  termId: number;
  code: RhetoricCode;
  n: number;
}

interface BatchResult {
  counts: BatchCount[];
  remaining: number;
  documentId?: number;
  documentTitle?: string;
  after?: number;
}

interface CountRow {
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

const CODES = new Set<string>(RHETORIC_CODES);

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

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new ApiError(response.status, await readError(response));
  return (await response.json()) as T;
}

async function postBlob(url: string, body: unknown): Promise<Blob> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new ApiError(response.status, await readError(response));
  return response.blob();
}

/** Classifies ethnic appearances in batches, then downloads the workbook. */
export function EthnicTestButton() {
  const { notifyError } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setProgress("Classifying appearances…");
    const totals = new Map<string, CountRow>();
    let cursor: { documentId: number; after: number } | undefined;
    try {
      for (;;) {
        const result = await postJson<BatchResult>("/api/export/ethnic", cursor ?? {});
        for (const hit of result.counts) {
          if (!CODES.has(hit.code) || hit.n <= 0) continue;
          const key = `${hit.documentId}:${hit.termId}`;
          const row = totals.get(key) ?? {
            documentId: hit.documentId,
            termId: hit.termId,
            ...emptyRhetoricCounts(),
          };
          row[hit.code] += hit.n;
          totals.set(key, row);
        }
        if (result.remaining <= 0 || result.documentId === undefined || result.after === undefined) break;
        if (cursor && cursor.documentId === result.documentId && cursor.after === result.after) {
          throw new Error("Classification did not advance. Run Ethnic Test again.");
        }
        cursor = { documentId: result.documentId, after: result.after };
        const where = result.documentTitle ? ` in "${result.documentTitle}"` : "";
        setProgress(`Classifying appearances${where}… ${result.remaining} left`);
      }

      const blob = await postBlob("/api/export/ethnic/workbook", { counts: [...totals.values()] });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "ethnic.xlsx";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div>
      <Button variant="primary" busy={busy} onClick={() => void run()}>
        {busy ? "Ethnic Test" : <><DownloadIcon /> Ethnic Test</>}
      </Button>
      {progress ? (
        <p className="mt-3 text-sm text-zinc-600" aria-live="polite">
          {progress}
        </p>
      ) : null}
    </div>
  );
}
