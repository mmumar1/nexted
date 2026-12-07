import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  lessonContentBlocksSchema,
  lessonContentForSpeech,
  splitInlineLessonContent,
} from "./lesson-content.js";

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

  it("splits inline video markers while preserving surrounding lesson text", () => {
    assert.deepEqual(splitInlineLessonContent(
      "First paragraph.\n\n{{video:https://youtu.be/abc123}}\n\nSecond paragraph.",
    ), [
      { type: "text", content: "First paragraph.\n\n" },
      { type: "video", url: "https://youtu.be/abc123" },
      { type: "text", content: "\n\nSecond paragraph." },
    ]);
    assert.deepEqual(splitInlineLessonContent("No video here."), [
      { type: "text", content: "No video here." },
    ]);
  });

  it("omits inline video markers from narration", () => {
    assert.equal(
      lessonContentForSpeech("Before.\n\n{{video:https://youtu.be/abc123}}\n\nAfter."),
      "Before.\n\nAfter.",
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

  it("limits interactive card text to copy that fits the portrait layout", () => {
    assert.equal(lessonContentBlocksSchema.safeParse([
      { type: "reveal", title: "p".repeat(120), content: "e".repeat(400) },
      { type: "flashcard", front: "f".repeat(120), back: "a".repeat(400) },
    ]).success, true);
    assert.equal(lessonContentBlocksSchema.safeParse([
      { type: "reveal", title: "p".repeat(121), content: "Explanation." },
    ]).success, false);
    assert.equal(lessonContentBlocksSchema.safeParse([
      { type: "reveal", title: "Prompt", content: "e".repeat(401) },
    ]).success, false);
    assert.equal(lessonContentBlocksSchema.safeParse([
      { type: "flashcard", front: "f".repeat(121), back: "Answer." },
    ]).success, false);
    assert.equal(lessonContentBlocksSchema.safeParse([
      { type: "flashcard", front: "Front", back: "a".repeat(401) },
    ]).success, false);
  });

  it("enforces the total lesson content limit after per-card limits", () => {
    const withinLimit = lessonContentBlocksSchema.safeParse(
      Array.from({ length: 57 }, () => ({ type: "flashcard" as const, front: "f".repeat(120), back: "a".repeat(400) })),
    );
    const overLimit = lessonContentBlocksSchema.safeParse(
      Array.from({ length: 58 }, () => ({ type: "flashcard" as const, front: "f".repeat(120), back: "a".repeat(400) })),
    );

    assert.equal(withinLimit.success, true);
    assert.equal(overLimit.success, false);
  });
});
