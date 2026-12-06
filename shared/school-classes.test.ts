import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  schoolClassCreateSchema,
  schoolClassJoinCodeSchema,
  schoolClassJoinRequestReviewSchema,
  schoolClassRosterSchema,
  schoolClassStatusSchema,
  parseSchoolClassRosterCsv,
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
    assert.equal(schoolClassJoinCodeSchema.safeParse({ code: "CLASS-12345678" }).success, true);
    assert.equal(schoolClassJoinRequestReviewSchema.safeParse({ decision: "approve" }).success, true);
    assert.deepEqual(parseSchoolClassRosterCsv(
      "\uFEFFemail,name\r\nAlice@example.com,Alice\r\n\"bob@example.com\",Bob\r\nalice@example.com,Alice",
    ), {
      emails: ["alice@example.com", "bob@example.com"],
      invalidRows: 0,
    });
  });

  it("rejects malformed years, duplicate roster entries, and unsupported states", () => {
    assert.equal(schoolClassCreateSchema.safeParse({
      name: "JSS2 Blue",
      academicYear: "2026/2028",
    }).success, false);
    assert.equal(schoolClassRosterSchema.safeParse({ studentIds: [firstStudent, firstStudent] }).success, false);
    assert.equal(schoolClassStatusSchema.safeParse({ status: "deleted" }).success, false);
    assert.equal(schoolClassJoinCodeSchema.safeParse({ code: "short" }).success, false);
    assert.equal(schoolClassJoinRequestReviewSchema.safeParse({ decision: "pending" }).success, false);
    assert.deepEqual(parseSchoolClassRosterCsv("email\nnot-an-email\n"), {
      emails: [],
      invalidRows: 1,
    });
  });
});
