import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  schoolPrivateCourseCreateSchema,
  schoolPrivateCourseClassTargetsSchema,
  schoolCourseAccessRequestReviewSchema,
  schoolCourseStudentLookupSchema,
  schoolCourseStudentSearchSchema,
  schoolPrivateCourseQuizSaveSchema,
  schoolPrivateCourseQuizSubmissionSchema,
  schoolPrivateCourseModuleUpdateSchema,
  schoolPrivateCourseRosterSchema,
  schoolPrivateCourseStatusSchema,
  schoolPrivateCourseUpdateSchema,
} from "./school-courses.js";

const studentId = "9f25e0b0-7f54-44ee-9c23-100a9cbf1301";

describe("school private course input", () => {
  it("accepts a module tree with interactive content and assigned students", () => {
    const result = schoolPrivateCourseCreateSchema.safeParse({
      title: "Cell Biology",
      description: "A private school course.",
      studentIds: [studentId],
      modules: [
        { title: "Cells", order: 1, content: "", contentBlocks: [], videoUrls: [], parentIndex: null },
        {
          title: "Cell energy",
          order: 1,
          content: "Mitochondria make usable energy for the cell.",
          contentBlocks: [{ type: "flashcard", front: "Mitochondria", back: "Cell energy-producing organelle." }],
          videoUrls: [],
          parentIndex: 0,
        },
      ],
    });

    assert.equal(result.success, true);
  });

  it("rejects duplicated student assignments and invalid module relationships", () => {
    const duplicateStudents = schoolPrivateCourseCreateSchema.safeParse({
      title: "Cell Biology",
      description: "A private school course.",
      studentIds: [studentId, studentId],
      modules: [
        { title: "Cells", order: 1, content: "", videoUrls: [], parentIndex: null },
        { title: "Cell energy", order: 1, content: "Lesson", videoUrls: [], parentIndex: 0 },
      ],
    });
    const invalidParent = schoolPrivateCourseCreateSchema.safeParse({
      title: "Cell Biology",
      description: "A private school course.",
      studentIds: [studentId],
      modules: [
        { title: "Cells", order: 1, content: "", videoUrls: [], parentIndex: null },
        { title: "Cell energy", order: 1, content: "Lesson", videoUrls: [], parentIndex: 1 },
      ],
    });

    assert.equal(duplicateStudents.success, false);
    assert.equal(invalidParent.success, false);
  });

  it("allows class-only assignments and requires a unique student or class target", () => {
    const classOnly = schoolPrivateCourseCreateSchema.safeParse({
      title: "Cell Biology",
      description: "A private school course.",
      classIds: ["04a1bba8-3049-445e-b2b9-7f562dc401c9"],
      modules: [
        { title: "Cells", order: 1, content: "", videoUrls: [], parentIndex: null },
        { title: "Cell energy", order: 1, content: "Lesson", videoUrls: [], parentIndex: 0 },
      ],
    });
    const noTargets = schoolPrivateCourseCreateSchema.safeParse({
      title: "Cell Biology",
      description: "A private school course.",
      modules: [
        { title: "Cells", order: 1, content: "", videoUrls: [], parentIndex: null },
        { title: "Cell energy", order: 1, content: "Lesson", videoUrls: [], parentIndex: 0 },
      ],
    });
    const duplicateClasses = schoolPrivateCourseCreateSchema.safeParse({
      title: "Cell Biology",
      description: "A private school course.",
      classIds: ["04a1bba8-3049-445e-b2b9-7f562dc401c9", "04a1bba8-3049-445e-b2b9-7f562dc401c9"],
      modules: [
        { title: "Cells", order: 1, content: "", videoUrls: [], parentIndex: null },
        { title: "Cell energy", order: 1, content: "Lesson", videoUrls: [], parentIndex: 0 },
      ],
    });

    assert.equal(classOnly.success, true);
    assert.equal(noTargets.success, false);
    assert.equal(duplicateClasses.success, false);
    assert.equal(schoolPrivateCourseClassTargetsSchema.safeParse({
      classIds: ["04a1bba8-3049-445e-b2b9-7f562dc401c9", "04a1bba8-3049-445e-b2b9-7f562dc401c9"],
    }).success, false);
    assert.equal(schoolPrivateCourseClassTargetsSchema.safeParse({ classIds: [] }).success, true);
  });

  it("validates post-creation course, module, status, and roster updates", () => {
    assert.equal(schoolPrivateCourseUpdateSchema.safeParse({ title: "Updated title" }).success, true);
    assert.equal(schoolPrivateCourseUpdateSchema.safeParse({}).success, false);
    assert.equal(schoolPrivateCourseStatusSchema.safeParse({ status: "archived" }).success, true);
    assert.equal(schoolPrivateCourseStatusSchema.safeParse({ status: "deleted" }).success, false);
    assert.equal(schoolPrivateCourseModuleUpdateSchema.safeParse({
      title: "New lesson title",
      contentBlocks: [
        { type: "objective", content: "Explain the key idea." },
        { type: "takeaway", content: "Remember the main point." },
        { type: "source", content: "[Reference](https://example.com/reference)" },
        { type: "flashcard", front: "Question", back: "Answer" },
      ],
    }).success, true);
    assert.equal(schoolPrivateCourseModuleUpdateSchema.safeParse({}).success, false);
    assert.equal(schoolPrivateCourseRosterSchema.safeParse({ studentIds: [studentId, studentId] }).success, false);
    assert.equal(schoolPrivateCourseRosterSchema.safeParse({ studentIds: [] }).success, true);
  });

  it("validates paginated eligible-student searches and exact-email CSV lookups", () => {
    assert.deepEqual(schoolCourseStudentSearchSchema.parse({}), {
      search: "",
      offset: 0,
      limit: 25,
    });
    assert.equal(schoolCourseStudentSearchSchema.safeParse({ search: "  Ada  ", offset: "25", limit: "50" }).success, true);
    assert.equal(schoolCourseStudentSearchSchema.safeParse({ offset: "-1" }).success, false);
    assert.equal(schoolCourseStudentSearchSchema.safeParse({ limit: "51" }).success, false);
    assert.equal(schoolCourseStudentLookupSchema.safeParse({ emails: ["learner@example.com"] }).success, true);
    assert.equal(schoolCourseStudentLookupSchema.safeParse({ emails: ["not-an-email"] }).success, false);
    assert.equal(schoolCourseAccessRequestReviewSchema.safeParse({ decision: "approve" }).success, true);
    assert.equal(schoolCourseAccessRequestReviewSchema.safeParse({ decision: "pending" }).success, false);
  });

  it("validates private-course quiz questions and answer submissions", () => {
    const quizQuestion = {
      id: "2dacdd45-560d-4c45-8cd2-638fceccdd62",
      question: "Which organelle produces cellular energy?",
      options: ["Nucleus", "Mitochondrion", "Ribosome", "Vacuole"],
      correctAnswer: 2,
      explanation: "Mitochondria produce most usable cellular energy.",
    };
    const quizQuestions = Array.from({ length: 5 }, (_, index) => ({
      ...quizQuestion,
      id: `2dacdd45-560d-4c45-8cd2-638fceccdd6${index}`,
    }));
    assert.equal(schoolPrivateCourseQuizSaveSchema.safeParse({
      title: "Cell quiz",
      questions: quizQuestions,
    }).success, true);
    assert.equal(schoolPrivateCourseQuizSaveSchema.safeParse({
      title: "Cell quiz",
      questions: quizQuestions.slice(0, 4),
    }).success, false);
    assert.equal(schoolPrivateCourseQuizSaveSchema.safeParse({
      title: "Cell quiz",
      questions: [quizQuestion, quizQuestion, ...quizQuestions.slice(2)],
    }).success, false);
    assert.equal(schoolPrivateCourseQuizSaveSchema.safeParse({
      title: "Cell quiz",
      questions: quizQuestions.map((question, index) => index ? question : { ...question, question: " " }),
    }).success, false);
    assert.equal(schoolPrivateCourseQuizSaveSchema.safeParse({
      title: "Cell quiz",
      passScore: 101,
      questions: quizQuestions,
    }).success, false);
    assert.equal(schoolPrivateCourseQuizSubmissionSchema.safeParse({
      answers: { [quizQuestion.id]: 2 },
    }).success, true);
    assert.equal(schoolPrivateCourseQuizSubmissionSchema.safeParse({
      answers: { [quizQuestion.id]: 5 },
    }).success, false);
  });
});
