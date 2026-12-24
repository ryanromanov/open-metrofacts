import assert from "node:assert/strict";
import { test } from "node:test";
import { middleRate, parseStaff, parseTurnover } from "../pipeline/plugins/pa-teachers/teachers.ts";

test("teacher pay and experience come from school districts only", () => {
  const rows = [["School Year: 2024-2025", null, null, null, null], ["AUN", "LEA TYPE", "CT", "Sal-CT", "Svc-Ct"],
    ["1", "SD", "50", "70000.5", "12.5"], ["2", "CS", "9", "50000", "3"], ["3", "SD", "DNR", "DNR", "DNR"]];
  assert.deepEqual([...parseStaff(rows)], [
    ["1", { teachers: 50, pay: 70000.5, experience: 12.5 }],
    ["3", { teachers: 0, pay: null, experience: null }],
  ]);
});

test("changing jobs inside the district isn't leaving, and blanks are zeros", () => {
  const rows = [
    ["DISTRICT_KEY", "ORG_TYPE_LONG", "GROUP_SIZE", "N RETAINED CT", "N SAME LEA NOT CT", "N NEW LEA CT", "N NEW LEA NOT CT", "N EXITED ED"],
    ["1", "SD", "100", "85", "5", "4", null, "6"],
    ["2", "CTC", "10", "5", null, null, null, "5"],
  ];
  assert.deepEqual([...parseTurnover(rows)], [["1", { teachers: 100, left: 10 }]]);
});

test("one odd year doesn't count toward turnover", () => {
  const year = (left: number) => ({ teachers: 100, left });
  assert.equal(middleRate([year(5), year(40), year(7)]), 0.07);
  assert.equal(middleRate([year(5), undefined, year(7)]), null);
});
