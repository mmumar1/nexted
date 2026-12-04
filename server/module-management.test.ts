import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MemStorage } from "./storage.js";

describe("module deletion", () => {
  it("deletes a module tree and cascades learner progress and quizzes", async () => {
    const storage = new MemStorage();
    const course = await storage.createCourse({
      title: "Science",
      description: "Course description",
      accessCode: "",
      instructorId: "instructor-id",
    });
    const section = await storage.createModule({
      courseId: course.id,
      title: "Living things",
      order: 1,
      content: "",
      parentModuleId: null,
    });
    const lesson = await storage.createModule({
      courseId: course.id,
      title: "Cells",
      order: 1,
      content: "Cells are the basic units of life.",
      parentModuleId: section.id,
    });
    const otherSection = await storage.createModule({
      courseId: course.id,
      title: "Matter",
      order: 2,
      content: "",
      parentModuleId: null,
    });
    const quiz = await storage.createQuiz({
      moduleId: lesson.id,
      title: "Cell quiz",
      questions: "[]",
      passScore: 70,
    });
    await storage.createQuizAttempt({
      userId: "learner-id",
      quizId: quiz.id,
      score: 1,
      totalQuestions: 1,
      passed: true,
    });
    await storage.markModuleComplete({ userId: "learner-id", moduleId: lesson.id });

    assert.equal(await storage.deleteModule(section.id), true);
    assert.equal(await storage.getModule(section.id), undefined);
    assert.equal(await storage.getModule(lesson.id), undefined);
    assert.ok(await storage.getModule(otherSection.id));
    assert.equal(await storage.getQuiz(quiz.id), undefined);
    assert.deepEqual(await storage.getQuizAttempts("learner-id", quiz.id), []);
    assert.equal(await storage.isModuleCompleted("learner-id", lesson.id), false);

    const finalSection = await storage.createModule({
      courseId: course.id,
      title: "Energy",
      order: 3,
      content: "",
      parentModuleId: null,
    });
    const finalLesson = await storage.createModule({
      courseId: course.id,
      title: "Heat",
      order: 1,
      content: "Heat is energy transfer.",
      parentModuleId: finalSection.id,
    });
    await storage.deleteModule(finalLesson.id);
    assert.equal(await storage.getModule(finalSection.id), undefined);

    const sharedSection = await storage.createModule({
      courseId: course.id,
      title: "Climate",
      order: 4,
      content: "",
      parentModuleId: null,
    });
    const firstLesson = await storage.createModule({
      courseId: course.id,
      title: "Weather",
      order: 1,
      content: "Weather is short-term.",
      parentModuleId: sharedSection.id,
    });
    const secondLesson = await storage.createModule({
      courseId: course.id,
      title: "Climate patterns",
      order: 2,
      content: "Climate describes long-term patterns.",
      parentModuleId: sharedSection.id,
    });
    await storage.deleteModule(firstLesson.id);
    assert.ok(await storage.getModule(sharedSection.id));
    assert.ok(await storage.getModule(secondLesson.id));
  });
});
