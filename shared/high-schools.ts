import type { District } from "./types.ts";

/** The Census ID of the district that teaches this one's older students, which may be itself. */
const highSchoolId = (d: District): string => (d.highSchool && "id" in d.highSchool ? d.highSchool.id : d.id);

/** Every district whose older students go to one high school district, by that district's Census ID. Only where there are at least two. */
export function sharedHighSchools(districts: District[]): Map<string, District[]> {
  // Where students split between two, or the school isn't confirmed, a district's own ID would claim a high school it doesn't have.
  const known = districts.filter((d) => !d.highSchool || "id" in d.highSchool);
  return new Map([...Map.groupBy(known, highSchoolId)].filter(([, group]) => group.length > 1));
}

/** The districts that share a high school with this one, itself included. Empty if none do. */
export const sharers = (d: District, shared: Map<string, District[]>): District[] => {
  const group = shared.get(highSchoolId(d)) ?? [];
  return group.includes(d) ? group : [];
};

const MOST_NAMED = 4;
/** Names for a sentence: a long list ends in "and 5 others". */
export function shortened(names: string[]): string[] {
  return names.length <= MOST_NAMED ? names : [...names.slice(0, MOST_NAMED - 1), `${names.length - MOST_NAMED + 1} others`];
}
