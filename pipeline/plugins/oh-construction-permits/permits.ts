import type { Facility, Permit } from "../../housing/projects.ts";

export interface Row { ohio_epa_no: string | null; facility_name: string | null; issue_date: number | null; permit_status: string | null; x: number | null; y: number | null }

/** Ohio's words for a permit's state, as the EPA's codes. */
const STATUS: Record<string, string> = { ACTIVE: "EFF", EXPIRED: "EXP", REVOKED: "TRM", WITHDRAWN: "TRM" };

/**
 * A permit is numbered like 3GC13447*AG, and its renewals *BG, *CG and so on. Each project takes the date of its first
 * permit and the status of its last. Projects whose first permit isn't listed are left out, because their age is unknown.
 */
export function projectsFrom(rows: Row[]): { permits: Permit[]; facilities: Facility[] } {
  const projects = new Map<string, { row: Row; version: number; issued: string }[]>();
  for (const row of rows) {
    const [, id, letter] = /^(\w+)\*([A-Z])G$/.exec(row.ohio_epa_no?.trim() ?? "") ?? [];
    if (!id || !letter || row.issue_date === null) continue;
    const version = letter.charCodeAt(0) - 65;
    projects.set(id, [...(projects.get(id) ?? []), { row, version, issued: new Date(row.issue_date).toISOString().slice(0, 10) }]);
  }
  const permits: Permit[] = [];
  const facilities: Facility[] = [];
  for (const [id, versions] of projects) {
    versions.sort((a, b) => a.version - b.version);
    const first = versions[0]!;
    const { row, version } = versions.at(-1)!;
    if (first.version !== 0) continue;
    const status = STATUS[row.permit_status ?? ""];
    if (!status) throw new Error(`Ohio construction permits: unknown status "${row.permit_status}"`);
    permits.push({ id, version, status, issued: first.issued });
    facilities.push({ id, name: row.facility_name ?? "", lat: row.y ?? NaN, lon: row.x ?? NaN });
  }
  return { permits, facilities };
}
