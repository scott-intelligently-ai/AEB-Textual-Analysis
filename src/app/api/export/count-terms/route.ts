import { countTermsXlsx } from "@/server/countTerms";
import { route } from "@/server/http";

export const GET = route(async () => {
  const bytes = await countTermsXlsx();
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="term-counts.xlsx"',
    },
  });
});
