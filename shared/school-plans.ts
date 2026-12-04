import { z } from "zod";

export const schoolPlanIdSchema = z.enum(["basic", "pro"]);
export type SchoolPlanId = z.infer<typeof schoolPlanIdSchema>;

export const SCHOOL_PLANS = {
  basic: {
    name: "School Basic",
    amountPerTerm: 50_000,
    includedStudents: 200,
    includedTeachers: 2,
  },
  pro: {
    name: "School Pro",
    amountPerTerm: 120_000,
    includedStudents: 500,
    includedTeachers: 10,
  },
} as const;

export const SCHOOL_STUDENT_ADD_ON = {
  studentsPerBlock: 50,
  amountPerBlockPerTerm: 5_000,
} as const;

export interface SchoolEntitlementCapacity {
  studentLimit: number;
  teacherLimit: number;
}

export interface SchoolInvoiceQuote {
  plan: SchoolPlanId;
  studentAddonBlocks: number;
  baseAmount: number;
  addonAmount: number;
  discountPercent: number;
  discountAmount: number;
  totalAmount: number;
}

export function getSchoolEntitlementCapacity(
  plan: SchoolPlanId,
  studentAddonBlocks: number,
): SchoolEntitlementCapacity {
  if (!Number.isInteger(studentAddonBlocks) || studentAddonBlocks < 0) {
    throw new Error("Student add-on blocks must be a non-negative integer");
  }

  return {
    studentLimit: SCHOOL_PLANS[plan].includedStudents
      + studentAddonBlocks * SCHOOL_STUDENT_ADD_ON.studentsPerBlock,
    teacherLimit: SCHOOL_PLANS[plan].includedTeachers,
  };
}

export function calculateSchoolInvoiceQuote(
  plan: SchoolPlanId,
  studentAddonBlocks: number,
  discountPercent = 0,
): SchoolInvoiceQuote {
  if (!Number.isInteger(studentAddonBlocks) || studentAddonBlocks < 0 || studentAddonBlocks > 1000) {
    throw new Error("Student add-on blocks must be between 0 and 1000");
  }
  if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new Error("Coupon discount must be between 0 and 100 percent");
  }

  const baseAmount = SCHOOL_PLANS[plan].amountPerTerm;
  const addonAmount = studentAddonBlocks * SCHOOL_STUDENT_ADD_ON.amountPerBlockPerTerm;
  const discountAmount = Math.floor(baseAmount * discountPercent / 100);

  return {
    plan,
    studentAddonBlocks,
    baseAmount,
    addonAmount,
    discountPercent,
    discountAmount,
    totalAmount: baseAmount - discountAmount + addonAmount,
  };
}
