import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lessonContentBlocksSchema, lessonContentForSpeech } from "./lesson-content.js";

describe("lesson content blocks", () => {
  it("accepts lesson metadata, reveal, and flashcard blocks", () => {
    const result = lessonContentBlocksSchema.safeParse([
      { type: "objective", content: "Explain why ice floats." },
      { type: "takeaway", content: "Ice is less dense than liquid water." },
      { type: "source", content: "[Water density](https://example.com/density)" },
      { type: "reveal", title: "Why does ice float?", content: "Ice is less dense than liquid water." },
      { type: "flashcard", front: "Mitochondria", back: "The cell's energy-producing organelle." },
    ]);

    assert.equal(result.success, true);
  });

  it("limits objective, takeaway, and source counts", () => {
    assert.equal(lessonContentBlocksSchema.safeParse([
      { type: "objective", content: "Objective one." },
      { type: "objective", content: "Objective two." },
    ]).success, false);
    assert.equal(lessonContentBlocksSchema.safeParse(
      Array.from({ length: 11 }, (_, index) => ({ type: "takeaway" as const, content: `Takeaway ${index + 1}` })),
    ).success, false);
    assert.equal(lessonContentBlocksSchema.safeParse(
      Array.from({ length: 21 }, (_, index) => ({ type: "source" as const, content: `Source ${index + 1}` })),
    ).success, false);
  });

  it("includes structured lesson metadata in narration text", () => {
    assert.equal(
      lessonContentForSpeech("Lesson body.", [
        { type: "objective", content: "Explain the concept." },
        { type: "takeaway", content: "Remember the key idea." },
        { type: "source", content: "A trusted reference." },
      ]),
      "Learning objective: Explain the concept.\n\nLesson body.\n\nKey takeaways:\nRemember the key idea.\n\nSources:\nA trusted reference.",
    );
  });

  it("rejects incomplete or unknown interactive blocks", () => {
    assert.equal(lessonContentBlocksSchema.safeParse([
      { type: "reveal", title: "Think about it", content: "" },
    ]).success, false);
    assert.equal(lessonContentBlocksSchema.safeParse([
      { type: "accordion", title: "Unsupported", content: "Content" },
    ]).success, false);
  });

  it("enforces a total lesson content limit", () => {
    const result = lessonContentBlocksSchema.safeParse([
      { type: "flashcard", front: "x".repeat(2_000), back: "b".repeat(5_000) },
      { type: "reveal", title: "a".repeat(160), content: "b".repeat(10_000) },
      { type: "flashcard", front: "c".repeat(2_000), back: "d".repeat(5_000) },
      { type: "reveal", title: "e".repeat(160), content: "f".repeat(10_000) },
    ]);

    assert.equal(result.success, false);
  });
});
