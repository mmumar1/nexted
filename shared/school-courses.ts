import { z } from "zod";
import { courseImportModuleSchema, courseImportPayloadSchema } from "./course-import.js";
import { lessonContentBlocksSchema, type LessonContentBlock } from "./lesson-content.js";
import { quizQuestionSchema, youtubeVideoUrlSchema } from "./schema.js";
import type { QuizQuestion } from "./schema.js";

export const schoolPrivateCourseCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(2_000),
  modules: z.array(courseImportModuleSchema).min(2).max(200),
  studentIds: z.array(z.string().uuid()).max(500).default([]),
  classIds: z.array(z.string().uuid()).max(200).default([]),
}).superRefine((course, context) => {
  const studentIds = new Set(course.studentIds);
  if (studentIds.size !== course.studentIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["studentIds"],
      message: "Each student can be assigned only once.",
    });
  }
  if (new Set(course.classIds).size !== course.classIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["classIds"],
      message: "Each class can be assigned only once.",
    });
  }
  if (!course.studentIds.length && !course.classIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["studentIds"],
      message: "Assign the course to at least one student or class.",
    });
  }

  const courseValidation = courseImportPayloadSchema.safeParse(course);
  if (courseValidation.success) return;

  for (const issue of courseValidation.error.issues) {
    context.addIssue({ ...issue, path: issue.path });
  }
});

export const schoolPrivateCourseUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().min(1).max(2_000).optional(),
}).refine((course) => course.title !== undefined || course.description !== undefined, {
  message: "Update at least one course field.",
});

export const schoolPrivateCourseStatusSchema = z.object({
  status: z.enum(["published", "archived"]),
});

export const schoolPrivateCourseRosterSchema = z.object({
  studentIds: z.array(z.string().uuid()).max(500),
}).superRefine(({ studentIds }, context) => {
  if (new Set(studentIds).size !== studentIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["studentIds"],
      message: "Each student can be assigned only once.",
    });
  }
});

export const schoolCourseStudentSearchSchema = z.object({
  search: z.string().trim().max(100).default(""),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export const schoolCourseStudentLookupSchema = z.object({
  emails: z.array(z.string().trim().email().max(320)).max(5_000),
});

export const schoolCourseAccessRequestReviewSchema = z.object({
  decision: z.enum(["approve", "deny"]),
});

export const schoolPrivateCourseClassTargetsSchema = z.object({
  classIds: z.array(z.string().uuid()).max(200),
}).superRefine(({ classIds }, context) => {
  if (new Set(classIds).size !== classIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["classIds"],
      message: "Each class can be assigned only once.",
    });
  }
});

export const schoolPrivateCourseQuizQuestionSchema = quizQuestionSchema.extend({
  id: z.string().uuid(),
  question: z.string().trim().min(1).max(10_000),
  options: z.array(z.string().trim().min(1).max(2_000)).length(4),
  explanation: z.string().trim().max(10_000).optional(),
});

export const schoolPrivateCourseQuizSaveSchema = z.object({
  title: z.string().trim().min(1).max(200),
  passScore: z.number().int().min(1).max(100).default(70),
  questions: z.array(schoolPrivateCourseQuizQuestionSchema).min(5, "A lesson quiz needs at least 5 questions.").max(50),
}).superRefine(({ questions }, context) => {
  if (new Set(questions.map((question) => question.id)).size !== questions.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["questions"],
      message: "Each quiz question must have a unique ID.",
    });
  }
});

export const schoolPrivateCourseQuizSubmissionSchema = z.object({
  answers: z.record(z.string().uuid(), z.number().int().min(1).max(4)).refine(
    (answers) => Object.keys(answers).length <= 50,
    "A quiz submission can contain at most 50 answers.",
  ),
});

export type SchoolPrivateCourseQuizQuestion = QuizQuestion & { id: string };
export type SchoolPrivateCourseQuizSave = z.infer<typeof schoolPrivateCourseQuizSaveSchema>;

export interface SchoolPrivateCourseQuizSummary {
  id: string;
  course_id: string;
  module_id: string;
  title: string;
  pass_score: number;
  questions: SchoolPrivateCourseQuizQuestion[];
  status: "published" | "archived";
  created_at: string;
  updated_at: string;
}

export type SchoolPrivateCourseQuizLearnerQuestion = Omit<
  SchoolPrivateCourseQuizQuestion,
  "correctAnswer" | "correctAnswerBase"
>;

export type SchoolPrivateCourseQuizLearnerSummary = Omit<
  SchoolPrivateCourseQuizSummary,
  "questions"
> & {
  questions: SchoolPrivateCourseQuizLearnerQuestion[];
};

export interface SchoolPrivateCourseQuizAttemptSummary {
  id: string;
  score: number;
  total_questions: number;
  passed: boolean;
  attempted_at: string;
}

export interface SchoolPrivateCourseQuizReviewItem {
  id: string;
  question: string;
  options: string[];
  selected_answer: number | null;
  correct_answer: number;
  explanation?: string | null;
}

export interface SchoolPrivateCourseQuizAttemptResult {
  id: string;
  score: number;
  totalQuestions: number;
  passed: boolean;
  passScore: number;
  attemptedAt: string;
  review: SchoolPrivateCourseQuizReviewItem[];
}

export interface SchoolPrivateCourseLessonProgress {
  moduleId: string;
  title: string;
  order: number;
  completedAt: string | null;
  quizAttemptCount: number;
  latestScore: number | null;
  latestTotal: number | null;
  latestPassed: boolean | null;
  quizPassed: boolean;
}

export interface SchoolPrivateCourseStudentProgress {
  studentId: string;
  fullName: string;
  completedLessons: number;
  totalLessons: number;
  progressPercent: number;
  lessons: SchoolPrivateCourseLessonProgress[];
}

export const schoolPrivateCourseModuleUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  sortOrder: z.number().int().min(1).max(1000).optional(),
  content: z.string().max(30_000).optional(),
  contentBlocks: lessonContentBlocksSchema.nullable().optional(),
  videoUrls: z.array(youtubeVideoUrlSchema).max(5).optional(),
  durationMinutes: z.number().int().min(1).max(1000).optional(),
}).refine((module) => Object.keys(module).length > 0, {
  message: "Update at least one module field.",
});

export type SchoolPrivateCourseCreate = z.infer<typeof schoolPrivateCourseCreateSchema>;

export interface SchoolPrivateCourseSummary {
  id: string;
  school_id: string;
  title: string;
  description: string;
  status: "published" | "archived";
  created_by: string;
  created_at: string;
  updated_at: string;
  student_access?: "assigned" | "pending" | "available" | "seat_required";
}

export interface SchoolPrivateCourseAccessRequest {
  id: string;
  student_id: string;
  requested_at: string;
  student_name: string;
  student_email: string;
}

export interface SchoolCourseStudentPage {
  students: Array<{
    userId: string;
    fullName: string;
    email: string;
  }>;
  total: number;
  offset: number;
  limit: number;
}

export interface SchoolPrivateCourseModule {
  id: string;
  course_id: string;
  title: string;
  sort_order: number;
  content: string;
  content_blocks: LessonContentBlock[] | null;
  video_urls: string[];
  parent_module_id: string | null;
  duration_minutes: number;
}
