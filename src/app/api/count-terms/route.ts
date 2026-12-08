import { z } from "zod";
import { parseBody, route } from "@/server/http";
import { listCountTerms, replaceCountTerms } from "@/server/countTerms";

const body = z.object({
  terms: z.array(
    z.object({
      text: z.string(),
      variants: z.array(z.string()).optional(),
      equivalents: z.array(z.string()).optional(),
      equivalence: z.string().nullable().optional(),
    }),
  ),
});

export const GET = route(() => listCountTerms());

/** Replaces the separate count list. It does not change the terms used for tone or valence. */
export const PUT = route(async (request) => replaceCountTerms((await parseBody(request, body)).terms));
