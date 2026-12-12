"use client";

import { useState } from "react";
import { useFeedback } from "@/components/feedback";
import { DownloadIcon } from "@/components/icons";
import { Button } from "@/components/ui";
import { ApiError } from "@/lib/client/api";

type ExportKind = "sample" | "all";

const STATUS: Record<ExportKind, string> = {
  sample: "Creating the first 3 documents. This can take a while.",
  all: "Creating a file for every document. This can take a while.",
};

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

async function downloadZip(url: string, filename: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new ApiError(response.status, await readError(response));
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(objectUrl);
}

/** Downloads the coded-document zip and says so while the files are being built. */
export function CodedDocumentsExport() {
  const { notifyError } = useFeedback();
  const [busy, setBusy] = useState<ExportKind | null>(null);

  async function run(kind: ExportKind) {
    setBusy(kind);
    const limited = kind === "sample";
    try {
      await downloadZip(
        limited ? "/api/export/coded-documents?limit=3" : "/api/export/coded-documents",
        limited ? "coded-documents-3.zip" : "coded-documents.zip",
      );
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          busy={busy === "sample"}
          disabled={busy !== null}
          onClick={() => void run("sample")}
        >
          {busy === "sample" ? "Creating documents…" : <><DownloadIcon /> Export 3 documents</>}
        </Button>
        <Button busy={busy === "all"} disabled={busy !== null} onClick={() => void run("all")}>
          {busy === "all" ? "Creating documents…" : <><DownloadIcon /> Export all documents</>}
        </Button>
      </div>
      {busy ? (
        <p className="mt-3 text-sm text-zinc-600" role="status" aria-live="polite">
          {STATUS[busy]}
        </p>
      ) : null}
    </div>
  );
}
