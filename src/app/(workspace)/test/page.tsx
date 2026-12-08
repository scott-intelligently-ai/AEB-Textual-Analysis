import { DownloadIcon } from "@/components/icons";
import { CountTermsPanel } from "@/components/test/CountTermsPanel";
import { EthnicTestButton } from "@/components/test/EthnicTestButton";
import { Card, PageHeader } from "@/components/ui";

export default function Page() {
  return (
    <>
      <PageHeader
        title="Test"
        description="Downloads that are still being tried out live here, so they can be run again later."
      />
      <Card className="p-5">
        <a
          href="/api/export/valence"
          download="valence.xlsx"
          className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-indigo-500"
        >
          <DownloadIcon /> Test 1
        </a>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-zinc-600">
          An Excel workbook with one sheet. Each row is a term that appears in a document: the
          term, its variants, how often it appears, its category, its valence, and the document
          title. Valence adds 1 for each positive tone, 0 for each neutral tone, and −1 for each
          negative tone, across every appearance of the term or a variant. Rows run through each
          document in turn, sorted by document title, then by category, then by frequency from
          highest to lowest.
        </p>
      </Card>
      <Card className="mt-4 p-5">
        <EthnicTestButton />
        <p className="mt-3 max-w-3xl text-sm leading-6 text-zinc-600">
          An Excel workbook with the same columns as Test 1, for terms in Ethnic Divides and
          Tribalism or Racial and Ethnic Dynamics, including a subcategory of either. A term that
          also belongs to other categories is still included, and its category cell lists all of
          them. Each row adds a count for EN, EA, AE, NU, PA, NA, and U. The seven counts add up to
          the frequency. Jev judges how the author uses ethnicity at each appearance, and an answer
          it is not confident about counts as U.
        </p>
      </Card>
      <CountTermsPanel />
    </>
  );
}
