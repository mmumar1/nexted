import { z } from "zod";

const revealBlockSchema = z.object({
  type: z.literal("reveal"),
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(10_000),
});

const flashcardBlockSchema = z.object({
  type: z.literal("flashcard"),
  front: z.string().trim().min(1).max(2_000),
  back: z.string().trim().min(1).max(5_000),
});

export const lessonContentBlockSchema = z.discriminatedUnion("type", [
  revealBlockSchema,
  flashcardBlockSchema,
]);

export const lessonContentBlocksSchema = z.array(lessonContentBlockSchema).max(100).superRefine((blocks, context) => {
  const totalCharacters = blocks.reduce((total, block) => {
    if (block.type === "reveal") return total + block.title.length + block.content.length;
    return total + block.front.length + block.back.length;
  }, 0);

  if (totalCharacters > 30_000) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Lesson content blocks exceed the 30,000-character limit.",
    });
  }
});

export type LessonContentBlock = z.infer<typeof lessonContentBlockSchema>;
