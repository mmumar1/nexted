import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lessonContentBlocksSchema } from "./lesson-content.js";

describe("lesson content blocks", () => {
  it("accepts text, reveal, and flashcard blocks", () => {
    const result = lessonContentBlocksSchema.safeParse([
      { type: "reveal", title: "Why does ice float?", content: "Ice is less dense than liquid water." },
      { type: "flashcard", front: "Mitochondria", back: "The cell's energy-producing organelle." },
    ]);

    assert.equal(result.success, true);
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
