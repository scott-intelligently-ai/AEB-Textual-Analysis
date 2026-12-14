import { z } from "zod";
import { sentenceExport } from "@/server/sentences";
import { parseBody, route } from "@/server/http";

const ids = z.array(z.number().int().positive()).max(10000);

const body = z.object({
  termIds: ids,
  groupIds: ids,
  categoryIds: ids,
});

/** An Excel list of sentences that contain the selected terms, by document. */
export const POST = route(async (request) => {
  const parsed = await parseBody(request, body);
  const bytes = await sentenceExport(parsed);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="sentences.xlsx"',
    },
  });
});
