import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getLockedSchoolLessonIds } from "./school-course-progress.js";

describe("private school lesson progression", () => {
  const lessons = [{ id: "lesson-1" }, { id: "lesson-2" }, { id: "lesson-3" }];

  it("locks only lessons after an unpassed published quiz", () => {
    const locked = getLockedSchoolLessonIds(
      lessons,
      [{ module_id: "lesson-1", status: "published" }],
      {},
    );

    assert.deepEqual([...locked], ["lesson-2", "lesson-3"]);
  });

  it("unlocks later lessons after the latest quiz is passed", () => {
    const locked = getLockedSchoolLessonIds(
      lessons,
      [{ module_id: "lesson-1", status: "published" }],
      { "lesson-1": { latestPassed: true } },
    );

    assert.deepEqual([...locked], []);
  });

  it("keeps later lessons unlocked after any passing attempt in the current revision", () => {
    const locked = getLockedSchoolLessonIds(
      lessons,
      [{ module_id: "lesson-1", status: "published" }],
      { "lesson-1": { latestPassed: false, quizPassed: true } },
    );

    assert.deepEqual([...locked], []);
  });

  it("allows the current quiz lesson and gates on a later unpassed quiz", () => {
    const locked = getLockedSchoolLessonIds(
      lessons,
      [
        { module_id: "lesson-1", status: "published" },
        { module_id: "lesson-2", status: "published" },
      ],
      {
        "lesson-1": { quizPassed: true },
        "lesson-2": { quizPassed: false },
      },
    );

    assert.deepEqual([...locked], ["lesson-3"]);
  });

  it("does not gate on archived quizzes", () => {
    const locked = getLockedSchoolLessonIds(
      lessons,
      [{ module_id: "lesson-1", status: "archived" }],
      {},
    );

    assert.deepEqual([...locked], []);
  });
});
