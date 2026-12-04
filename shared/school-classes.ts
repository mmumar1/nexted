import { z } from "zod";

export const schoolClassCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  academicYear: z.string().trim().regex(/^\d{4}\/\d{4}$/),
}).refine((value) => {
  const [start, end] = value.academicYear.split("/").map(Number);
  return end === start + 1;
}, {
  message: "Academic year must be consecutive, such as 2026/2027.",
  path: ["academicYear"],
});

export const schoolClassRosterSchema = z.object({
  studentIds: z.array(z.string().uuid()).max(500),
}).superRefine(({ studentIds }, context) => {
  if (new Set(studentIds).size !== studentIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["studentIds"],
      message: "Each student can be selected only once.",
    });
  }
});

export const schoolClassStatusSchema = z.object({
  status: z.enum(["active", "archived"]),
});

export interface SchoolClass {
  id: string;
  school_id: string;
  name: string;
  academic_year: string;
  status: "active" | "archived";
  created_by: string;
  created_at: string;
  updated_at: string;
  student_ids?: string[];
}
