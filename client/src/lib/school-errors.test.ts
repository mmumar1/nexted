import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchoolAccessIssue, getSchoolApiErrorMessage } from "./school-errors";

describe("school access errors", () => {
  it("recognizes expired school subscriptions and Pro requirements", () => {
    assert.equal(
      getSchoolAccessIssue(new Error('403: {"error":"An active school subscription is required"}')),
      "subscription",
    );
    assert.equal(
      getSchoolAccessIssue(new Error('403: {"error":"An active School Pro term is required for private courses"}')),
      "pro",
    );
  });

  it("turns subscription and authorization failures into actionable messages", () => {
    assert.match(
      getSchoolApiErrorMessage(new Error('403: {"error":"An active school subscription is required"}')),
      /school subscription is inactive/i,
    );
    assert.match(
      getSchoolApiErrorMessage(new Error('403: {"error":"You are not assigned to this school course"}')),
      /ask your school to assign it/i,
    );
    assert.match(
      getSchoolApiErrorMessage(new Error('403: {"error":"School administrator access required"}')),
      /do not have permission/i,
    );
  });

  it("preserves non-authorization API errors", () => {
    assert.equal(
      getSchoolApiErrorMessage(new Error('400: {"error":"Invalid school ID"}')),
      "Invalid school ID",
    );
  });
});
