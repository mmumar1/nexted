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

export const schoolClassJoinCodeSchema = z.object({
  code: z.string().trim().min(8).max(80),
});

export const schoolClassJoinRequestReviewSchema = z.object({
  decision: z.enum(["approve", "deny"]),
});

export interface SchoolClassJoinRequest {
  id: string;
  class_id: string;
  class_name: string;
  academic_year: string;
  student_id: string;
  student_name: string;
  student_email: string;
  requested_at: string;
}

export function parseSchoolClassRosterCsv(csv: string): { emails: string[]; invalidRows: number } {
  const rows = csv.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => {
    const cells: string[] = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"') {
        if (quoted && line[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
      } else if (character === "," && !quoted) {
        cells.push(cell.trim());
        cell = "";
      } else {
        cell += character;
      }
    }
    cells.push(cell.trim());
    return cells;
  }).filter((cells) => cells.some((cell) => cell.length > 0));

  if (!rows.length) return { emails: [], invalidRows: 0 };

  const emailColumn = rows[0].findIndex((cell) => cell.trim().toLowerCase() === "email");
  const hasHeader = emailColumn >= 0;
  const column = hasHeader ? emailColumn : 0;
  const emails = new Set<string>();
  let invalidRows = 0;

  for (const row of rows.slice(hasHeader ? 1 : 0)) {
    const email = row[column]?.trim().toLowerCase() ?? "";
    if (!z.string().email().safeParse(email).success) {
      invalidRows += 1;
      continue;
    }
    emails.add(email);
  }

  return { emails: Array.from(emails), invalidRows };
}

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
