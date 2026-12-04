import { z } from "zod";

const resourceFileSchema = z.object({
  name: z.string().trim().min(1).max(180),
  contentBase64: z.string().min(1).max(4_200_000),
});

export const schoolResourceCreateSchema = z.object({
  type: z.enum(["material", "assignment"]),
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().max(30_000).default(""),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  file: resourceFileSchema.optional(),
  studentIds: z.array(z.string().uuid()).max(500).default([]),
  classIds: z.array(z.string().uuid()).max(200).default([]),
}).superRefine((resource, context) => {
  if (new Set(resource.studentIds).size !== resource.studentIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["studentIds"],
      message: "Each student can be selected only once.",
    });
  }
  if (!resource.content && !resource.file) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["content"],
      message: "Add instructions or attach a PDF.",
    });
  }
  if (!resource.studentIds.length && !resource.classIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["studentIds"],
      message: "Assign the resource to at least one student or class.",
    });
  }
  if (new Set(resource.classIds).size !== resource.classIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["classIds"],
      message: "Each class can be selected only once.",
    });
  }
  if (resource.type === "material" && resource.dueAt) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["dueAt"],
      message: "Due dates are only available for assignments.",
    });
  }
});

export const schoolResourceStatusSchema = z.object({
  status: z.enum(["active", "archived"]),
});

export type SchoolResourceCreate = z.infer<typeof schoolResourceCreateSchema>;

export interface SchoolLearningResource {
  id: string;
  school_id: string;
  type: "material" | "assignment";
  title: string;
  content: string;
  file_name: string | null;
  due_at: string | null;
  status: "active" | "archived";
  created_by: string;
  created_at: string;
  updated_at: string;
  student_ids?: string[];
  class_ids?: string[];
}
