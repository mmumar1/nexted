import { z } from "zod";
import { lessonContentBlocksSchema } from "./lesson-content.js";
import { httpImageUrlSchema } from "./schema.js";

export const OFFLINE_LESSON_VALIDITY_SECONDS = 7 * 24 * 60 * 60;
const publicContentIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);

export const offlineLessonSourceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("public"),
    courseId: publicContentIdSchema,
    moduleId: publicContentIdSchema,
  }),
  z.object({
    kind: z.literal("school"),
    schoolId: z.string().uuid(),
    courseId: z.string().uuid(),
    moduleId: z.string().uuid(),
  }),
]);

export const offlineLessonPayloadSchema = z.object({
  ownerUserId: z.string().uuid(),
  source: offlineLessonSourceSchema,
  courseTitle: z.string().trim().min(1),
  lessonTitle: z.string().trim().min(1),
  content: z.string(),
  contentBlocks: lessonContentBlocksSchema.nullable(),
  imageUrl: httpImageUrlSchema.nullable(),
  imageAlt: z.string().nullable(),
  duration: z.number().int(),
  validatedAt: z.string().datetime({ offset: true }),
  validForSeconds: z.literal(OFFLINE_LESSON_VALIDITY_SECONDS),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
});

export type OfflineLessonSource = z.infer<typeof offlineLessonSourceSchema>;
export type OfflineLessonPayload = z.infer<typeof offlineLessonPayloadSchema>;
