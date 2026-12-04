import { z } from "zod";
import { ethnicWorkbook } from "@/server/ethnic";
import { parseBody, route } from "@/server/http";

const count = z.number().int().nonnegative();

const body = z.object({
  counts: z.array(
    z.object({
      documentId: z.number().int().positive(),
      termId: z.number().int().positive(),
      EN: count,
      EA: count,
      AE: count,
      NU: count,
      PA: count,
      NA: count,
      U: count,
    }),
  ),
});

/** Writes the ethnic workbook from counts the client gathered across batches. */
export const POST = route(async (request) => {
  const parsed = await parseBody(request, body);
  const bytes = await ethnicWorkbook(parsed.counts);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="ethnic.xlsx"',
    },
  });
});
