import { z } from "zod";
import { schoolPlanIdSchema } from "./school-plans.js";

export const schoolMembershipRoleSchema = z.enum(["school_admin", "teacher", "student"]);
export type SchoolMembershipRole = z.infer<typeof schoolMembershipRoleSchema>;
export const schoolSeatRoleSchema = z.enum(["student", "teacher"]);
export type SchoolSeatRole = z.infer<typeof schoolSeatRoleSchema>;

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

export const schoolEntitlementGrantSchema = z.object({
  plan: schoolPlanIdSchema,
  startsAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  endsAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  studentAddonBlocks: z.number().int().min(0).max(1000).default(0),
  reason: z.string().trim().min(5).max(500),
}).refine((value) => value.endsAt > value.startsAt, {
  message: "Term end must be after term start",
  path: ["endsAt"],
});

export type SchoolEntitlementGrant = z.infer<typeof schoolEntitlementGrantSchema>;

export const schoolSeatAssignmentSchema = z.object({
  userId: z.string().uuid(),
  role: schoolSeatRoleSchema,
});

export type SchoolSeatAssignmentInput = z.infer<typeof schoolSeatAssignmentSchema>;

export const schoolBillingCheckoutSchema = z.object({
  plan: schoolPlanIdSchema,
  studentAddonBlocks: z.number().int().min(0).max(1000).default(0),
  couponCode: z.string().trim().min(1).max(32).transform((value) => value.toUpperCase()).optional(),
});

export type SchoolBillingCheckoutInput = z.infer<typeof schoolBillingCheckoutSchema>;

export const schoolCouponCreateSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/),
  discountPercent: z.union([z.literal(50), z.literal(60), z.literal(100)]),
  maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
}).refine((value) => !value.expiresAt || new Date(value.expiresAt).getTime() > Date.now(), {
  message: "Coupon expiry must be in the future",
  path: ["expiresAt"],
});

export type SchoolCouponCreateInput = z.infer<typeof schoolCouponCreateSchema>;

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
