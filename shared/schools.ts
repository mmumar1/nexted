import { z } from "zod";

export const schoolMembershipRoleSchema = z.enum(["school_admin", "teacher", "student"]);
export type SchoolMembershipRole = z.infer<typeof schoolMembershipRoleSchema>;

export const createSchoolInvitationSchema = z.object({
  email: z.string().trim().email().max(254),
  role: z.enum(["school_admin", "teacher", "student"]),
});

export const joinSchoolWithCodeSchema = z.object({
  code: z.string().trim().min(8).max(32).regex(/^[A-Za-z0-9-]+$/),
});

export const acceptSchoolInvitationSchema = z.object({
  token: z.string().trim().min(32).max(128).regex(/^[A-Za-z0-9_-]+$/),
});

export interface CreatedSchoolInvitation {
  id: string;
  email: string;
  role: SchoolMembershipRole;
  token: string;
  expiresAt: Date;
}

export interface CreatedSchoolJoinCode {
  id: string;
  code: string;
  expiresAt: Date;
}
