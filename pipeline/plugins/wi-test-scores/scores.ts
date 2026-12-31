export const SUBJECTS = ["ELA", "Mathematics"];
export const GRADES_3_TO_8 = SUBJECTS.flatMap((s) => ["3", "4", "5", "6", "7", "8"].map((g) => `${s} ${g}`));
export const HIGH_SCHOOL = SUBJECTS.map((s) => `${s} 11`);
/** Two thirds. The state hides very small grades, and one or two tests would say little about a district. */
export const MIN_TESTS = 8;

/** Counts are kept under keys such as "ELA 3 met" and "ELA 3 tested". Null when too few tests have results. */
export function averageShare(counts: Map<string, number> | undefined, tests: string[], least: number): number | null {
  const shares = tests.flatMap((t) => {
    const tested = counts?.get(`${t} tested`) ?? 0;
    const met = counts?.get(`${t} met`) ?? 0;
    if (met > tested) throw new Error(`more students passed ${t} in Wisconsin than took it`);
    return tested > 0 ? [met / tested] : [];
  });
  return shares.length < least ? null : shares.reduce((a, b) => a + b, 0) / shares.length;
}

/** Every year counts the same. Null when any year is missing. */
export function averageYears(years: (number | null)[]): number | null {
  return years.includes(null) ? null : years.reduce<number>((a, b) => a + b!, 0) / years.length;
}
