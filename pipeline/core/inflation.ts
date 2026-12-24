/** Yearly average consumer prices (CPI-U, all items, U.S. city average) from the Bureau of Labor Statistics. */
import { downloadJson } from "./download.ts";

const URL_V1 = "https://api.bls.gov/publicAPI/v1/timeseries/data/";
const SERIES = "CUUR0000SA0";
const YEARS_PER_REQUEST = 10; // limit without an API key

interface Response {
  status: string;
  message: string[];
  Results?: { series: { data: { year: string; period: string; value: string }[] }[] };
}

export async function loadPriceIndex(first: number, last: number, rawDir: string, force: boolean): Promise<Map<number, number>> {
  const index = new Map<number, number>();
  for (let from = first; from <= last; from += YEARS_PER_REQUEST) {
    const to = Math.min(from + YEARS_PER_REQUEST - 1, last);
    const res = (await downloadJson(URL_V1, `${rawDir}/cpi_${from}_${to}.json`, {
      force, post: { seriesid: [SERIES], startyear: String(from), endyear: String(to) },
    })) as Response;
    for (const [year, value] of yearlyAverages(res)) index.set(year, value);
  }
  return index;
}

export function yearlyAverages(res: Response): Map<number, number> {
  const data = res.Results?.series?.[0]?.data ?? [];
  if (res.status !== "REQUEST_SUCCEEDED" || !data.length) throw new Error(`price index request failed: ${res.message.join(" ")}`);
  const out = new Map<number, number>();
  for (const [year, months] of Map.groupBy(data, (d) => Number(d.year))) {
    const values = months.filter((m) => m.period !== "M13").map((m) => Number(m.value)).filter(Number.isFinite);
    // An unfinished year would understate the average.
    if (values.length >= 11) out.set(year, values.reduce((a, b) => a + b, 0) / values.length);
  }
  return out;
}
