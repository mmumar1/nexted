import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  schoolClassCreateSchema,
  schoolClassRosterSchema,
  schoolClassStatusSchema,
} from "./school-classes.js";

const firstStudent = "9f25e0b0-7f54-44ee-9c23-100a9cbf1301";

describe("school classes", () => {
  it("accepts academic-year classes and multi-student rosters", () => {
    assert.equal(schoolClassCreateSchema.safeParse({
      name: "JSS2 Blue",
      academicYear: "2026/2027",
    }).success, true);
    assert.equal(schoolClassRosterSchema.safeParse({ studentIds: [firstStudent] }).success, true);
    assert.equal(schoolClassRosterSchema.safeParse({ studentIds: [] }).success, true);
    assert.equal(schoolClassStatusSchema.safeParse({ status: "archived" }).success, true);
  });

  it("rejects malformed years, duplicate roster entries, and unsupported states", () => {
    assert.equal(schoolClassCreateSchema.safeParse({
      name: "JSS2 Blue",
      academicYear: "2026/2028",
    }).success, false);
    assert.equal(schoolClassRosterSchema.safeParse({ studentIds: [firstStudent, firstStudent] }).success, false);
    assert.equal(schoolClassStatusSchema.safeParse({ status: "deleted" }).success, false);
  });
});
