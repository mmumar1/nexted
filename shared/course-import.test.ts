import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { courseImportPayloadSchema } from "./course-import.js";

describe("course import validation", () => {
  it("accepts appending a single module with a lesson", () => {
    const result = courseImportPayloadSchema.safeParse({
      title: "Course",
      description: "Course description",
      modules: [
        {
          title: "Module 1",
          order: 1,
          content: "",
          videoUrls: [],
          parentIndex: null,
        },
        {
          title: "Lesson 1",
          order: 1,
          content: "Lesson explanation",
          videoUrls: [],
          parentIndex: 0,
        },
      ],
    });

    assert.equal(result.success, true);
  });

  it("accepts lesson activities in the backward-compatible import payload", () => {
    const result = courseImportPayloadSchema.safeParse({
      title: "Course",
      description: "Course description",
      modules: [
        { title: "Module 1", order: 1, content: "", contentBlocks: [], videoUrls: [], parentIndex: null },
        {
          title: "Lesson 1",
          order: 1,
          content: "Lesson explanation",
          contentBlocks: [
            { type: "objective", content: "Explain the key idea." },
            { type: "takeaway", content: "Remember the main point." },
            { type: "source", content: "[Reference](https://example.com/reference)" },
            { type: "reveal", title: "Why?", content: "Because." },
            { type: "flashcard", front: "Question", back: "Answer" },
          ],
          videoUrls: [],
          parentIndex: 0,
        },
      ],
    });

    assert.equal(result.success, true);
  });

  it("rejects malformed lesson activities", () => {
    const result = courseImportPayloadSchema.safeParse({
      title: "Course",
      description: "Course description",
      modules: [
        { title: "Module 1", order: 1, content: "", videoUrls: [], parentIndex: null },
        {
          title: "Lesson 1",
          order: 1,
          content: "Lesson explanation",
          contentBlocks: [{ type: "flashcard", front: "Question", back: "" }],
          videoUrls: [],
          parentIndex: 0,
        },
      ],
    });

    assert.equal(result.success, false);
  });

  it("rejects a module without a lesson", () => {
    const result = courseImportPayloadSchema.safeParse({
      title: "Course",
      description: "Course description",
      modules: [
        {
          title: "Module 1",
          order: 1,
          content: "",
          videoUrls: [],
          parentIndex: null,
        },
      ],
    });

    assert.equal(result.success, false);
    if (!result.success) {
      assert.ok(result.error.issues.some((issue) => issue.message.includes("at least one lesson")));
    }
  });
});
