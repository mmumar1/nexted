import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateSchoolInvoiceQuote,
  getSchoolEntitlementCapacity,
  SCHOOL_PLANS,
  SCHOOL_STUDENT_ADD_ON,
} from "./school-plans.js";
import {
  schoolBillingCheckoutSchema,
  schoolCouponCreateSchema,
  schoolEntitlementGrantSchema,
} from "./schools.js";

describe("school plans and capacity", () => {
  it("defines Basic and Pro prices and included capacity", () => {
    assert.deepEqual(SCHOOL_PLANS.basic, {
      name: "School Basic",
      amountPerTerm: 50_000,
      includedStudents: 200,
      includedTeachers: 2,
    });
    assert.deepEqual(SCHOOL_PLANS.pro, {
      name: "School Pro",
      amountPerTerm: 120_000,
      includedStudents: 500,
      includedTeachers: 10,
    });
  });

  it("adds student capacity in paid blocks without increasing teacher capacity", () => {
    assert.deepEqual(getSchoolEntitlementCapacity("basic", 0), {
      studentLimit: 200,
      teacherLimit: 2,
    });
    assert.deepEqual(getSchoolEntitlementCapacity("basic", 2), {
      studentLimit: 300,
      teacherLimit: 2,
    });
    assert.equal(SCHOOL_STUDENT_ADD_ON.studentsPerBlock, 50);
    assert.equal(SCHOOL_STUDENT_ADD_ON.amountPerBlockPerTerm, 5_000);
    assert.throws(() => getSchoolEntitlementCapacity("pro", -1), /non-negative integer/);
  });

  it("discounts only the base plan and keeps add-on blocks at full price", () => {
    assert.deepEqual(calculateSchoolInvoiceQuote("basic", 2, 60), {
      plan: "basic",
      studentAddonBlocks: 2,
      baseAmount: 50_000,
      addonAmount: 10_000,
      discountPercent: 60,
      discountAmount: 30_000,
      totalAmount: 30_000,
    });
    assert.equal(calculateSchoolInvoiceQuote("basic", 0, 50).totalAmount, 25_000);
    assert.equal(calculateSchoolInvoiceQuote("pro", 0, 50).totalAmount, 60_000);
    assert.equal(calculateSchoolInvoiceQuote("pro", 0, 100).totalAmount, 0);
  });

  it("rejects invalid add-on and discount values", () => {
    assert.throws(() => calculateSchoolInvoiceQuote("basic", -1), /add-on blocks/);
    assert.throws(() => calculateSchoolInvoiceQuote("basic", 0, 101), /discount/);
  });

  it("validates entitlement terms and requires a reason for manual grants", () => {
    const valid = {
      plan: "basic",
      startsAt: "2026-12-01T00:00:00.000Z",
      endsAt: "2027-03-01T00:00:00.000Z",
      studentAddonBlocks: 1,
      reason: "Approved school term",
    };
    assert.equal(schoolEntitlementGrantSchema.safeParse(valid).success, true);
    assert.equal(schoolEntitlementGrantSchema.safeParse({
      ...valid,
      endsAt: valid.startsAt,
    }).success, false);
    assert.equal(schoolEntitlementGrantSchema.safeParse({
      ...valid,
      reason: "no",
    }).success, false);
  });

  it("normalizes school billing inputs and limits coupon discounts to supported values", () => {
    const checkout = schoolBillingCheckoutSchema.parse({
      plan: "basic",
      studentAddonBlocks: 1,
      couponCode: " pilot-code ",
    });
    assert.equal(checkout.couponCode, "PILOT-CODE");
    assert.equal(schoolCouponCreateSchema.safeParse({
      code: "school100",
      discountPercent: 100,
      maxUses: 5,
    }).success, true);
    assert.equal(schoolCouponCreateSchema.safeParse({
      code: "school50",
      discountPercent: 50,
    }).success, true);
    assert.equal(schoolCouponCreateSchema.safeParse({
      code: "school60",
      discountPercent: 60,
    }).success, true);
    assert.equal(schoolCouponCreateSchema.safeParse({
      code: "bad code",
      discountPercent: 101,
    }).success, false);
  });
});
