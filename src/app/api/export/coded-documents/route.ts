import { codedDocumentsZip } from "@/server/codedDocuments";
import { badRequest, route } from "@/server/http";

export const GET = route(async (request) => {
  const raw = request.nextUrl.searchParams.get("limit");
  let limit: number | undefined;
  if (raw !== null) {
    limit = Number(raw);
    if (!Number.isInteger(limit) || limit < 1) {
      throw badRequest("The document limit has to be a whole number of at least 1.");
    }
  }
  const bytes = await codedDocumentsZip(limit);
  const filename = limit === undefined ? "coded-documents.zip" : `coded-documents-${limit}.zip`;
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
});
