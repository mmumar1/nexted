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

const objectiveBlockSchema = z.object({
  type: z.literal("objective"),
  content: z.string().trim().min(1).max(1_200),
});

const takeawayBlockSchema = z.object({
  type: z.literal("takeaway"),
  content: z.string().trim().min(1).max(1_000),
});

const sourceBlockSchema = z.object({
  type: z.literal("source"),
  content: z.string().trim().min(1).max(1_500),
});

export const lessonContentBlockSchema = z.discriminatedUnion("type", [
  revealBlockSchema,
  flashcardBlockSchema,
  objectiveBlockSchema,
  takeawayBlockSchema,
  sourceBlockSchema,
]);

export const lessonContentBlocksSchema = z.array(lessonContentBlockSchema).max(100).superRefine((blocks, context) => {
  const totalCharacters = blocks.reduce((total, block) => {
    if (block.type === "reveal") return total + block.title.length + block.content.length;
    if (block.type === "flashcard") return total + block.front.length + block.back.length;
    return total + block.content.length;
  }, 0);

  if (totalCharacters > 30_000) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Lesson content blocks exceed the 30,000-character limit.",
    });
  }

  if (blocks.filter((block) => block.type === "objective").length > 1) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A lesson can have only one learning objective.",
    });
  }
  if (blocks.filter((block) => block.type === "takeaway").length > 10) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A lesson can have at most 10 key takeaways.",
    });
  }
  if (blocks.filter((block) => block.type === "source").length > 20) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A lesson can have at most 20 sources.",
    });
  }
});

export type LessonContentBlock = z.infer<typeof lessonContentBlockSchema>;

export function lessonContentForSpeech(
  content: string,
  blocks?: LessonContentBlock[] | null,
): string {
  const objective = blocks?.find((block) => block.type === "objective");
  const takeaways = blocks?.filter((block) => block.type === "takeaway") ?? [];
  const sources = blocks?.filter((block) => block.type === "source") ?? [];

  return [
    objective?.type === "objective" ? `Learning objective: ${objective.content}` : "",
    content,
    takeaways.length ? `Key takeaways:\n${takeaways.map((block) => block.content).join("\n")}` : "",
    sources.length ? `Sources:\n${sources.map((block) => block.content).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}
