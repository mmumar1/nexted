import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  OFFLINE_LESSON_VALIDITY_SECONDS,
  offlineLessonPayloadSchema,
  offlineLessonSourceSchema,
} from "./offline-lessons.js";

const userId = "c1b22c7f-84ca-4522-a7f5-e8dc38cb6b99";
const courseId = "eb9ca87b-24e3-48bb-9115-36f57fdb42dd";
const moduleId = "0b415c2e-6b9f-4203-a73f-f9a2c2d94fe7";

describe("offline lesson bundles", () => {
  it("accepts public and school lesson sources", () => {
    assert.equal(offlineLessonSourceSchema.safeParse({ kind: "public", courseId: "course-1", moduleId: "module-1" }).success, true);
    assert.equal(offlineLessonSourceSchema.safeParse({
      kind: "school",
      schoolId: courseId,
      courseId,
      moduleId,
    }).success, true);
    assert.equal(offlineLessonSourceSchema.safeParse({ kind: "school", courseId, moduleId }).success, false);
  });

  it("validates the seven-day authorized lesson payload", () => {
    const result = offlineLessonPayloadSchema.safeParse({
      ownerUserId: userId,
      source: { kind: "public", courseId: "course-1", moduleId: "module-1" },
      courseTitle: "Science",
      lessonTitle: "Measurement",
      content: "Lesson text",
      contentBlocks: [{ type: "objective", content: "Describe measurement." }],
      imageUrl: null,
      imageAlt: null,
      duration: 20,
      validatedAt: "2026-12-06T14:00:00.000Z",
      validForSeconds: OFFLINE_LESSON_VALIDITY_SECONDS,
      contentHash: "a".repeat(64),
    });
    assert.equal(result.success, true);
    assert.equal(offlineLessonPayloadSchema.safeParse({
      ownerUserId: userId,
      source: { kind: "public", courseId: "course-1", moduleId: "module-1" },
      courseTitle: "Science",
      lessonTitle: "Measurement",
      content: "Lesson text",
      contentBlocks: null,
      imageUrl: null,
      imageAlt: null,
      duration: 20,
      validatedAt: "2026-12-06T14:00:00.000Z",
      validForSeconds: 60,
      contentHash: "a".repeat(64),
    }).success, false);
  });
});
