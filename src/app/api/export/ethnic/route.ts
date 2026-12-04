import { z } from "zod";
import { classifyEthnicBatch } from "@/server/ethnic";
import { parseBody, route } from "@/server/http";

const cursor = z
  .object({
    documentId: z.number().int().positive().optional(),
    after: z.number().int().nonnegative().optional(),
  })
  .refine((value) => (value.documentId === undefined) === (value.after === undefined), {
    message: "Send both the document and the position, or neither.",
  });

/** Classifies the next batch of ethnic appearances. */
export const POST = route(async (request) => {
  const body = await parseBody(request, cursor);
  if (body.documentId === undefined || body.after === undefined) return classifyEthnicBatch();
  return classifyEthnicBatch({ documentId: body.documentId, after: body.after });
});
