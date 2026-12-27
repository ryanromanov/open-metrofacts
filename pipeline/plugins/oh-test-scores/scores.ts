import type { Observation } from "../../../shared/types.ts";
import { STATE } from "../../../shared/types.ts";

/** Grade 8 math is left out: strong students take the algebra test instead, so its results miss them. */
export const GRADES_3_TO_8 = ["3rd", "4th", "5th", "6th", "7th", "8th"].flatMap((g) => [...(g === "8th" ? [] : [`${g} Grade Math`]), `${g} Grade (Reading|English Language Arts)`]);
export const HIGH_SCHOOL = ["(HS|High School) Algebra I", "(HS|High School) English II"];

/** Ohio's own district number, which some files write without its leading zeros. */
export const irn = (v: string | null | undefined): string => (v ?? "").replace(/\D/g, "").padStart(6, "0");

/**
 * Average share proficient over several tests, for each district and the state. The file gives no student counts, so every
 * test weighs the same and there is no margin of error. A district missing any test (marked "NC") has no value.
 */
export function averageProficient(sheet: (string | null)[][], tests: string[], year: number): Map<string, Pick<Observation, "value" | "moe">> {
  const header = sheet[0]!.map((h) => (h ?? "").replace(/\s+/g, " ").trim());
  const span = `${year - 1}-(20)?${year % 100}`;
  const column = (test: string, place: string): number => {
    const name = new RegExp(`^${test} ${span} .*Proficient.* - ${place}$`);
    const found = header.flatMap((h, i) => (name.test(h) ? [i] : []));
    if (found.length !== 1) throw new Error(`Ohio ${year}: expected one column for ${test}, found ${found.length}`);
    return found[0]!;
  };
  const average = (row: (string | null)[], columns: number[]): Pick<Observation, "value" | "moe"> => {
    const values = columns.map((i) => (row[i]?.trim() ? Number(row[i]) : NaN));
    if (values.some((v) => v < 0 || v > 100)) throw new Error(`Ohio ${year}: a percentage is out of range`);
    return { value: values.every(Number.isFinite) ? values.reduce((a, b) => a + b, 0) / values.length / 100 : null, moe: null };
  };
  const own = tests.map((t) => column(t, "District"));
  const all = tests.map((t) => column(t, "State"));
  const lines = sheet.slice(1).filter((r) => /\d/.test(r[0] ?? ""));
  // Every line repeats the state's result, though some leave out a test the district didn't give.
  const state = lines.map((r) => average(r, all)).find((a) => a.value !== null);
  if (!state) throw new Error(`Ohio ${year}: no statewide result`);
  return new Map([[STATE, state], ...lines.map((r) => [irn(r[0]), average(r, own)] as const)]);
}
