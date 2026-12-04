import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MemStorage } from "./storage.js";
import { SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE } from "../shared/schema.js";
import type { PartnershipInterestInput } from "../shared/partnership-interest.js";

function applicationInput(schoolName: string, emailAddress: string): PartnershipInterestInput {
  return {
    schoolName,
    schoolAddress: "1 School Road, Ikeja, Lagos",
    cityOrLga: "Ikeja",
    state: "Lagos",
    schoolType: "Private",
    websiteOrSocialPage: null,
    contactName: `${schoolName} Contact`,
    contactPosition: "Principal",
    phoneNumber: "+2348012345678",
    emailAddress,
    preferredCommunication: "Email",
    studentCount: "Below 100",
    classesAvailable: "Both",
    usesDigitalLearning: "Yes",
    digitalLearningDetails: null,
    areasOfInterest: ["Structured digital courses"],
    otherInterest: null,
    challengesAndNeeds: "Improve access to digital learning",
    partnershipArrangement: "Digital Learning Partner",
    partnershipValue: "Reliable learning tools for students",
    orientationInterest: "Yes",
    followUpPeriod: null,
    additionalComments: null,
    acknowledged: true,
  };
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function basicEntitlement() {
  const now = Date.now();
  return {
    plan: "basic" as const,
    startsAt: new Date(now - 60_000),
    endsAt: new Date(now + 30 * 24 * 60 * 60 * 1000),
    studentAddonBlocks: 0,
    reason: "Test school term entitlement",
  };
}

describe("school partnerships and affiliations", () => {
  it("approves separate school workspaces and lets a learner join multiple schools", async () => {
    const storage = new MemStorage();
    const reviewer = await storage.createUser({
      email: "reviewer@example.com",
      password: "password",
      fullName: "Learnpedia Admin",
      role: "super_admin",
    });
    const firstContact = await storage.createUser({
      email: "first-contact@example.com",
      password: "password",
      fullName: "First School Admin",
      role: "student",
    });
    const secondContact = await storage.createUser({
      email: "second-contact@example.com",
      password: "password",
      fullName: "Second School Admin",
      role: "student",
    });
    const learner = await storage.createUser({
      email: "learner@example.com",
      password: "password",
      fullName: "Learner",
      role: "student",
    });

    await storage.createPartnershipInterest(applicationInput("First School", firstContact.email));
    await storage.createPartnershipInterest(applicationInput("Second School", secondContact.email));
    const applications = await storage.getPartnershipInterests();
    const firstApplication = applications.find((application) => application.schoolName === "First School");
    const secondApplication = applications.find((application) => application.schoolName === "Second School");
    assert.ok(firstApplication);
    assert.ok(secondApplication);
    const firstSchool = await storage.approveSchoolPartnership(firstApplication.id, reviewer.id);
    const secondSchool = await storage.approveSchoolPartnership(secondApplication.id, reviewer.id);
    await storage.grantSchoolEntitlement(firstSchool.id, reviewer.id, basicEntitlement());
    await storage.grantSchoolEntitlement(secondSchool.id, reviewer.id, basicEntitlement());

    const firstCode = "FIRST-SCHOOL-CODE";
    const secondCode = "SECOND-SCHOOL-CODE";
    const expiresAt = new Date(Date.now() + 60_000);
    await storage.createSchoolJoinCode(firstSchool.id, firstContact.id, hash(firstCode), expiresAt);
    await storage.joinSchoolWithCode(hash(firstCode), learner.id);
    await storage.createSchoolJoinCode(secondSchool.id, secondContact.id, hash(secondCode), expiresAt);
    await storage.joinSchoolWithCode(hash(secondCode), learner.id);

    assert.equal((await storage.joinSchoolWithCode(hash(firstCode), firstContact.id)).role, "school_admin");
    const replacementCode = "FIRST-SCHOOL-REPLACEMENT";
    await storage.createSchoolJoinCode(firstSchool.id, firstContact.id, hash(replacementCode), expiresAt);
    await assert.rejects(storage.joinSchoolWithCode(hash(firstCode), learner.id), /invalid, expired, or revoked/);
    await storage.joinSchoolWithCode(hash(replacementCode), learner.id);
    const expiredCode = "EXPIRED-CODE";
    await storage.createSchoolJoinCode(
      secondSchool.id,
      secondContact.id,
      hash(expiredCode),
      new Date(Date.now() - 1),
    );
    await assert.rejects(storage.joinSchoolWithCode(hash(expiredCode), learner.id), /invalid, expired, or revoked/);

    const affiliations = await storage.getUserSchools(learner.id);
    assert.equal(affiliations.length, 2);
    assert.deepEqual(new Set(affiliations.map((school) => school.name)), new Set(["First School", "Second School"]));
    assert.equal((await storage.getUser(firstContact.id))?.role, "student");
    assert.equal((await storage.getSchoolMembership(firstSchool.id, firstContact.id))?.role, "school_admin");
  });

  it("binds invitations to the invited email and supports leaving without deleting the account", async () => {
    const storage = new MemStorage();
    const reviewer = await storage.createUser({
      email: "reviewer@example.com",
      password: "password",
      fullName: "Learnpedia Admin",
      role: "super_admin",
    });
    const owner = await storage.createUser({
      email: "owner@example.com",
      password: "password",
      fullName: "School Admin",
      role: "student",
    });
    const invitedUser = await storage.createUser({
      email: "teacher@example.com",
      password: "password",
      fullName: "Teacher",
      role: "student",
    });
    const differentUser = await storage.createUser({
      email: "other@example.com",
      password: "password",
      fullName: "Other",
      role: "student",
    });
    await storage.createPartnershipInterest(applicationInput("School", owner.email));
    const [application] = await storage.getPartnershipInterests();
    assert.ok(application);
    const school = await storage.approveSchoolPartnership(application.id, reviewer.id);
    await storage.grantSchoolEntitlement(school.id, reviewer.id, basicEntitlement());
    const rawToken = "single-use-school-invitation-token";
    await storage.createSchoolInvitation(
      school.id,
      invitedUser.email,
      "teacher",
      owner.id,
      hash(rawToken),
      new Date(Date.now() + 60_000),
    );

    await assert.rejects(
      storage.acceptSchoolInvitation(hash(rawToken), differentUser.id),
      /Sign in with the email address/,
    );
    assert.equal((await storage.acceptSchoolInvitation(hash(rawToken), invitedUser.id)).role, "teacher");
    await assert.rejects(
      storage.acceptSchoolInvitation(hash(rawToken), invitedUser.id),
      /invalid, expired, or already used/,
    );

    const removalToken = "invitation-for-member-to-remove";
    await storage.createSchoolInvitation(
      school.id,
      differentUser.email,
      "student",
      owner.id,
      hash(removalToken),
      new Date(Date.now() + 60_000),
    );
    await storage.acceptSchoolInvitation(hash(removalToken), differentUser.id);
    assert.equal(await storage.removeSchoolMember(school.id, differentUser.id), true);
    assert.deepEqual(await storage.getUserSchools(differentUser.id), []);

    assert.equal(await storage.leaveSchool(school.id, invitedUser.id), true);
    assert.equal((await storage.getUser(invitedUser.id))?.email, invitedUser.email);
    assert.deepEqual(await storage.getUserSchools(invitedUser.id), []);
  });

  it("does not approve an application until its contact has an account", async () => {
    const storage = new MemStorage();
    const reviewer = await storage.createUser({
      email: "reviewer@example.com",
      password: "password",
      fullName: "Learnpedia Admin",
      role: "super_admin",
    });
    await storage.createPartnershipInterest(applicationInput("School", "contact@example.com"));
    const [application] = await storage.getPartnershipInterests();
    assert.ok(application);

    await assert.rejects(
      storage.approveSchoolPartnership(application.id, reviewer.id),
      /must create a Learnpedia account/,
    );
    await assert.rejects(
      storage.approveSchoolPartnership(application.id, "missing-reviewer"),
      /Administrator access required/,
    );
  });

  it("shares only consented results with the selected school and revokes access when membership ends", async () => {
    const storage = new MemStorage();
    const reviewer = await storage.createUser({
      email: "reviewer@example.com",
      password: "password",
      fullName: "Learnpedia Admin",
      role: "super_admin",
    });
    const firstOwner = await storage.createUser({
      email: "first-owner@example.com",
      password: "password",
      fullName: "First School Admin",
      role: "student",
    });
    const secondOwner = await storage.createUser({
      email: "second-owner@example.com",
      password: "password",
      fullName: "Second School Admin",
      role: "student",
    });
    const learner = await storage.createUser({
      email: "learner@example.com",
      password: "password",
      fullName: "Learner",
      role: "student",
    });

    await storage.createPartnershipInterest(applicationInput("First School", firstOwner.email));
    await storage.createPartnershipInterest(applicationInput("Second School", secondOwner.email));
    const applications = await storage.getPartnershipInterests();
    const firstApplication = applications.find((application) => application.schoolName === "First School");
    const secondApplication = applications.find((application) => application.schoolName === "Second School");
    assert.ok(firstApplication);
    assert.ok(secondApplication);
    const firstSchool = await storage.approveSchoolPartnership(firstApplication.id, reviewer.id);
    const secondSchool = await storage.approveSchoolPartnership(secondApplication.id, reviewer.id);
    await storage.grantSchoolEntitlement(firstSchool.id, reviewer.id, basicEntitlement());
    await storage.grantSchoolEntitlement(secondSchool.id, reviewer.id, basicEntitlement());
    const firstCode = hash("FIRST-SCHOOL-CODE");
    const secondCode = hash("SECOND-SCHOOL-CODE");
    const expiresAt = new Date(Date.now() + 60_000);
    await storage.createSchoolJoinCode(firstSchool.id, firstOwner.id, firstCode, expiresAt);
    await storage.createSchoolJoinCode(secondSchool.id, secondOwner.id, secondCode, expiresAt);
    await storage.joinSchoolWithCode(firstCode, learner.id);
    await storage.joinSchoolWithCode(secondCode, learner.id);

    const course = await storage.createCourse({
      title: "Mathematics",
      description: "Course description",
      accessCode: "",
      instructorId: firstOwner.id,
    });
    const module = await storage.createModule({
      courseId: course.id,
      title: "Algebra",
      order: 1,
      content: "Lesson content",
      videoUrls: [],
      imageUrl: null,
      parentModuleId: null,
      prerequisiteModuleId: null,
      duration: 30,
    });
    const quiz = await storage.createQuiz({
      moduleId: module.id,
      title: "Algebra Quiz",
      questions: "[]",
      passScore: 70,
    });
    await storage.createQuizAttempt({
      userId: learner.id,
      quizId: quiz.id,
      score: 4,
      totalQuestions: 5,
      passed: true,
    });
    for (let index = 0; index < SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE; index += 1) {
      await storage.createQuizAttempt({
        userId: learner.id,
        quizId: quiz.id,
        score: 4,
        totalQuestions: 5,
        passed: true,
      });
    }
    await storage.createProject({
      userId: learner.id,
      courseId: course.id,
      title: "Algebra project",
      link: "https://private.example.com/submission",
      description: "Private project details",
      status: "pending",
    });
    const startedAt = new Date();
    const cbtAttempt = await storage.createCbtAttempt({
      userId: learner.id,
      examType: "jamb",
      mode: "self",
      selections: [{ subject: "Mathematics", questionCount: 1 }],
      durationMinutes: 10,
      questions: [{
        id: "question-1",
        subject: "Mathematics",
        examYear: 2026,
        question: "What is 2 + 2?",
        questionImageUrl: null,
        options: ["4", "3", "5", "6"],
        correctAnswer: 1,
        explanation: null,
        explanationImageUrl: null,
      }],
      status: "in_progress",
      startedAt,
      expiresAt: new Date(startedAt.getTime() + 10 * 60_000),
    });
    await storage.finishCbtAttempt(cbtAttempt.id, {
      status: "submitted",
      score: 1,
      submittedAt: new Date(),
    });

    await assert.rejects(
      storage.getSchoolPerformanceReport(firstSchool.id, learner.id),
      /School administrator access required/,
    );
    const reportBeforeConsent = await storage.getSchoolPerformanceReport(firstSchool.id, firstOwner.id);
    assert.equal(reportBeforeConsent.students[0].consentedAt, null);
    assert.deepEqual(reportBeforeConsent.students[0].quizAttempts, []);
    assert.deepEqual(reportBeforeConsent.students[0].cbtAttempts, []);
    assert.deepEqual(reportBeforeConsent.students[0].projectSubmissions, []);
    await assert.rejects(
      storage.grantSchoolPerformanceConsent(firstSchool.id, firstOwner.id, "school-performance-v1"),
      /active student school membership/,
    );

    await storage.grantSchoolPerformanceConsent(firstSchool.id, learner.id, "school-performance-v1");
    const firstSchoolReport = await storage.getSchoolPerformanceReport(firstSchool.id, firstOwner.id);
    assert.equal(firstSchoolReport.students[0].quizAttempts[0].score, 4);
    assert.equal(firstSchoolReport.students[0].quizAttempts.length, SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE);
    assert.equal(firstSchoolReport.page, 0);
    assert.equal(firstSchoolReport.hasMore, true);
    assert.equal(firstSchoolReport.students[0].cbtAttempts[0].score, 1);
    assert.equal(firstSchoolReport.students[0].projectSubmissions[0].status, "pending");
    assert.deepEqual(
      Object.keys(firstSchoolReport.students[0].projectSubmissions[0]).sort(),
      ["courseTitle", "id", "status", "submittedAt", "title"],
    );
    const nextReportPage = await storage.getSchoolPerformanceReport(firstSchool.id, firstOwner.id, 1);
    assert.equal(nextReportPage.students[0].quizAttempts.length, 1);
    assert.equal(nextReportPage.hasMore, false);

    const otherSchoolReport = await storage.getSchoolPerformanceReport(secondSchool.id, secondOwner.id);
    assert.equal(otherSchoolReport.students[0].consentedAt, null);
    assert.deepEqual(otherSchoolReport.students[0].quizAttempts, []);

    await storage.revokeSchoolPerformanceConsent(firstSchool.id, learner.id);
    assert.deepEqual(
      (await storage.getSchoolPerformanceReport(firstSchool.id, firstOwner.id)).students[0].quizAttempts,
      [],
    );
    await storage.grantSchoolPerformanceConsent(firstSchool.id, learner.id, "school-performance-v1");
    assert.equal(await storage.leaveSchool(firstSchool.id, learner.id), true);
    assert.equal((await storage.getSchoolPerformanceConsent(firstSchool.id, learner.id)).consented, false);
    await storage.joinSchoolWithCode(firstCode, learner.id);
    assert.equal((await storage.getSchoolPerformanceConsent(firstSchool.id, learner.id)).consented, false);
    assert.deepEqual(
      (await storage.getSchoolPerformanceReport(firstSchool.id, firstOwner.id)).students[0].projectSubmissions,
      [],
    );
    await storage.grantSchoolPerformanceConsent(firstSchool.id, learner.id, "school-performance-v1");
    assert.equal(await storage.removeSchoolMember(firstSchool.id, learner.id), true);
    assert.equal((await storage.getSchoolPerformanceConsent(firstSchool.id, learner.id)).consented, false);
  });

  it("keeps school affiliation free and enforces paid access through separate seats", async () => {
    const storage = new MemStorage();
    const reviewer = await storage.createUser({
      email: "reviewer@example.com",
      password: "password",
      fullName: "Learnpedia Admin",
      role: "super_admin",
    });
    const owner = await storage.createUser({
      email: "owner@example.com",
      password: "password",
      fullName: "School Admin",
      role: "student",
    });
    const learners = await Promise.all([0, 1, 2, 3].map((index) => storage.createUser({
      email: `member-${index}@example.com`,
      password: "password",
      fullName: `Member ${index}`,
      role: "student",
    })));
    await storage.createPartnershipInterest(applicationInput("Capacity School", owner.email));
    const [application] = await storage.getPartnershipInterests();
    assert.ok(application);
    const school = await storage.approveSchoolPartnership(application.id, reviewer.id);
    const code = hash("CAPACITY-SCHOOL-CODE");
    const expiresAt = new Date(Date.now() + 60_000);
    await storage.createSchoolJoinCode(school.id, owner.id, code, expiresAt);

    await storage.joinSchoolWithCode(code, learners[0].id);
    assert.equal((await storage.getSchoolMembership(school.id, learners[0].id))?.role, "student");

    for (const [index, learner] of learners.slice(1).entries()) {
      const tokenHash = hash(`teacher-invitation-${index}`);
      await storage.createSchoolInvitation(
        school.id,
        learner.email,
        "teacher",
        owner.id,
        tokenHash,
        expiresAt,
      );
      await storage.acceptSchoolInvitation(tokenHash, learner.id);
    }

    await assert.rejects(
      storage.grantSchoolSeat(school.id, owner.id, learners[0].id, "student"),
      /active school subscription is required/,
    );

    const entitlement = await storage.grantSchoolEntitlement(school.id, reviewer.id, basicEntitlement());
    assert.equal(entitlement.plan, "basic");
    assert.equal((await storage.getActiveSchoolEntitlement(school.id))?.id, entitlement.id);

    await storage.grantSchoolSeat(school.id, owner.id, learners[0].id, "student");
    await storage.grantSchoolSeat(school.id, owner.id, learners[1].id, "teacher");
    await storage.grantSchoolSeat(school.id, owner.id, learners[2].id, "teacher");
    await assert.rejects(
      storage.grantSchoolSeat(school.id, owner.id, learners[3].id, "teacher"),
      /teacher limit reached/,
    );
    assert.equal((await storage.getSchoolMembers(school.id)).length, 5);
    assert.equal((await storage.getSchoolSeatAssignments(school.id)).length, 3);

    await storage.revokeSchoolSeat(school.id, owner.id, learners[1].id, "teacher");
    await storage.grantSchoolSeat(school.id, owner.id, learners[3].id, "teacher");
    assert.equal((await storage.getSchoolSeatAssignments(school.id)).length, 3);

    assert.equal(await storage.leaveSchool(school.id, learners[0].id), true);
    assert.equal(
      (await storage.getSchoolSeatAssignments(school.id)).some((seat) => seat.userId === learners[0].id),
      false,
    );
  });
});
