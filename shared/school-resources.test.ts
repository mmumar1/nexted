import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { schoolResourceCreateSchema, schoolResourceStatusSchema } from "./school-resources.js";

const firstStudent = "9f25e0b0-7f54-44ee-9c23-100a9cbf1301";
const secondStudent = "2daf115c-efc6-40a4-b9d6-53396236f885";

describe("school learning resource input", () => {
  it("accepts notes and assignments targeted to eligible students", () => {
    const material = schoolResourceCreateSchema.safeParse({
      type: "material",
      title: "Fractions notes",
      content: "Review equivalent fractions.",
      studentIds: [firstStudent],
    });
    const assignment = schoolResourceCreateSchema.safeParse({
      type: "assignment",
      title: "Practice questions",
      content: "Complete questions 1-5.",
      dueAt: "2026-12-10T12:00:00.000Z",
      studentIds: [firstStudent, secondStudent],
    });

    assert.equal(material.success, true);
    assert.equal(assignment.success, true);
    const classTargeted = schoolResourceCreateSchema.safeParse({
      type: "material",
      title: "JSS2 Notes",
      content: "Class-wide note.",
      classIds: ["0f5ca10e-ddc8-4b99-91d2-59e8934f660d"],
    });
    assert.equal(classTargeted.success, true);
  });

  it("rejects empty resources, duplicate targets, and material due dates", () => {
    const empty = schoolResourceCreateSchema.safeParse({
      type: "material",
      title: "Empty",
      studentIds: [firstStudent],
    });
    const duplicates = schoolResourceCreateSchema.safeParse({
      type: "assignment",
      title: "Duplicate targets",
      content: "Do the work.",
      studentIds: [firstStudent, firstStudent],
    });
    const noAudience = schoolResourceCreateSchema.safeParse({
      type: "material",
      title: "Unassigned notes",
      content: "Needs a target.",
      studentIds: [],
    });
    const materialDueDate = schoolResourceCreateSchema.safeParse({
      type: "material",
      title: "Notes",
      content: "Read this.",
      dueAt: "2026-12-10T12:00:00.000Z",
      studentIds: [firstStudent],
    });

    assert.equal(empty.success, false);
    assert.equal(duplicates.success, false);
    assert.equal(noAudience.success, false);
    assert.equal(materialDueDate.success, false);
    assert.equal(schoolResourceStatusSchema.safeParse({ status: "archived" }).success, true);
    assert.equal(schoolResourceStatusSchema.safeParse({ status: "deleted" }).success, false);
  });
});
