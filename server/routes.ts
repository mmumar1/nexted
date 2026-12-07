import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "crypto";
import { getSubscriptionExpiryDate, isPaymentPlanId, isSubscriptionActive, PAYMENT_PLANS, type PaymentPlanId } from "../shared/payment-plans.js";
import { storage } from "./storage.js";
import {
  insertUserSchema,
  insertCourseSchema,
  insertModuleSchema,
  insertQuizSchema,
  loginSchema,
  unlockCourseSchema,
  insertModuleCompletionSchema,
  insertQuizAttemptSchema,
  insertProjectSchema,
  cbtExamTypeSchema,
  cbtQuestionInputSchema,
  quizQuestionImageUrlSchema,
  type CbtAttempt,
  type CbtExamType,
  type CbtAttemptSelection,
  type CbtQuestion,
  type EventInput,
  type Module,
  type QuizQuestion,
  SCHOOL_PERFORMANCE_CONSENT_VERSION,
} from "../shared/schema.js";
import { courseImportPayloadSchema } from "../shared/course-import.js";
import {
  getSchoolEntitlementCapacity,
  SCHOOL_STUDENT_ADD_ON,
} from "../shared/school-plans.js";
import { partnershipInterestInputSchema } from "../shared/partnership-interest.js";
import { organizationPartnershipInterestInputSchema } from "../shared/organization-partnership-interest.js";
import {
  offlineLessonPayloadSchema,
  offlineLessonSourceSchema,
  OFFLINE_LESSON_VALIDITY_SECONDS,
} from "../shared/offline-lessons.js";
import {
  schoolCourseAccessRequestReviewSchema,
  schoolCourseStudentLookupSchema,
  schoolCourseStudentSearchSchema,
  schoolPrivateCourseCreateSchema,
  schoolPrivateCourseClassTargetsSchema,
  schoolPrivateCourseModuleUpdateSchema,
  schoolPrivateCourseRosterSchema,
  schoolPrivateCourseStatusSchema,
  schoolPrivateCourseUpdateSchema,
  schoolPrivateCourseQuizSaveSchema,
  schoolPrivateCourseQuizSubmissionSchema,
} from "../shared/school-courses.js";
import { getLockedSchoolLessonIds } from "../shared/school-course-progress.js";
import {
  schoolClassCreateSchema,
  schoolClassJoinCodeSchema,
  schoolClassJoinRequestReviewSchema,
  schoolClassRosterSchema,
  schoolClassStatusSchema,
} from "../shared/school-classes.js";
import {
  schoolResourceCreateSchema,
  schoolResourceStatusSchema,
} from "../shared/school-resources.js";
import {
  acceptSchoolInvitationSchema,
  createSchoolInvitationSchema,
  joinSchoolWithCodeSchema,
  schoolEntitlementGrantSchema,
  schoolBillingCheckoutSchema,
  schoolCouponCreateSchema,
  schoolSeatAssignmentSchema,
  schoolSeatRoleSchema,
} from "../shared/schools.js";
import { z } from "zod";
import { createSupabaseAdminClient, createSupabaseAuthClient } from "./supabase-admin.js";
import { compareModuleOrder, isModuleWithinFreeTopLevelTier } from "../shared/module-utils.js";
import { normalizeQuizQuestionIndex } from "../shared/quiz-utils.js";
import { isValidTimeZone } from "../shared/event-utils.js";
import {
  canAccessCourseConversation,
  canAccessSchoolPrivateCourseConversation,
  canStartCourseConversation,
  isMessagingStaffRole,
} from "./messaging-utils.js";
import {
  cbtAttemptRequestSchema,
  scoreCbtAttempt,
  sampleCbtQuestionsAcrossTopics,
  shuffleCbtQuestions,
  toCbtAttemptHistoryEntry,
  toCbtStudentAttempt,
} from "./cbt-utils.js";

const quizQuestionInputSchema = z.object({
  id: z.string(),
  question: z.string().min(1),
  questionImageUrl: quizQuestionImageUrlSchema.optional(),
  explanation: z.string().optional(),
  explanationImageUrl: quizQuestionImageUrlSchema.optional(),
  options: z.array(z.string().min(1)).length(4),
  correctAnswer: z.number().int().min(1).max(4),
  correctAnswerBase: z.literal(1),
});
const schoolIdSchema = z.string().uuid();
const schoolPerformancePageSchema = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(0).max(1000))
  .optional();

export async function registerRoutes(app: Express): Promise<Server> {
  // Authentication routes
  app.post("/api/auth/register", async (req, res) => {
    try {
      const data = insertUserSchema.parse(req.body);
      
      // Check if user already exists
      const existingUser = await storage.getUserByEmail(data.email);
      if (existingUser) {
        return res.status(400).json({ error: "Email already registered" });
      }

      const user = await storage.createUser(data);
      
      // Don't send password back
      const { password, ...userWithoutPassword } = user;
      
      res.json({ user: userWithoutPassword });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Registration failed" });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    try {
      const data = loginSchema.parse(req.body);
      
      const user = await storage.getUserByEmail(data.email);
      if (!user || user.password !== data.password) {
        return res.status(401).json({ error: "Invalid email or password" });
      }

      const { password, ...userWithoutPassword } = user;
      res.json({ user: userWithoutPassword });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.patch("/api/users/:id", async (req, res) => {
    try {
      const data = z.object({ fullName: z.string().min(2), email: z.string().email() }).parse(req.body);
      const user = await storage.updateUser(req.params.id, data);
      if (!user) return res.status(404).json({ error: "User not found" });
      const { password, ...safeUser } = user;
      res.json({ user: safeUser });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  const requireAdmin = async (userId: unknown, res: any) => {
    const user = typeof userId === "string" ? await storage.getUser(userId) : undefined;
    if (!user || !["admin", "super_admin", "superadmin", "instructor"].includes(user.role)) {
      res.status(403).json({ error: "Admin or instructor access required" });
      return undefined;
    }
    return user;
  };

  const requireAuthenticatedStaff = async (req: Request, res: Response) => {
    const authorization = req.header("Authorization");
    const accessToken = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : undefined;
    if (!accessToken) {
      res.status(401).json({ error: "Supabase access token required" });
      return undefined;
    }

    const { data, error } = await createSupabaseAuthClient().auth.getUser(accessToken);
    if (error || !data.user) {
      res.status(401).json({ error: "Invalid Supabase session" });
      return undefined;
    }

    const requester = await storage.getUser(data.user.id);
    if (!requester || !["admin", "super_admin", "superadmin", "instructor"].includes(requester.role)) {
      res.status(403).json({ error: "Instructor or administrator access required" });
      return undefined;
    }

    return requester;
  };

  app.post("/api/auth/record-staff-login", async (req, res) => {
    const requester = await requireAuthenticatedStaff(req, res);
    if (!requester) return;
    if (!["instructor", "admin", "super_admin", "superadmin"].includes(requester.role)) {
      return res.status(403).json({ error: "Staff account required" });
    }

    try {
      await storage.recordStaffLogin(requester.id);
      return res.status(204).end();
    } catch (error) {
      console.error("Failed to record staff login activity:", error);
      return res.status(500).json({ error: "Could not record staff login activity" });
    }
  });

  const requireAuthenticatedPartnerAdmin = async (req: Request, res: Response) => {
    const authorization = req.header("Authorization");
    const accessToken = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : undefined;
    if (!accessToken) {
      res.status(401).json({ error: "Supabase access token required" });
      return undefined;
    }

    const { data, error } = await createSupabaseAuthClient().auth.getUser(accessToken);
    if (error || !data.user) {
      res.status(401).json({ error: "Invalid Supabase session" });
      return undefined;
    }

    const requester = await storage.getUser(data.user.id);
    if (!requester || !["admin", "super_admin", "superadmin"].includes(requester.role)) {
      res.status(403).json({ error: "Administrator access required" });
      return undefined;
    }

    return requester;
  };

  const requireAuthenticatedProfile = async (req: Request, res: Response) => {
    const authorization = req.header("Authorization");
    const accessToken = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : undefined;
    if (!accessToken) {
      res.status(401).json({ error: "Supabase access token required" });
      return undefined;
    }

    const { data, error } = await createSupabaseAuthClient().auth.getUser(accessToken);
    if (error || !data.user) {
      res.status(401).json({ error: "Invalid Supabase session" });
      return undefined;
    }

    const requester = await storage.getUser(data.user.id);
    if (!requester) {
      res.status(403).json({ error: "Learnpedia profile is required" });
      return undefined;
    }
    return requester;
  };

  const requireAuthenticatedStudent = async (req: Request, res: Response) => {
    const authorization = req.header("Authorization");
    const accessToken = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : undefined;
    if (!accessToken) {
      res.status(401).json({ error: "Supabase access token required" });
      return undefined;
    }

    const { data, error } = await createSupabaseAuthClient().auth.getUser(accessToken);
    if (error || !data.user) {
      res.status(401).json({ error: "Invalid Supabase session" });
      return undefined;
    }

    const requester = await storage.getUser(data.user.id);
    if (!requester || requester.role !== "student") {
      res.status(403).json({ error: "Student access required" });
      return undefined;
    }

    return requester;
  };

  const requireAuthenticatedMessagingUser = async (req: Request, res: Response) => {
    const authorization = req.header("Authorization");
    const accessToken = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : undefined;
    if (!accessToken) {
      res.status(401).json({ error: "Supabase access token required" });
      return undefined;
    }

    const { data, error } = await createSupabaseAuthClient().auth.getUser(accessToken);
    if (error || !data.user) {
      res.status(401).json({ error: "Invalid Supabase session" });
      return undefined;
    }

    const requester = await storage.getUser(data.user.id);
    if (!requester || (requester.role !== "student" && !isMessagingStaffRole(requester.role))) {
      res.status(403).json({ error: "Messaging access required" });
      return undefined;
    }
    return requester;
  };

  const getCourseForAuthenticatedViewer = async (req: Request, res: Response, courseId: string) => {
    const requester = await requireAuthenticatedMessagingUser(req, res);
    if (!requester) return undefined;

    const course = await storage.getCourse(courseId);
    if (!course) {
      res.status(404).json({ error: "Course not found" });
      return undefined;
    }

    const canViewDraft = isMessagingStaffRole(requester.role)
      && (isSuperAdmin(requester.role) || course.instructorId === requester.id);
    if (req.query.preview === "student" && !canViewDraft) {
      res.status(404).json({ error: "Course not found" });
      return undefined;
    }
    if (!course.isPublished && !canViewDraft) {
      res.status(404).json({ error: "Course not found" });
      return undefined;
    }

    return course;
  };

  const finalizeCbtAttempt = async (attempt: CbtAttempt, forceExpired = false) => {
    if (attempt.status !== "in_progress") return attempt;
    const expired = forceExpired || attempt.expiresAt.getTime() <= Date.now();
    const finished = await storage.finishCbtAttempt(attempt.id, {
      status: expired ? "expired" : "submitted",
      score: scoreCbtAttempt(attempt.questions, attempt.answers),
      submittedAt: new Date(),
    });
    return finished ?? await storage.getCbtAttempt(attempt.id) ?? attempt;
  };

  const isSuperAdmin = (role?: string | null) => ["admin", "super_admin", "superadmin"].includes(role || "");
  const canReviewManualPayments = (role?: string | null) => role === "super_admin";

  const requireSchoolAdmin = async (schoolId: string, requesterId: string, res: Response) => {
    try {
      const membership = await storage.getSchoolMembership(schoolId, requesterId);
      if (!membership || membership.role !== "school_admin") {
        res.status(403).json({ error: "School administrator access required" });
        return undefined;
      }
      return membership;
    } catch (error) {
      console.error("Could not verify school administrator access:", error);
      res.status(500).json({ error: "Could not verify school administrator access" });
      return undefined;
    }
  };

  const requireActiveSchoolEntitlement = async (schoolId: string, res: Response) => {
    try {
      const entitlement = await storage.getActiveSchoolEntitlement(schoolId);
      if (!entitlement) {
        res.status(403).json({ error: "An active school subscription is required" });
        return undefined;
      }
      return entitlement;
    } catch (error) {
      console.error("Could not verify school entitlement:", error);
      res.status(500).json({ error: "Could not verify school subscription" });
      return undefined;
    }
  };

  const requireSchoolCourseStaff = async (schoolId: string, requesterId: string, res: Response) => {
    const client = createSupabaseAdminClient();
    const { data: school, error: schoolError } = await client
      .from("schools")
      .select("status")
      .eq("id", schoolId)
      .maybeSingle();
    if (schoolError) throw new Error(schoolError.message);
    if (!school || school.status !== "active") {
      res.status(403).json({ error: "This school is not currently active" });
      return undefined;
    }

    const membership = await storage.getSchoolMembership(schoolId, requesterId);
    if (!membership || !["school_admin", "teacher"].includes(membership.role)) {
      res.status(403).json({ error: "Active school staff membership required" });
      return undefined;
    }

    const entitlement = await storage.getActiveSchoolEntitlement(schoolId);
    if (!entitlement || entitlement.plan !== "pro") {
      res.status(403).json({ error: "An active School Pro term is required for private courses" });
      return undefined;
    }

    if (membership.role === "teacher") {
      const seats = await storage.getSchoolSeatAssignments(schoolId);
      if (!seats.some((seat) => seat.userId === requesterId && seat.role === "teacher")) {
        res.status(403).json({ error: "An assigned teacher seat is required" });
        return undefined;
      }
    }
    return membership;
  };

  const requireSchoolLearningStaff = async (schoolId: string, requesterId: string, res: Response) => {
    const client = createSupabaseAdminClient();
    const { data: school, error: schoolError } = await client
      .from("schools")
      .select("status")
      .eq("id", schoolId)
      .maybeSingle();
    if (schoolError) throw new Error(schoolError.message);
    if (!school || school.status !== "active") {
      res.status(403).json({ error: "This school is not currently active" });
      return undefined;
    }

    const membership = await storage.getSchoolMembership(schoolId, requesterId);
    if (!membership || !["school_admin", "teacher"].includes(membership.role)) {
      res.status(403).json({ error: "Active school staff membership required" });
      return undefined;
    }

    const entitlement = await storage.getActiveSchoolEntitlement(schoolId);
    if (!entitlement) {
      res.status(403).json({ error: "An active school subscription is required" });
      return undefined;
    }
    if (membership.role === "teacher") {
      const seats = await storage.getSchoolSeatAssignments(schoolId);
      if (!seats.some((seat) => seat.userId === requesterId && seat.role === "teacher")) {
        res.status(403).json({ error: "An assigned teacher seat is required" });
        return undefined;
      }
    }
    return { membership, entitlement };
  };

  const canStudentReadSchoolResource = async (
    schoolId: string,
    resourceId: string,
    studentId: string,
  ) => {
    const client = createSupabaseAdminClient();
    const [school, membership, seats, entitlement, resource, directTarget, classTargets] = await Promise.all([
      client.from("schools").select("status").eq("id", schoolId).maybeSingle(),
      storage.getSchoolMembership(schoolId, studentId),
      storage.getSchoolSeatAssignments(schoolId),
      storage.getActiveSchoolEntitlement(schoolId),
      client.from("school_learning_resources").select("id,school_id,status").eq("id", resourceId).eq("school_id", schoolId).maybeSingle(),
      client.from("school_learning_resource_targets").select("resource_id").eq("resource_id", resourceId).eq("student_id", studentId).maybeSingle(),
      client.from("school_learning_resource_class_targets").select("class_id").eq("resource_id", resourceId),
    ]);
    if (school.error) throw new Error(school.error.message);
    if (resource.error) throw new Error(resource.error.message);
    if (directTarget.error) throw new Error(directTarget.error.message);
    if (classTargets.error) throw new Error(classTargets.error.message);
    let classTargetMatch = false;
    const classIds = (classTargets.data ?? []).map((target) => target.class_id);
    if (classIds.length) {
      const { data: activeClasses, error: classError } = await client
        .from("school_classes")
        .select("id")
        .eq("school_id", schoolId)
        .eq("status", "active")
        .in("id", classIds);
      if (classError) throw new Error(classError.message);
      const activeClassIds = (activeClasses ?? []).map((schoolClass) => schoolClass.id);
      if (activeClassIds.length) {
        const { data: classMembership, error: classMembershipError } = await client
          .from("school_class_memberships")
          .select("class_id")
          .eq("student_id", studentId)
          .eq("status", "active")
          .in("class_id", activeClassIds)
          .limit(1);
        if (classMembershipError) throw new Error(classMembershipError.message);
        classTargetMatch = !!classMembership?.length;
      }
    }
    return school.data?.status === "active"
      && membership?.role === "student"
      && seats.some((seat) => seat.userId === studentId && seat.role === "student")
      && !!entitlement
      && resource.data?.status === "active"
      && (!!directTarget.data || classTargetMatch);
  };

  const canStudentReadSchoolCourse = async (schoolId: string, courseId: string, studentId: string) => {
    const client = createSupabaseAdminClient();
    const { data: school, error: schoolError } = await client
      .from("schools")
      .select("status")
      .eq("id", schoolId)
      .maybeSingle();
    if (schoolError) throw new Error(schoolError.message);
    if (!school || school.status !== "active") return false;

    const now = Date.now();
    const [directRoster, classRoster, classTargets, course] = await Promise.all([
      client.from("school_private_course_rosters")
        .select("status,grace_expires_at")
        .eq("course_id", courseId)
        .eq("student_id", studentId)
        .maybeSingle(),
      client.from("school_private_course_class_rosters")
        .select("class_id,status,grace_expires_at")
        .eq("course_id", courseId)
        .eq("student_id", studentId),
      client.from("school_private_course_class_targets")
        .select("class_id")
        .eq("course_id", courseId),
      client.from("school_private_courses")
        .select("status,archived_at")
        .eq("id", courseId)
        .eq("school_id", schoolId)
        .maybeSingle(),
    ]);
    if (directRoster.error) throw new Error(directRoster.error.message);
    if (classRoster.error) throw new Error(classRoster.error.message);
    if (classTargets.error) throw new Error(classTargets.error.message);
    if (course.error) throw new Error(course.error.message);
    if (!course.data) return false;

    const activeTargetClassIds = (classTargets.data ?? []).map((target) => target.class_id);
    let activeClassRosterIds: string[] = [];
    if (activeTargetClassIds.length) {
      const { data: activeClasses, error: activeClassesError } = await client
        .from("school_classes")
        .select("id")
        .eq("school_id", schoolId)
        .eq("status", "active")
        .in("id", activeTargetClassIds);
      if (activeClassesError) throw new Error(activeClassesError.message);
      const activeClassIds = (activeClasses ?? []).map((schoolClass) => schoolClass.id);
      if (activeClassIds.length) {
        const { data: memberships, error: membershipError } = await client
          .from("school_class_memberships")
          .select("class_id")
          .eq("student_id", studentId)
          .eq("status", "active")
          .in("class_id", activeClassIds);
        if (membershipError) throw new Error(membershipError.message);
        activeClassRosterIds = (memberships ?? []).map((membership) => membership.class_id);
      }
    }

    const directActive = directRoster.data?.status === "active";
    const classActive = (classRoster.data ?? []).some((grant) =>
      grant.status === "active" && activeClassRosterIds.includes(grant.class_id),
    );
    const directGrace = directRoster.data?.status === "revoked"
      && !!directRoster.data.grace_expires_at
      && new Date(directRoster.data.grace_expires_at).getTime() > now;
    const classGrace = (classRoster.data ?? []).some((grant) =>
      grant.status === "revoked"
      && !!grant.grace_expires_at
      && new Date(grant.grace_expires_at).getTime() > now,
    );
    const hasActiveGrant = directActive || classActive;
    if (!hasActiveGrant && !directGrace && !classGrace) return false;

    const courseData = course.data;
    if (courseData.status === "archived") {
      if (!courseData.archived_at || new Date(courseData.archived_at).getTime() + 28 * 24 * 60 * 60 * 1000 <= now) {
        return false;
      }
    }
    if (!hasActiveGrant) return directGrace || classGrace;
    if (courseData.status === "archived") return true;

    const [membership, seat, currentEntitlement] = await Promise.all([
      storage.getSchoolMembership(schoolId, studentId),
      client.from("school_seat_assignments")
        .select("user_id")
        .eq("school_id", schoolId)
        .eq("user_id", studentId)
        .eq("role", "student")
        .eq("status", "active")
        .maybeSingle(),
      storage.getActiveSchoolEntitlement(schoolId),
    ]);
    if (seat.error) throw new Error(seat.error.message);
    if (!membership || membership.role !== "student") return false;
    if (!seat.data) return false;
    if (currentEntitlement) return currentEntitlement.plan === "pro";

    const { data: previousEntitlement, error: entitlementError } = await client
      .from("school_partnership_entitlements")
      .select("plan,starts_at,ends_at,status")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .lte("starts_at", new Date(now).toISOString())
      .lte("ends_at", new Date(now).toISOString())
      .order("ends_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (entitlementError) throw new Error(entitlementError.message);
    return previousEntitlement?.plan === "pro"
      && new Date(previousEntitlement.ends_at).getTime() + 28 * 24 * 60 * 60 * 1000 > now;
  };

  const getSchoolPrivateCourseConversation = async (conversationId: string, requesterId: string) => {
    const client = createSupabaseAdminClient();
    const { data: row, error } = await client
      .from("school_private_course_conversations")
      .select("id,course_id,student_id,created_at,updated_at,course:school_private_courses!inner(id,school_id,title,created_by)")
      .eq("id", conversationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return undefined;

    const course = Array.isArray(row.course) ? row.course[0] : row.course;
    if (!course) return undefined;
    let canParticipate = false;
    if (row.student_id === requesterId) {
      const membership = await storage.getSchoolMembership(course.school_id, requesterId);
      const hasCourseAccess = membership?.role === "student"
        && await canStudentReadSchoolCourse(course.school_id, course.id, requesterId);
      canParticipate = canAccessSchoolPrivateCourseConversation({
        requesterId,
        studentId: row.student_id,
        instructorId: course.created_by,
        membershipRole: membership?.role ?? null,
        schoolIsActive: true,
        hasCourseAccess: !!hasCourseAccess,
        hasActiveTeacherSeat: false,
      });
    } else if (course.created_by === requesterId) {
      const [membership, school, teacherSeat] = await Promise.all([
        storage.getSchoolMembership(course.school_id, requesterId),
        client.from("schools").select("status").eq("id", course.school_id).maybeSingle(),
        client.from("school_seat_assignments")
          .select("user_id")
          .eq("school_id", course.school_id)
          .eq("user_id", requesterId)
          .eq("role", "teacher")
          .eq("status", "active")
          .maybeSingle(),
      ]);
      if (school.error) throw new Error(school.error.message);
      if (teacherSeat.error) throw new Error(teacherSeat.error.message);
      canParticipate = canAccessSchoolPrivateCourseConversation({
        requesterId,
        studentId: row.student_id,
        instructorId: course.created_by,
        membershipRole: membership?.role ?? null,
        schoolIsActive: school.data?.status === "active",
        hasCourseAccess: false,
        hasActiveTeacherSeat: !!teacherSeat.data,
      });
    }
    if (!canParticipate) return undefined;

    const { data: participants, error: participantsError } = await client
      .from("profiles")
      .select("id,full_name")
      .in("id", [row.student_id, course.created_by]);
    if (participantsError) throw new Error(participantsError.message);
    const names = new Map((participants ?? []).map((profile) => [profile.id, profile.full_name]));
    return {
      id: row.id,
      courseId: row.course_id,
      courseTitle: course.title,
      studentId: row.student_id,
      studentName: names.get(row.student_id) ?? "Student",
      instructorId: course.created_by,
      instructorName: names.get(course.created_by) ?? "Course instructor",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  app.post("/api/admin/partnership-interests/:id/approve", async (req, res) => {
    const reviewer = await requireAuthenticatedPartnerAdmin(req, res);
    if (!reviewer) return;

    try {
      const school = await storage.approveSchoolPartnership(req.params.id, reviewer.id);
      return res.status(200).json({ school });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not approve school application";
      if (message.includes("must create a Learnpedia account")) {
        return res.status(409).json({ error: message });
      }
      if (message === "School application not found") {
        return res.status(404).json({ error: message });
      }
      console.error("Could not approve school partnership:", error);
      return res.status(500).json({ error: "Could not approve school application" });
    }
  });

  app.post("/api/admin/schools/:schoolId/entitlements", async (req, res) => {
    const reviewer = await requireAuthenticatedPartnerAdmin(req, res);
    if (!reviewer) return;
    if (reviewer.role !== "super_admin") {
      return res.status(403).json({ error: "Super administrator access required" });
    }

    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    const grant = schoolEntitlementGrantSchema.safeParse(req.body);
    if (!grant.success) return res.status(400).json({ error: grant.error.errors });

    try {
      const entitlement = await storage.grantSchoolEntitlement(schoolId.data, reviewer.id, grant.data);
      return res.status(201).json({ entitlement });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not grant school entitlement";
      if (message.includes("School not found")) return res.status(404).json({ error: message });
      if (
        message.includes("overlap")
        || message.includes("exceed")
        || message.includes("not currently accepting")
      ) {
        return res.status(409).json({ error: message });
      }
      console.error("Could not grant school entitlement:", error);
      return res.status(500).json({ error: "Could not grant school entitlement" });
    }
  });

  app.get("/api/schools", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    try {
      return res.json(await storage.getUserSchools(requester.id));
    } catch (error) {
      console.error("Could not load school memberships:", error);
      return res.status(500).json({ error: "Could not load your schools" });
    }
  });

  app.get("/api/schools/:schoolId/learning/students", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });

    try {
      if (!(await requireSchoolLearningStaff(schoolId.data, requester.id, res))) return;
      const [members, seats] = await Promise.all([
        storage.getSchoolMembers(schoolId.data),
        storage.getSchoolSeatAssignments(schoolId.data),
      ]);
      const assignedStudentIds = new Set(
        seats.filter((seat) => seat.role === "student").map((seat) => seat.userId),
      );
      return res.json(members
        .filter((member) => member.role === "student" && assignedStudentIds.has(member.userId))
        .map(({ userId, fullName, email }) => ({ userId, fullName, email })));
    } catch (error) {
      console.error("Could not load eligible school course students:", error);
      return res.status(500).json({ error: "Could not load eligible students" });
    }
  });

  app.get("/api/schools/:schoolId/learning/students/search", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const input = schoolCourseStudentSearchSchema.safeParse({
      search: req.query.search ?? "",
      offset: req.query.offset ?? "0",
      limit: req.query.limit ?? "25",
    });
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const { data, error } = await createSupabaseAdminClient().rpc("search_school_course_eligible_students", {
        p_school_id: schoolId.data,
        p_search: input.data.search,
        p_offset: input.data.offset,
        p_limit: input.data.limit,
      });
      if (error) throw new Error(error.message);
      return res.json(data);
    } catch (error) {
      console.error("Could not search eligible school course students:", error);
      return res.status(500).json({ error: "Could not search eligible students" });
    }
  });

  app.post("/api/schools/:schoolId/learning/students/lookup", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const input = schoolCourseStudentLookupSchema.safeParse(req.body);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const { data, error } = await createSupabaseAdminClient().rpc("lookup_school_course_eligible_students", {
        p_school_id: schoolId.data,
        p_emails: Array.from(new Set(input.data.emails.map((email) => email.toLowerCase()))),
      });
      if (error) throw new Error(error.message);
      const rows: Array<{ user_id: string; full_name: string; email: string }> = data ?? [];
      return res.json(rows.map((row) => ({
        userId: row.user_id,
        fullName: row.full_name,
        email: row.email,
      })));
    } catch (error) {
      console.error("Could not match eligible school course students:", error);
      return res.status(500).json({ error: "Could not match eligible students" });
    }
  });

  app.get("/api/schools/:schoolId/learning/capabilities", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });

    try {
      const access = await requireSchoolLearningStaff(schoolId.data, requester.id, res);
      if (!access) return;
      return res.json({ plan: access.entitlement.plan });
    } catch (error) {
      console.error("Could not load school learning capabilities:", error);
      return res.status(500).json({ error: "Could not load school learning capabilities" });
    }
  });

  app.get("/api/schools/:schoolId/learning/classes", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });

    try {
      if (!(await requireSchoolLearningStaff(schoolId.data, requester.id, res))) return;
      const client = createSupabaseAdminClient();
      const { data: classes, error } = await client
        .from("school_classes")
        .select("id,school_id,name,academic_year,status,archived_at,created_by,created_at,updated_at")
        .eq("school_id", schoolId.data)
        .order("academic_year", { ascending: false })
        .order("name", { ascending: true });
      if (error) throw new Error(error.message);
      if (!classes?.length) return res.json([]);
      const [memberships, schoolMembers, seats] = await Promise.all([
        client.from("school_class_memberships")
          .select("class_id,student_id")
          .eq("status", "active")
          .in("class_id", classes.map((schoolClass) => schoolClass.id)),
        storage.getSchoolMembers(schoolId.data),
        storage.getSchoolSeatAssignments(schoolId.data),
      ]);
      const membershipsError = memberships.error;
      if (membershipsError) throw new Error(membershipsError.message);
      const eligibleStudentIds = new Set(
        schoolMembers
          .filter((member) => member.role === "student" && seats.some(
            (seat) => seat.userId === member.userId && seat.role === "student",
          ))
          .map((member) => member.userId),
      );
      const studentIdsByClass = new Map<string, string[]>();
      for (const membership of memberships.data ?? []) {
        if (!eligibleStudentIds.has(membership.student_id)) continue;
        const studentIds = studentIdsByClass.get(membership.class_id) ?? [];
        studentIds.push(membership.student_id);
        studentIdsByClass.set(membership.class_id, studentIds);
      }
      return res.json(classes.map((schoolClass) => ({
        ...schoolClass,
        student_ids: studentIdsByClass.get(schoolClass.id) ?? [],
      })));
    } catch (error) {
      console.error("Could not load school classes:", error);
      return res.status(500).json({ error: "Could not load school classes" });
    }
  });

  app.get("/api/schools/:schoolId/learning/class-options", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });

    try {
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      if (!membership || membership.role !== "student") {
        return res.status(403).json({ error: "An active student school membership is required" });
      }
      if (!(await storage.getActiveSchoolEntitlement(schoolId.data))) {
        return res.status(403).json({ error: "An active school subscription is required" });
      }

      const client = createSupabaseAdminClient();
      const { data: school, error: schoolError } = await client
        .from("schools")
        .select("status")
        .eq("id", schoolId.data)
        .maybeSingle();
      if (schoolError) throw new Error(schoolError.message);
      if (!school || school.status !== "active") {
        return res.status(403).json({ error: "This school workspace is not active" });
      }

      const [{ data: classes, error: classesError }, seats] = await Promise.all([
        client.from("school_classes")
          .select("id,name,academic_year")
          .eq("school_id", schoolId.data)
          .eq("status", "active")
          .order("academic_year", { ascending: false })
          .order("name", { ascending: true }),
        storage.getSchoolSeatAssignments(schoolId.data),
      ]);
      if (classesError) throw new Error(classesError.message);
      const classIds = (classes ?? []).map((schoolClass) => schoolClass.id);
      const [memberships, requests] = classIds.length
        ? await Promise.all([
          client.from("school_class_memberships")
            .select("class_id")
            .eq("student_id", requester.id)
            .eq("status", "active")
            .in("class_id", classIds),
          client.from("school_class_join_requests")
            .select("class_id")
            .eq("student_id", requester.id)
            .eq("status", "pending")
            .in("class_id", classIds),
        ])
        : [{ data: [], error: null }, { data: [], error: null }];
      if (memberships.error) throw new Error(memberships.error.message);
      if (requests.error) throw new Error(requests.error.message);
      const joinedClassIds = new Set((memberships.data ?? []).map((row) => row.class_id));
      const pendingClassIds = new Set((requests.data ?? []).map((row) => row.class_id));
      const activeStudentSeat = seats.some(
        (seat) => seat.userId === requester.id && seat.role === "student",
      );
      return res.json({
        hasActiveStudentSeat: activeStudentSeat,
        classes: (classes ?? []).map((schoolClass) => ({
          ...schoolClass,
          membershipStatus: joinedClassIds.has(schoolClass.id)
            ? "joined"
            : pendingClassIds.has(schoolClass.id) ? "pending" : "available",
        })),
      });
    } catch (error) {
      console.error("Could not load student class options:", error);
      return res.status(500).json({ error: "Could not load available school classes" });
    }
  });

  app.post("/api/schools/:schoolId/learning/classes/:classId/join-requests", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const classId = z.string().uuid().safeParse(req.params.classId);
    if (!schoolId.success || !classId.success) {
      return res.status(400).json({ error: "Invalid school or class ID" });
    }

    try {
      const { data, error } = await createSupabaseAdminClient().rpc("request_school_class_join_by_id", {
        p_school_id: schoolId.data,
        p_class_id: classId.data,
        p_student_id: requester.id,
      });
      if (error) {
        if (/already pending|already in this class|duplicate key/i.test(error.message)) return res.status(409).json({ error: error.message });
        if (/active school class not found|school not found or active/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/student membership|student seat/i.test(error.message)) return res.status(409).json({ error: error.message });
        if (/school subscription|required|student account/i.test(error.message)) return res.status(403).json({ error: error.message });
        throw new Error(error.message);
      }
      return res.status(201).json(data);
    } catch (error) {
      console.error("Could not request class enrollment by class ID:", error);
      return res.status(500).json({ error: "Could not request class enrollment" });
    }
  });

  app.post("/api/schools/:schoolId/learning/classes", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const input = schoolClassCreateSchema.safeParse(req.body);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolLearningStaff(schoolId.data, requester.id, res))) return;
      const client = createSupabaseAdminClient();
      const { data: classId, error } = await client.rpc("create_school_class", {
        p_school_id: schoolId.data,
        p_actor_id: requester.id,
        p_name: input.data.name,
        p_academic_year: input.data.academicYear,
      });
      if (error) {
        if (/duplicate key|unique constraint/i.test(error.message)) return res.status(409).json({ error: "A class with this name already exists for that academic year" });
        if (/active school subscription|school staff membership|required/i.test(error.message)) return res.status(403).json({ error: error.message });
        throw new Error(error.message);
      }
      const { data: schoolClass, error: fetchError } = await client
        .from("school_classes")
        .select("id,school_id,name,academic_year,status,archived_at,created_by,created_at,updated_at")
        .eq("id", classId)
        .single();
      if (fetchError) throw new Error(fetchError.message);
      return res.status(201).json({ ...schoolClass, student_ids: [] });
    } catch (error) {
      console.error("Could not create school class:", error);
      return res.status(500).json({ error: "Could not create school class" });
    }
  });

  app.put("/api/schools/:schoolId/learning/classes/:classId/roster", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const classId = z.string().uuid().safeParse(req.params.classId);
    const input = schoolClassRosterSchema.safeParse(req.body);
    if (!schoolId.success || !classId.success) return res.status(400).json({ error: "Invalid school or class ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolLearningStaff(schoolId.data, requester.id, res))) return;
      const { error } = await createSupabaseAdminClient().rpc("set_school_class_roster", {
        p_school_id: schoolId.data,
        p_class_id: classId.data,
        p_actor_id: requester.id,
        p_student_ids: input.data.studentIds,
      });
      if (error) {
        if (/active student membership and seat|class member/i.test(error.message)) return res.status(409).json({ error: error.message });
        if (/active school subscription|school staff membership|required/i.test(error.message)) return res.status(403).json({ error: error.message });
        if (/active school class not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        throw new Error(error.message);
      }
      return res.json({ studentIds: input.data.studentIds });
    } catch (error) {
      console.error("Could not update school class roster:", error);
      return res.status(500).json({ error: "Could not update class roster" });
    }
  });

  app.patch("/api/schools/:schoolId/learning/classes/:classId/status", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const classId = z.string().uuid().safeParse(req.params.classId);
    const input = schoolClassStatusSchema.safeParse(req.body);
    if (!schoolId.success || !classId.success) return res.status(400).json({ error: "Invalid school or class ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolLearningStaff(schoolId.data, requester.id, res))) return;
      const client = createSupabaseAdminClient();
      const { data: existingClass, error: existingError } = await client
        .from("school_classes")
        .select("id,status,archived_at")
        .eq("id", classId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (existingError) throw new Error(existingError.message);
      if (!existingClass) return res.status(404).json({ error: "School class not found" });
      const archivedAt = input.data.status === "archived"
        ? existingClass.status === "archived" ? existingClass.archived_at : new Date().toISOString()
        : null;
      const { data: schoolClass, error } = await client
        .from("school_classes")
        .update({ status: input.data.status, archived_at: archivedAt, updated_at: new Date().toISOString() })
        .eq("id", classId.data)
        .eq("school_id", schoolId.data)
        .select("id,school_id,name,academic_year,status,archived_at,created_by,created_at,updated_at")
        .maybeSingle();
      if (error) throw new Error(error.message);
      return res.json(schoolClass);
    } catch (error) {
      console.error("Could not update school class status:", error);
      return res.status(500).json({ error: "Could not update school class" });
    }
  });

  app.post("/api/schools/:schoolId/learning/classes/:classId/join-code", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const classId = z.string().uuid().safeParse(req.params.classId);
    if (!schoolId.success || !classId.success) return res.status(400).json({ error: "Invalid school or class ID" });

    try {
      const access = await requireSchoolLearningStaff(schoolId.data, requester.id, res);
      if (!access) return;
      if (access.membership.role !== "school_admin") {
        return res.status(403).json({ error: "School administrator access required" });
      }

      const code = `CLASS-${randomBytes(16).toString("hex").toUpperCase()}`;
      const codeHash = createHash("sha256").update(code).digest("hex");
      const { error } = await createSupabaseAdminClient().rpc("create_school_class_join_code", {
        p_school_id: schoolId.data,
        p_class_id: classId.data,
        p_actor_id: requester.id,
        p_code_hash: codeHash,
      });
      if (error) {
        if (/active school class not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/school administrator|active school subscription|required/i.test(error.message)) {
          return res.status(403).json({ error: error.message });
        }
        throw new Error(error.message);
      }
      return res.status(201).json({ code });
    } catch (error) {
      console.error("Could not create class join code:", error);
      return res.status(500).json({ error: "Could not create class join code" });
    }
  });

  app.post("/api/schools/class-join-requests", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const input = schoolClassJoinCodeSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      const codeHash = createHash("sha256").update(input.data.code.toUpperCase()).digest("hex");
      const { data, error } = await createSupabaseAdminClient().rpc("request_school_class_join", {
        p_code_hash: codeHash,
        p_student_id: requester.id,
      });
      if (error) {
        if (/already pending|already in this class|duplicate key/i.test(error.message)) return res.status(409).json({ error: error.message });
        if (/invalid, revoked, or unavailable/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/join the school as a student|student membership|student seat/i.test(error.message)) {
          return res.status(409).json({ error: error.message });
        }
        if (/school subscription|required/i.test(error.message)) {
          return res.status(403).json({ error: error.message });
        }
        throw new Error(error.message);
      }
      return res.status(201).json(data);
    } catch (error) {
      console.error("Could not request class enrollment:", error);
      return res.status(500).json({ error: "Could not request class enrollment" });
    }
  });

  app.get("/api/schools/:schoolId/learning/classes/:classId/join-requests", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const classId = z.string().uuid().safeParse(req.params.classId);
    if (!schoolId.success || !classId.success) return res.status(400).json({ error: "Invalid school or class ID" });

    try {
      const access = await requireSchoolLearningStaff(schoolId.data, requester.id, res);
      if (!access) return;
      if (access.membership.role !== "school_admin") {
        return res.status(403).json({ error: "School administrator access required" });
      }
      const client = createSupabaseAdminClient();
      const { data: schoolClass, error: classError } = await client
        .from("school_classes")
        .select("id,name,academic_year")
        .eq("id", classId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (classError) throw new Error(classError.message);
      if (!schoolClass) return res.status(404).json({ error: "School class not found" });

      const { data: requests, error: requestError } = await client
        .from("school_class_join_requests")
        .select("id,student_id,requested_at")
        .eq("class_id", classId.data)
        .eq("status", "pending")
        .order("requested_at", { ascending: true });
      if (requestError) throw new Error(requestError.message);
      if (!requests?.length) return res.json([]);

      const { data: profiles, error: profilesError } = await client
        .from("profiles")
        .select("id,full_name,email")
        .in("id", requests.map((request) => request.student_id));
      if (profilesError) throw new Error(profilesError.message);
      const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      return res.json(requests.map((request) => {
        const student = profilesById.get(request.student_id);
        return {
          ...request,
          class_id: schoolClass.id,
          class_name: schoolClass.name,
          academic_year: schoolClass.academic_year,
          student_name: student?.full_name ?? "Student",
          student_email: student?.email ?? "",
        };
      }));
    } catch (error) {
      console.error("Could not load class join requests:", error);
      return res.status(500).json({ error: "Could not load class join requests" });
    }
  });

  app.post("/api/schools/:schoolId/learning/classes/:classId/join-requests/:requestId/review", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const classId = z.string().uuid().safeParse(req.params.classId);
    const requestId = z.string().uuid().safeParse(req.params.requestId);
    const input = schoolClassJoinRequestReviewSchema.safeParse(req.body);
    if (!schoolId.success || !classId.success || !requestId.success) {
      return res.status(400).json({ error: "Invalid school, class, or request ID" });
    }
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      const access = await requireSchoolLearningStaff(schoolId.data, requester.id, res);
      if (!access) return;
      if (access.membership.role !== "school_admin") {
        return res.status(403).json({ error: "School administrator access required" });
      }
      const { error } = await createSupabaseAdminClient().rpc("review_school_class_join_request", {
        p_school_id: schoolId.data,
        p_class_id: classId.data,
        p_request_id: requestId.data,
        p_actor_id: requester.id,
        p_decision: input.data.decision,
      });
      if (error) {
        if (/request not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/already been reviewed|membership and seat must remain active|restore the class/i.test(error.message)) {
          return res.status(409).json({ error: error.message });
        }
        if (/school administrator|active school subscription|required/i.test(error.message)) {
          return res.status(403).json({ error: error.message });
        }
        throw new Error(error.message);
      }
      return res.json({ requestId: requestId.data, status: input.data.decision === "approve" ? "approved" : "denied" });
    } catch (error) {
      console.error("Could not review class join request:", error);
      return res.status(500).json({ error: "Could not review class join request" });
    }
  });

  app.get("/api/schools/:schoolId/learning/resources", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });

    try {
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      if (!membership) return res.status(403).json({ error: "Active school membership required" });
      const client = createSupabaseAdminClient();
      const schoolStaff = ["school_admin", "teacher"].includes(membership.role);
      let resourceIds: string[] | undefined;
      if (schoolStaff) {
        const access = await requireSchoolLearningStaff(schoolId.data, requester.id, res);
        if (!access) return;
      } else {
        if (membership.role !== "student") return res.status(403).json({ error: "School learning access required" });
        const [school, entitlement, seats, targets, classMemberships] = await Promise.all([
          client.from("schools").select("status").eq("id", schoolId.data).maybeSingle(),
          storage.getActiveSchoolEntitlement(schoolId.data),
          storage.getSchoolSeatAssignments(schoolId.data),
          client.from("school_learning_resource_targets").select("resource_id").eq("student_id", requester.id),
          client.from("school_class_memberships").select("class_id").eq("student_id", requester.id).eq("status", "active"),
        ]);
        if (school.error) throw new Error(school.error.message);
        if (targets.error) throw new Error(targets.error.message);
        if (classMemberships.error) throw new Error(classMemberships.error.message);
        if (school.data?.status !== "active" || !entitlement
          || !seats.some((seat) => seat.userId === requester.id && seat.role === "student")) {
          return res.json([]);
        }
        const activeClassIds = (classMemberships.data ?? []).map((membership) => membership.class_id);
        let classResourceIds: string[] = [];
        if (activeClassIds.length) {
          const { data: activeClasses, error: classesError } = await client
            .from("school_classes")
            .select("id")
            .eq("school_id", schoolId.data)
            .eq("status", "active")
            .in("id", activeClassIds);
          if (classesError) throw new Error(classesError.message);
          const eligibleClassIds = (activeClasses ?? []).map((schoolClass) => schoolClass.id);
          if (eligibleClassIds.length) {
            const { data: classTargets, error: classTargetsError } = await client
              .from("school_learning_resource_class_targets")
              .select("resource_id")
              .in("class_id", eligibleClassIds);
            if (classTargetsError) throw new Error(classTargetsError.message);
            classResourceIds = (classTargets ?? []).map((target) => target.resource_id);
          }
        }
        resourceIds = Array.from(new Set([
          ...(targets.data ?? []).map((target) => target.resource_id),
          ...classResourceIds,
        ]));
        if (!resourceIds.length) return res.json([]);
      }

      let query = client
        .from("school_learning_resources")
        .select("id,school_id,type,title,content,file_name,due_at,status,created_by,created_at,updated_at")
        .eq("school_id", schoolId.data)
        .order("created_at", { ascending: false });
      if (!schoolStaff) query = query.eq("status", "active").in("id", resourceIds!);
      const { data: resources, error } = await query;
      if (error) throw new Error(error.message);
      if (!schoolStaff || !resources?.length) return res.json(resources ?? []);

      const resourceIdsForTargets = resources.map((resource) => resource.id);
      const [targets, classTargets] = await Promise.all([
        client.from("school_learning_resource_targets").select("resource_id,student_id").in("resource_id", resourceIdsForTargets),
        client.from("school_learning_resource_class_targets").select("resource_id,class_id").in("resource_id", resourceIdsForTargets),
      ]);
      const targetsError = targets.error ?? classTargets.error;
      if (targetsError) throw new Error(targetsError.message);
      const studentsByResource = new Map<string, string[]>();
      for (const target of targets.data ?? []) {
        const students = studentsByResource.get(target.resource_id) ?? [];
        students.push(target.student_id);
        studentsByResource.set(target.resource_id, students);
      }
      const classesByResource = new Map<string, string[]>();
      for (const target of classTargets.data ?? []) {
        const classes = classesByResource.get(target.resource_id) ?? [];
        classes.push(target.class_id);
        classesByResource.set(target.resource_id, classes);
      }
      return res.json(resources.map((resource) => ({
        ...resource,
        student_ids: studentsByResource.get(resource.id) ?? [],
        class_ids: classesByResource.get(resource.id) ?? [],
      })));
    } catch (error) {
      console.error("Could not load school learning resources:", error);
      return res.status(500).json({ error: "Could not load school resources" });
    }
  });

  app.post("/api/schools/:schoolId/learning/resources", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    const input = schoolResourceCreateSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      const access = await requireSchoolLearningStaff(schoolId.data, requester.id, res);
      if (!access) return;
      const client = createSupabaseAdminClient();
      let filePath: string | null = null;
      let fileName: string | null = null;
      if (input.data.file) {
        const encodedFile = input.data.file.contentBase64;
        if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encodedFile)) {
          return res.status(400).json({ error: "The PDF upload is not valid base64 data" });
        }
        const bytes = Buffer.from(encodedFile, "base64");
        if (!bytes.length || bytes.length > 3 * 1024 * 1024) {
          return res.status(413).json({ error: "PDF files must be 3 MB or smaller" });
        }
        if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
          return res.status(400).json({ error: "Only valid PDF files can be uploaded" });
        }
        fileName = input.data.file.name
          .replace(/[^\w.-]/g, "_")
          .replace(/^\.+/, "")
          .slice(-180);
        if (!fileName.toLowerCase().endsWith(".pdf")) {
          return res.status(400).json({ error: "The attachment must have a .pdf filename" });
        }
        filePath = `${schoolId.data}/${randomUUID()}.pdf`;
        const { error: uploadError } = await client.storage
          .from("school-learning-resources")
          .upload(filePath, bytes, { contentType: "application/pdf", upsert: false });
        if (uploadError) throw new Error(uploadError.message);
      }

      const { data: resourceId, error } = await client.rpc("create_school_learning_resource_with_targets", {
        p_school_id: schoolId.data,
        p_actor_id: requester.id,
        p_type: input.data.type,
        p_title: input.data.title,
        p_content: input.data.content,
        p_file_path: filePath,
        p_file_name: fileName,
        p_due_at: input.data.dueAt ?? null,
        p_student_ids: input.data.studentIds,
        p_class_ids: input.data.classIds,
      });
      if (error) {
        if (filePath) {
          const { error: cleanupError } = await client.storage.from("school-learning-resources").remove([filePath]);
          if (cleanupError) console.error("Could not clean up rejected school resource upload:", cleanupError.message);
        }
        if (/active student membership and seat|active school class|resource (class )?target/i.test(error.message)) return res.status(409).json({ error: error.message });
        if (/active school subscription|school staff membership|required/i.test(error.message)) return res.status(403).json({ error: error.message });
        throw new Error(error.message);
      }
      const { data: resource, error: fetchError } = await client
        .from("school_learning_resources")
        .select("id,school_id,type,title,content,file_name,due_at,status,created_by,created_at,updated_at")
        .eq("id", resourceId)
        .single();
      if (fetchError) throw new Error(fetchError.message);
      return res.status(201).json(resource);
    } catch (error) {
      console.error("Could not publish school learning resource:", error);
      return res.status(500).json({ error: "Could not publish school resource" });
    }
  });

  app.patch("/api/schools/:schoolId/learning/resources/:resourceId/status", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const resourceId = z.string().uuid().safeParse(req.params.resourceId);
    const input = schoolResourceStatusSchema.safeParse(req.body);
    if (!schoolId.success || !resourceId.success) return res.status(400).json({ error: "Invalid school or resource ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolLearningStaff(schoolId.data, requester.id, res))) return;
      const { data: resource, error } = await createSupabaseAdminClient()
        .from("school_learning_resources")
        .update({ status: input.data.status, updated_at: new Date().toISOString() })
        .eq("id", resourceId.data)
        .eq("school_id", schoolId.data)
        .select("id,status")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!resource) return res.status(404).json({ error: "School resource not found" });
      return res.json(resource);
    } catch (error) {
      console.error("Could not update school resource status:", error);
      return res.status(500).json({ error: "Could not update school resource" });
    }
  });

  app.get("/api/schools/:schoolId/learning/resources/:resourceId/download", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const resourceId = z.string().uuid().safeParse(req.params.resourceId);
    if (!schoolId.success || !resourceId.success) return res.status(400).json({ error: "Invalid school or resource ID" });

    try {
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      if (!membership) return res.status(403).json({ error: "Active school membership required" });
      const staff = ["school_admin", "teacher"].includes(membership.role);
      if (staff) {
        if (!(await requireSchoolLearningStaff(schoolId.data, requester.id, res))) return;
      } else if (membership.role !== "student" || !(await canStudentReadSchoolResource(schoolId.data, resourceId.data, requester.id))) {
        return res.status(403).json({ error: "You cannot access this school resource" });
      }

      const { data: resource, error } = await createSupabaseAdminClient()
        .from("school_learning_resources")
        .select("file_path,file_name,status")
        .eq("id", resourceId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!resource) return res.status(404).json({ error: "School resource not found" });
      if (!resource.file_path || !resource.file_name) return res.status(404).json({ error: "This resource has no attached PDF" });
      if (!staff && resource.status !== "active") return res.status(404).json({ error: "School resource not found" });

      const { data: signedUrl, error: signedUrlError } = await createSupabaseAdminClient()
        .storage.from("school-learning-resources")
        .createSignedUrl(resource.file_path, 60, { download: resource.file_name });
      if (signedUrlError) throw new Error(signedUrlError.message);
      return res.json({ url: signedUrl.signedUrl, expiresInSeconds: 60 });
    } catch (error) {
      console.error("Could not create school resource download link:", error);
      return res.status(500).json({ error: "Could not prepare school resource download" });
    }
  });

  app.get("/api/schools/:schoolId/learning/courses", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });

    try {
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      const client = createSupabaseAdminClient();
      if (membership && ["school_admin", "teacher"].includes(membership.role)) {
        const access = await requireSchoolLearningStaff(schoolId.data, requester.id, res);
        if (!access) return;
        if (access.entitlement.plan !== "pro") return res.json([]);
        const { data, error } = await client
          .from("school_private_courses")
          .select("id,school_id,title,description,status,created_by,created_at,updated_at")
          .eq("school_id", schoolId.data)
          .order("created_at", { ascending: false });
        if (error) throw new Error(error.message);
        return res.json(data ?? []);
      }

      if (!membership || membership.role !== "student") {
        return res.status(403).json({ error: "Active student school membership required" });
      }

      const [rosterRows, classRosterRows, entitlement, seat] = await Promise.all([
        client.from("school_private_course_rosters").select("course_id").eq("student_id", requester.id),
        client.from("school_private_course_class_rosters").select("course_id").eq("student_id", requester.id),
        storage.getActiveSchoolEntitlement(schoolId.data),
        client.from("school_seat_assignments")
          .select("user_id")
          .eq("school_id", schoolId.data)
          .eq("user_id", requester.id)
          .eq("role", "student")
          .eq("status", "active")
          .maybeSingle(),
      ]);
      if (rosterRows.error) throw new Error(rosterRows.error.message);
      if (classRosterRows.error) throw new Error(classRosterRows.error.message);
      if (seat.error) throw new Error(seat.error.message);
      const existingCourseIds = new Set([
        ...(rosterRows.data ?? []).map((row) => row.course_id),
        ...(classRosterRows.data ?? []).map((row) => row.course_id),
      ]);
      const hasActiveStudentSeat = !!seat.data;

      const { data: courses, error: coursesError } = await client
        .from("school_private_courses")
        .select("id,school_id,title,description,status,created_by,created_at,updated_at")
        .eq("school_id", schoolId.data)
        .order("created_at", { ascending: false });
      if (coursesError) throw new Error(coursesError.message);

      const pendingRequests = await client
        .from("school_private_course_access_requests")
        .select("course_id")
        .eq("student_id", requester.id)
        .eq("status", "pending");
      if (pendingRequests.error) throw new Error(pendingRequests.error.message);
      const pendingCourseIds = new Set((pendingRequests.data ?? []).map((request) => request.course_id));
      const canRequestCourses = entitlement?.plan === "pro";
      const courseIdsToCheck = (courses ?? [])
        .filter((course) => existingCourseIds.has(course.id))
        .map((course) => course.id);
      const accessResults = await Promise.all(courseIdsToCheck.map(async (courseId) => ({
        courseId,
        accessible: await canStudentReadSchoolCourse(schoolId.data, courseId, requester.id),
      })));
      const accessibleCourseIds = new Set(accessResults
        .filter((result) => result.accessible)
        .map((result) => result.courseId));
      const studentCourses = (courses ?? []).map((course) => {
        const hasPendingRequest = pendingCourseIds.has(course.id);
        const accessible = accessibleCourseIds.has(course.id);
        if (course.status !== "published" && !accessible && !hasPendingRequest) return null;
        if (!accessible && !canRequestCourses && !hasPendingRequest) return null;
        return {
          ...course,
          student_access: accessible
            ? "assigned" as const
            : hasPendingRequest
              ? "pending" as const
              : hasActiveStudentSeat
                ? "available" as const
                : "seat_required" as const,
        };
      });
      return res.json(studentCourses.filter((course) => course !== null));
    } catch (error) {
      console.error("Could not load school private courses:", error);
      return res.status(500).json({ error: "Could not load school courses" });
    }
  });

  app.post("/api/schools/:schoolId/learning/courses/:courseId/access-requests", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    if (!schoolId.success || !courseId.success) return res.status(400).json({ error: "Invalid school or course ID" });

    try {
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      if (!membership || membership.role !== "student") {
        return res.status(403).json({ error: "Active student school membership required" });
      }
      const { data, error } = await createSupabaseAdminClient().rpc("request_school_private_course_access", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_student_id: requester.id,
      });
      if (error) {
        if (/already pending|already have access|duplicate key/i.test(error.message)) return res.status(409).json({ error: error.message });
        if (/published school course not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/student school membership|student seat/i.test(error.message)) return res.status(409).json({ error: error.message });
        if (/School Pro term|required|School not found or active/i.test(error.message)) return res.status(403).json({ error: error.message });
        throw new Error(error.message);
      }
      return res.status(201).json(data);
    } catch (error) {
      console.error("Could not request school course access:", error);
      return res.status(500).json({ error: "Could not request school course access" });
    }
  });

  app.get("/api/schools/:schoolId/learning/courses/:courseId/access-requests", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    if (!schoolId.success || !courseId.success) return res.status(400).json({ error: "Invalid school or course ID" });

    try {
      const access = await requireSchoolCourseStaff(schoolId.data, requester.id, res);
      if (!access) return;
      if (access.role !== "school_admin") {
        return res.status(403).json({ error: "School administrator access required" });
      }
      const client = createSupabaseAdminClient();
      const { data: course, error: courseError } = await client
        .from("school_private_courses")
        .select("id")
        .eq("id", courseId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (courseError) throw new Error(courseError.message);
      if (!course) return res.status(404).json({ error: "School course not found" });

      const { data: requests, error: requestError } = await client
        .from("school_private_course_access_requests")
        .select("id,student_id,requested_at")
        .eq("course_id", courseId.data)
        .eq("status", "pending")
        .order("requested_at", { ascending: true });
      if (requestError) throw new Error(requestError.message);
      if (!requests?.length) return res.json([]);

      const { data: profiles, error: profilesError } = await client
        .from("profiles")
        .select("id,full_name,email")
        .in("id", requests.map((request) => request.student_id));
      if (profilesError) throw new Error(profilesError.message);
      const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      return res.json(requests.map((request) => {
        const student = profilesById.get(request.student_id);
        return {
          ...request,
          student_name: student?.full_name ?? "Student",
          student_email: student?.email ?? "",
        };
      }));
    } catch (error) {
      console.error("Could not load school course access requests:", error);
      return res.status(500).json({ error: "Could not load course access requests" });
    }
  });

  app.post("/api/schools/:schoolId/learning/courses/:courseId/access-requests/:requestId/review", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const requestId = z.string().uuid().safeParse(req.params.requestId);
    const input = schoolCourseAccessRequestReviewSchema.safeParse(req.body);
    if (!schoolId.success || !courseId.success || !requestId.success) {
      return res.status(400).json({ error: "Invalid school, course, or request ID" });
    }
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      const access = await requireSchoolCourseStaff(schoolId.data, requester.id, res);
      if (!access) return;
      if (access.role !== "school_admin") {
        return res.status(403).json({ error: "School administrator access required" });
      }
      const { error } = await createSupabaseAdminClient().rpc("review_school_private_course_access_request", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_request_id: requestId.data,
        p_actor_id: requester.id,
        p_decision: input.data.decision,
      });
      if (error) {
        if (/request not found|school course not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/already been reviewed|membership and seat must remain active|restore the course|roster limit has been reached/i.test(error.message)) {
          return res.status(409).json({ error: error.message });
        }
        if (/School Pro term|required|School not found or active/i.test(error.message)) return res.status(403).json({ error: error.message });
        throw new Error(error.message);
      }
      return res.json({ reviewed: true });
    } catch (error) {
      console.error("Could not review school course access request:", error);
      return res.status(500).json({ error: "Could not review course access request" });
    }
  });

  app.post("/api/schools/:schoolId/learning/courses", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    const input = schoolPrivateCourseCreateSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const client = createSupabaseAdminClient();
      const { data: courseId, error } = await client.rpc("create_school_private_course_with_targets", {
        p_school_id: schoolId.data,
        p_actor_id: requester.id,
        p_title: input.data.title,
        p_description: input.data.description,
        p_modules: input.data.modules,
        p_student_ids: input.data.studentIds,
        p_class_ids: input.data.classIds,
      });
      if (error) {
        const message = error.message || "Could not create school course";
        if (/active student membership and seat|unique students|unique classes|class target|choose between/i.test(message)) {
          return res.status(409).json({ error: message });
        }
        if (/School Pro term|school staff membership|required/i.test(message)) {
          return res.status(403).json({ error: message });
        }
        throw new Error(message);
      }
      const { data: course, error: fetchError } = await client
        .from("school_private_courses")
        .select("id,school_id,title,description,status,created_by,created_at,updated_at")
        .eq("id", courseId)
        .single();
      if (fetchError) throw new Error(fetchError.message);
      return res.status(201).json(course);
    } catch (error) {
      console.error("Could not create school private course:", error);
      return res.status(500).json({ error: "Could not create school course" });
    }
  });

  app.get("/api/schools/:schoolId/learning/courses/:courseId", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    if (!schoolId.success || !courseId.success) return res.status(400).json({ error: "Invalid school or course ID" });

    try {
      const client = createSupabaseAdminClient();
      const { data: course, error: courseError } = await client
        .from("school_private_courses")
        .select("id,school_id,title,description,status,created_by,created_at,updated_at")
        .eq("id", courseId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (courseError) throw new Error(courseError.message);
      if (!course) return res.status(404).json({ error: "School course not found" });

      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      const isStaff = !!membership && ["school_admin", "teacher"].includes(membership.role);
      if (isStaff) {
        if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      } else if (!(await canStudentReadSchoolCourse(schoolId.data, courseId.data, requester.id))) {
        return res.status(403).json({ error: "You are not assigned to this school course" });
      }

      const { data: modules, error: modulesError } = await client
        .from("school_private_course_modules")
        .select("id,course_id,title,sort_order,content,content_blocks,video_urls,parent_module_id,duration_minutes")
        .eq("course_id", courseId.data)
        .order("sort_order", { ascending: true });
      if (modulesError) throw new Error(modulesError.message);
      let quizQuery = client
        .from("school_private_course_quizzes")
        .select("id,course_id,module_id,title,pass_score,questions,revision,status,created_at,updated_at")
        .eq("course_id", courseId.data);
      if (!isStaff) quizQuery = quizQuery.eq("status", "published");
      const { data: quizRows, error: quizError } = await quizQuery;
      if (quizError) throw new Error(quizError.message);

      let quizzes = quizRows ?? [];
      let lessonProgress: Record<string, {
        moduleId: string;
        title: string;
        order: number;
        completedAt: string | null;
        quizAttemptCount: number;
        latestScore: number | null;
        latestTotal: number | null;
        latestPassed: boolean | null;
        quizPassed: boolean;
      }> = {};
      let canInteract = isStaff;
      if (!isStaff) {
        const [completions, attempts, interaction] = await Promise.all([
          client
            .from("school_private_course_module_completions")
            .select("module_id,completed_at")
            .eq("course_id", courseId.data)
            .eq("student_id", requester.id),
          client
            .from("school_private_course_quiz_attempts")
            .select("module_id,quiz_id,quiz_revision,score,total_questions,passed,attempted_at")
            .eq("course_id", courseId.data)
            .eq("student_id", requester.id)
            .order("attempted_at", { ascending: false }),
          client.rpc("school_private_course_student_can_interact", {
            p_school_id: schoolId.data,
            p_course_id: courseId.data,
            p_student_id: requester.id,
          }),
        ]);
        if (completions.error) throw new Error(completions.error.message);
        if (attempts.error) throw new Error(attempts.error.message);
        if (interaction.error) throw new Error(interaction.error.message);
        canInteract = interaction.data === true;

        const completionByModule = new Map(
          (completions.data ?? []).map((completion) => [completion.module_id, completion.completed_at]),
        );
        const quizById = new Map(quizzes.map((quiz) => [quiz.id, quiz]));
        const attemptsByModule = new Map<string, typeof attempts.data>();
        for (const attempt of attempts.data ?? []) {
          const quiz = quizById.get(attempt.quiz_id);
          if (!quiz || quiz.revision !== attempt.quiz_revision || quiz.status !== "published") continue;
          const moduleAttempts = attemptsByModule.get(attempt.module_id) ?? [];
          moduleAttempts.push(attempt);
          attemptsByModule.set(attempt.module_id, moduleAttempts);
        }
        for (const module of modules ?? []) {
          if (!module.parent_module_id) continue;
          const moduleAttempts = attemptsByModule.get(module.id) ?? [];
          const latestAttempt = moduleAttempts[0];
          lessonProgress[module.id] = {
            moduleId: module.id,
            title: module.title,
            order: module.sort_order,
            completedAt: completionByModule.get(module.id) ?? null,
            quizAttemptCount: moduleAttempts.length,
            latestScore: latestAttempt?.score ?? null,
            latestTotal: latestAttempt?.total_questions ?? null,
            latestPassed: latestAttempt?.passed ?? null,
            quizPassed: moduleAttempts.some((attempt) => attempt.passed),
          };
        }
        quizzes = quizzes.map((quiz) => ({
          ...quiz,
          questions: (quiz.questions as Array<Record<string, unknown>>).map(({
            correctAnswer: _answer,
            correctAnswerBase: _answerBase,
            ...question
          }) => question),
        }));
      }
      let rosterStudentIds: string[] | undefined;
      let classTargetIds: string[] | undefined;
      if (isStaff) {
        const [roster, classTargets] = await Promise.all([
          client.from("school_private_course_rosters")
            .select("student_id")
            .eq("course_id", courseId.data)
            .eq("status", "active"),
          client.from("school_private_course_class_targets")
            .select("class_id")
            .eq("course_id", courseId.data),
        ]);
        if (roster.error) throw new Error(roster.error.message);
        if (classTargets.error) throw new Error(classTargets.error.message);
        rosterStudentIds = (roster.data ?? []).map((row) => row.student_id);
        classTargetIds = (classTargets.data ?? []).map((target) => target.class_id);
      }
      const studentLessonLocks = new Set<string>();
      if (!isStaff) {
        const orderedRoots = (modules ?? [])
          .filter((module) => !module.parent_module_id)
          .sort((left, right) => left.sort_order - right.sort_order || left.id.localeCompare(right.id));
        const rootOrder = new Map(orderedRoots.map((module, index) => [module.id, index]));
        const orderedLessons = (modules ?? [])
          .filter((module) => !!module.parent_module_id)
          .sort((left, right) =>
            (rootOrder.get(left.parent_module_id ?? "") ?? 0) - (rootOrder.get(right.parent_module_id ?? "") ?? 0)
            || left.sort_order - right.sort_order
            || left.id.localeCompare(right.id),
          );
        getLockedSchoolLessonIds(orderedLessons, quizzes, lessonProgress).forEach((id) => studentLessonLocks.add(id));
      }
      const visibleModules = (modules ?? []).map((module) => studentLessonLocks.has(module.id)
        ? { ...module, content: "", content_blocks: null, video_urls: [] }
        : module);
      const visibleQuizzes = quizzes.map((quiz) => studentLessonLocks.has(quiz.module_id)
        ? { ...quiz, questions: [] }
        : quiz);
      return res.json({
        course,
        modules: visibleModules,
        quizzes: visibleQuizzes,
        lessonProgress,
        canInteract,
        rosterStudentIds,
        classTargetIds,
      });
    } catch (error) {
      console.error("Could not load school private course:", error);
      return res.status(500).json({ error: "Could not load school course" });
    }
  });

  app.patch("/api/schools/:schoolId/learning/courses/:courseId", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const input = schoolPrivateCourseUpdateSchema.safeParse(req.body);
    if (!schoolId.success || !courseId.success) return res.status(400).json({ error: "Invalid school or course ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const { data: course, error } = await createSupabaseAdminClient()
        .from("school_private_courses")
        .update({ ...input.data, updated_at: new Date().toISOString() })
        .eq("id", courseId.data)
        .eq("school_id", schoolId.data)
        .select("id,school_id,title,description,status,created_by,created_at,updated_at")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!course) return res.status(404).json({ error: "School course not found" });
      return res.json(course);
    } catch (error) {
      console.error("Could not update school private course:", error);
      return res.status(500).json({ error: "Could not update school course" });
    }
  });

  app.patch("/api/schools/:schoolId/learning/courses/:courseId/status", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const input = schoolPrivateCourseStatusSchema.safeParse(req.body);
    if (!schoolId.success || !courseId.success) return res.status(400).json({ error: "Invalid school or course ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const client = createSupabaseAdminClient();
      const { data: existingCourse, error: existingCourseError } = await client
        .from("school_private_courses")
        .select("id,status,archived_at")
        .eq("id", courseId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (existingCourseError) throw new Error(existingCourseError.message);
      if (!existingCourse) return res.status(404).json({ error: "School course not found" });
      const archivedAt = input.data.status === "archived"
        ? existingCourse.status === "archived" ? existingCourse.archived_at : new Date().toISOString()
        : null;
      const { data: course, error } = await client
        .from("school_private_courses")
        .update({ status: input.data.status, archived_at: archivedAt, updated_at: new Date().toISOString() })
        .eq("id", courseId.data)
        .eq("school_id", schoolId.data)
        .select("id,school_id,title,description,status,archived_at,created_by,created_at,updated_at")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!course) return res.status(404).json({ error: "School course not found" });
      return res.json(course);
    } catch (error) {
      console.error("Could not change school private course status:", error);
      return res.status(500).json({ error: "Could not update school course status" });
    }
  });

  app.put("/api/schools/:schoolId/learning/courses/:courseId/roster", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const input = schoolPrivateCourseRosterSchema.safeParse(req.body);
    if (!schoolId.success || !courseId.success) return res.status(400).json({ error: "Invalid school or course ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const { error } = await createSupabaseAdminClient().rpc("set_school_private_course_roster", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_actor_id: requester.id,
        p_student_ids: input.data.studentIds,
      });
      if (error) {
        if (/active student membership and seat|unique students|no more than 500|choose no more/i.test(error.message)) {
          return res.status(409).json({ error: error.message });
        }
        if (/active School Pro term|school staff membership|required/i.test(error.message)) {
          return res.status(403).json({ error: error.message });
        }
        if (/School course not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        throw new Error(error.message);
      }
      return res.json({ studentIds: input.data.studentIds });
    } catch (error) {
      console.error("Could not update school course roster:", error);
      return res.status(500).json({ error: "Could not update school course roster" });
    }
  });

  app.put("/api/schools/:schoolId/learning/courses/:courseId/class-targets", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const input = schoolPrivateCourseClassTargetsSchema.safeParse(req.body);
    if (!schoolId.success || !courseId.success) return res.status(400).json({ error: "Invalid school or course ID" });
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const { error } = await createSupabaseAdminClient().rpc("set_school_private_course_class_targets", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_actor_id: requester.id,
        p_class_ids: input.data.classIds,
      });
      if (error) {
        if (/active School Pro term|school staff membership|required/i.test(error.message)) {
          return res.status(403).json({ error: error.message });
        }
        if (/school course not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/class target|unique classes|no more than 200/i.test(error.message)) {
          return res.status(409).json({ error: error.message });
        }
        throw new Error(error.message);
      }
      return res.json({ classIds: input.data.classIds });
    } catch (error) {
      console.error("Could not update school course class targets:", error);
      return res.status(500).json({ error: "Could not update school course class targets" });
    }
  });

  app.patch("/api/schools/:schoolId/learning/courses/:courseId/modules/:moduleId", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const moduleId = z.string().uuid().safeParse(req.params.moduleId);
    const input = schoolPrivateCourseModuleUpdateSchema.safeParse(req.body);
    if (!schoolId.success || !courseId.success || !moduleId.success) {
      return res.status(400).json({ error: "Invalid school, course, or module ID" });
    }
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (input.data.title !== undefined) update.title = input.data.title;
      if (input.data.sortOrder !== undefined) update.sort_order = input.data.sortOrder;
      if (input.data.content !== undefined) update.content = input.data.content;
      if (input.data.contentBlocks !== undefined) update.content_blocks = input.data.contentBlocks;
      if (input.data.videoUrls !== undefined) update.video_urls = input.data.videoUrls;
      if (input.data.durationMinutes !== undefined) update.duration_minutes = input.data.durationMinutes;

      const client = createSupabaseAdminClient();
      const { data: course, error: courseLookupError } = await client
        .from("school_private_courses")
        .select("id")
        .eq("id", courseId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (courseLookupError) throw new Error(courseLookupError.message);
      if (!course) return res.status(404).json({ error: "School course not found" });
      const { data: existingModule, error: moduleLookupError } = await client
        .from("school_private_course_modules")
        .select("id,parent_module_id,sort_order")
        .eq("id", moduleId.data)
        .eq("course_id", courseId.data)
        .maybeSingle();
      if (moduleLookupError) throw new Error(moduleLookupError.message);
      if (!existingModule) return res.status(404).json({ error: "School course module not found" });
      if (input.data.sortOrder !== undefined && input.data.sortOrder !== existingModule.sort_order) {
        let siblingsQuery = client
          .from("school_private_course_modules")
          .select("id")
          .eq("course_id", courseId.data)
          .eq("sort_order", input.data.sortOrder)
          .neq("id", moduleId.data);
        siblingsQuery = existingModule.parent_module_id
          ? siblingsQuery.eq("parent_module_id", existingModule.parent_module_id)
          : siblingsQuery.is("parent_module_id", null);
        const { data: conflictingSiblings, error: siblingError } = await siblingsQuery.limit(1);
        if (siblingError) throw new Error(siblingError.message);
        if (conflictingSiblings?.length) return res.status(409).json({ error: "That order number is already in use for this module level" });
      }
      const { data: module, error } = await client
        .from("school_private_course_modules")
        .update(update)
        .eq("id", moduleId.data)
        .eq("course_id", courseId.data)
        .select("id,course_id,title,sort_order,content,content_blocks,video_urls,parent_module_id,duration_minutes")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!module) return res.status(404).json({ error: "School course module not found" });
      const { error: courseError } = await client
        .from("school_private_courses")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", courseId.data)
        .eq("school_id", schoolId.data);
      if (courseError) throw new Error(courseError.message);
      return res.json(module);
    } catch (error) {
      console.error("Could not update school course module:", error);
      return res.status(500).json({ error: "Could not update school course module" });
    }
  });

  app.delete("/api/schools/:schoolId/learning/courses/:courseId/modules/:moduleId", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const moduleId = z.string().uuid().safeParse(req.params.moduleId);
    if (!schoolId.success || !courseId.success || !moduleId.success) {
      return res.status(400).json({ error: "Invalid school, course, or module ID" });
    }

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const { data: deleted, error } = await createSupabaseAdminClient().rpc("delete_school_private_course_module_tree", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_module_id: moduleId.data,
      });
      if (error) throw new Error(error.message);
      if (!deleted) return res.status(404).json({ error: "School course module not found" });
      return res.json({ deleted: true });
    } catch (error) {
      console.error("Could not delete school course module:", error);
      return res.status(500).json({ error: "Could not delete school course module" });
    }
  });

  app.put("/api/schools/:schoolId/learning/courses/:courseId/modules/:moduleId/quiz", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const moduleId = z.string().uuid().safeParse(req.params.moduleId);
    const input = schoolPrivateCourseQuizSaveSchema.safeParse(req.body);
    if (!schoolId.success || !courseId.success || !moduleId.success) {
      return res.status(400).json({ error: "Invalid school, course, or lesson ID" });
    }
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const client = createSupabaseAdminClient();
      const { data: quizId, error } = await client.rpc("save_school_private_course_quiz", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_module_id: moduleId.data,
        p_actor_id: requester.id,
        p_title: input.data.title,
        p_pass_score: input.data.passScore,
        p_questions: input.data.questions,
      });
      if (error) {
        if (/active School Pro term|school staff membership|required|teacher seat/i.test(error.message)) {
          return res.status(403).json({ error: error.message });
        }
        if (/lesson not found|quiz not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/invalid school course quiz|quiz question|unique/i.test(error.message)) {
          return res.status(400).json({ error: error.message });
        }
        throw new Error(error.message);
      }
      const { data: quiz, error: fetchError } = await client
        .from("school_private_course_quizzes")
        .select("id,course_id,module_id,title,pass_score,questions,status,created_at,updated_at")
        .eq("id", quizId)
        .single();
      if (fetchError) throw new Error(fetchError.message);
      return res.json(quiz);
    } catch (error) {
      console.error("Could not save school course quiz:", error);
      return res.status(500).json({ error: "Could not save school course quiz" });
    }
  });

  app.delete("/api/schools/:schoolId/learning/courses/:courseId/modules/:moduleId/quiz", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const moduleId = z.string().uuid().safeParse(req.params.moduleId);
    if (!schoolId.success || !courseId.success || !moduleId.success) {
      return res.status(400).json({ error: "Invalid school, course, or lesson ID" });
    }

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const { error } = await createSupabaseAdminClient().rpc("archive_school_private_course_quiz", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_module_id: moduleId.data,
        p_actor_id: requester.id,
      });
      if (error) {
        if (/active School Pro term|school staff membership|required|teacher seat/i.test(error.message)) {
          return res.status(403).json({ error: error.message });
        }
        if (/quiz not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        throw new Error(error.message);
      }
      return res.json({ archived: true });
    } catch (error) {
      console.error("Could not archive school course quiz:", error);
      return res.status(500).json({ error: "Could not archive school course quiz" });
    }
  });

  app.post("/api/schools/:schoolId/learning/courses/:courseId/modules/:moduleId/quiz/attempts", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const moduleId = z.string().uuid().safeParse(req.params.moduleId);
    const input = schoolPrivateCourseQuizSubmissionSchema.safeParse(req.body);
    if (!schoolId.success || !courseId.success || !moduleId.success) {
      return res.status(400).json({ error: "Invalid school, course, or lesson ID" });
    }
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      const { data: result, error } = await createSupabaseAdminClient().rpc("submit_school_private_course_quiz_attempt", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_module_id: moduleId.data,
        p_student_id: requester.id,
        p_answers: input.data.answers,
      });
      if (error) {
        if (/active School Pro course access/i.test(error.message)) return res.status(403).json({ error: error.message });
        if (/quiz not found|lesson not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/invalid quiz answers|answers must be an object/i.test(error.message)) return res.status(400).json({ error: error.message });
        if (/pass previous lesson quizzes/i.test(error.message)) return res.status(409).json({ error: error.message });
        throw new Error(error.message);
      }
      return res.json(result);
    } catch (error) {
      console.error("Could not submit school course quiz:", error);
      return res.status(500).json({ error: "Could not submit school course quiz" });
    }
  });

  app.post("/api/schools/:schoolId/learning/courses/:courseId/modules/:moduleId/complete", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    const moduleId = z.string().uuid().safeParse(req.params.moduleId);
    if (!schoolId.success || !courseId.success || !moduleId.success) {
      return res.status(400).json({ error: "Invalid school, course, or lesson ID" });
    }

    try {
      const { data: completedAt, error } = await createSupabaseAdminClient().rpc("mark_school_private_course_module_complete", {
        p_school_id: schoolId.data,
        p_course_id: courseId.data,
        p_module_id: moduleId.data,
        p_student_id: requester.id,
      });
      if (error) {
        if (/active School Pro course access/i.test(error.message)) return res.status(403).json({ error: error.message });
        if (/lesson not found/i.test(error.message)) return res.status(404).json({ error: error.message });
        if (/pass (this lesson quiz|previous lesson quizzes)/i.test(error.message)) return res.status(409).json({ error: error.message });
        throw new Error(error.message);
      }
      return res.json({ completedAt });
    } catch (error) {
      console.error("Could not mark school course lesson complete:", error);
      return res.status(500).json({ error: "Could not mark school course lesson complete" });
    }
  });

  app.get("/api/schools/:schoolId/learning/courses/:courseId/progress", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    if (!schoolId.success || !courseId.success) return res.status(400).json({ error: "Invalid school or course ID" });

    try {
      if (!(await requireSchoolCourseStaff(schoolId.data, requester.id, res))) return;
      const client = createSupabaseAdminClient();
      const [course, modules, directRoster, classRoster] = await Promise.all([
        client.from("school_private_courses").select("id").eq("id", courseId.data).eq("school_id", schoolId.data).maybeSingle(),
        client.from("school_private_course_modules").select("id,title,sort_order,parent_module_id").eq("course_id", courseId.data).order("sort_order", { ascending: true }),
        client.from("school_private_course_rosters").select("student_id").eq("course_id", courseId.data).eq("status", "active"),
        client.from("school_private_course_class_rosters").select("student_id").eq("course_id", courseId.data).eq("status", "active"),
      ]);
      if (course.error) throw new Error(course.error.message);
      if (modules.error) throw new Error(modules.error.message);
      if (directRoster.error) throw new Error(directRoster.error.message);
      if (classRoster.error) throw new Error(classRoster.error.message);
      if (!course.data) return res.status(404).json({ error: "School course not found" });

      const assignedStudentIds = Array.from(new Set([
        ...(directRoster.data ?? []).map((row) => row.student_id),
        ...(classRoster.data ?? []).map((row) => row.student_id),
      ]));
      const lessons = (modules.data ?? []).filter((module) => module.parent_module_id);
      if (!assignedStudentIds.length) return res.json({ courseId: courseId.data, students: [] });

      const [memberships, seats] = await Promise.all([
        client.from("school_memberships").select("user_id").eq("school_id", schoolId.data).eq("role", "student").eq("status", "active").in("user_id", assignedStudentIds),
        client.from("school_seat_assignments").select("user_id").eq("school_id", schoolId.data).eq("role", "student").eq("status", "active").in("user_id", assignedStudentIds),
      ]);
      if (memberships.error) throw new Error(memberships.error.message);
      if (seats.error) throw new Error(seats.error.message);
      const activeMembershipIds = new Set((memberships.data ?? []).map((membership) => membership.user_id));
      const activeSeatIds = new Set((seats.data ?? []).map((seat) => seat.user_id));
      const studentIds = assignedStudentIds.filter((studentId) => activeMembershipIds.has(studentId) && activeSeatIds.has(studentId));
      if (!studentIds.length) return res.json({ courseId: courseId.data, students: [] });

      const [profiles, completions, quizzes, attempts] = await Promise.all([
        client.from("profiles").select("id,full_name").in("id", studentIds),
        client.from("school_private_course_module_completions").select("student_id,module_id,completed_at").eq("course_id", courseId.data).in("student_id", studentIds),
        client.from("school_private_course_quizzes").select("id,module_id,revision,status").eq("course_id", courseId.data),
        client.from("school_private_course_quiz_attempts").select("student_id,module_id,quiz_id,quiz_revision,score,total_questions,passed,attempted_at").eq("course_id", courseId.data).in("student_id", studentIds).order("attempted_at", { ascending: false }),
      ]);
      if (profiles.error) throw new Error(profiles.error.message);
      if (completions.error) throw new Error(completions.error.message);
      if (quizzes.error) throw new Error(quizzes.error.message);
      if (attempts.error) throw new Error(attempts.error.message);

      const profileById = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]));
      const completionByStudentLesson = new Map(
        (completions.data ?? []).map((completion) => [`${completion.student_id}:${completion.module_id}`, completion.completed_at]),
      );
      const quizById = new Map((quizzes.data ?? []).map((quiz) => [quiz.id, quiz]));
      const attemptsByStudentLesson = new Map<string, NonNullable<typeof attempts.data>>();
      for (const attempt of attempts.data ?? []) {
        const quiz = quizById.get(attempt.quiz_id);
        if (!quiz || quiz.status !== "published" || quiz.revision !== attempt.quiz_revision) continue;
        const key = `${attempt.student_id}:${attempt.module_id}`;
        const lessonAttempts = attemptsByStudentLesson.get(key) ?? [];
        lessonAttempts.push(attempt);
        attemptsByStudentLesson.set(key, lessonAttempts);
      }

      const students = studentIds.map((studentId) => {
        const profile = profileById.get(studentId);
        const studentLessons = lessons.map((lesson) => {
          const attemptsForLesson = attemptsByStudentLesson.get(`${studentId}:${lesson.id}`) ?? [];
          const latestAttempt = attemptsForLesson[0];
          return {
            moduleId: lesson.id,
            title: lesson.title,
            order: lesson.sort_order,
            completedAt: completionByStudentLesson.get(`${studentId}:${lesson.id}`) ?? null,
            quizAttemptCount: attemptsForLesson.length,
            latestScore: latestAttempt?.score ?? null,
            latestTotal: latestAttempt?.total_questions ?? null,
            latestPassed: latestAttempt?.passed ?? null,
            quizPassed: attemptsForLesson.some((attempt) => attempt.passed),
          };
        });
        const completedLessons = studentLessons.filter((lesson) => lesson.completedAt).length;
        return {
          studentId,
          fullName: profile?.full_name || "School learner",
          completedLessons,
          totalLessons: lessons.length,
          progressPercent: lessons.length ? Math.round((completedLessons / lessons.length) * 100) : 0,
          lessons: studentLessons,
        };
      }).sort((left, right) => left.fullName.localeCompare(right.fullName));
      return res.json({ courseId: courseId.data, students });
    } catch (error) {
      console.error("Could not load school course progress:", error);
      return res.status(500).json({ error: "Could not load school course progress" });
    }
  });

  app.get("/api/schools/:schoolId/entitlement", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    if (!(await requireSchoolAdmin(schoolId.data, requester.id, res))) return;

    try {
      const [entitlement, seats] = await Promise.all([
        storage.getActiveSchoolEntitlement(schoolId.data),
        storage.getSchoolSeatAssignments(schoolId.data),
      ]);
      const studentSeatsAssigned = seats.filter((seat) => seat.role === "student").length;
      const teacherSeatsAssigned = seats.filter((seat) => seat.role === "teacher").length;
      const capacity = entitlement
        ? getSchoolEntitlementCapacity(entitlement.plan, entitlement.studentAddonBlocks)
        : null;
      return res.json({
        entitlement: entitlement
          ? {
            ...entitlement,
            studentLimit: capacity?.studentLimit,
            teacherLimit: capacity?.teacherLimit,
            studentAddonAmountPerTerm: SCHOOL_STUDENT_ADD_ON.amountPerBlockPerTerm,
            studentsPerAddonBlock: SCHOOL_STUDENT_ADD_ON.studentsPerBlock,
          }
          : null,
        usage: { studentSeatsAssigned, teacherSeatsAssigned },
        seats,
      });
    } catch (error) {
      console.error("Could not load school entitlement:", error);
      return res.status(500).json({ error: "Could not load school entitlement" });
    }
  });

  app.post("/api/schools/:schoolId/seats", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    if (!(await requireSchoolAdmin(schoolId.data, requester.id, res))) return;
    const input = schoolSeatAssignmentSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      const assignment = await storage.grantSchoolSeat(
        schoolId.data,
        requester.id,
        input.data.userId,
        input.data.role,
      );
      return res.status(201).json({ assignment });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not assign school seat";
      if (message.includes("administrator access required") || message.includes("membership with the requested role")) {
        return res.status(403).json({ error: message });
      }
      if (message.includes("active school subscription is required")) {
        return res.status(403).json({ error: message });
      }
      if (message.includes("capacity reached") || message.includes("limit reached")) {
        return res.status(409).json({ error: message });
      }
      console.error("Could not assign school seat:", error);
      return res.status(500).json({ error: "Could not assign school seat" });
    }
  });

  app.delete("/api/schools/:schoolId/seats/:role/:userId", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    const userId = z.string().uuid().safeParse(req.params.userId);
    if (!userId.success) return res.status(400).json({ error: "Invalid user ID" });
    const role = schoolSeatRoleSchema.safeParse(req.params.role);
    if (!role.success) return res.status(400).json({ error: "Invalid school seat role" });
    if (!(await requireSchoolAdmin(schoolId.data, requester.id, res))) return;

    try {
      return res.json({
        revoked: await storage.revokeSchoolSeat(schoolId.data, requester.id, userId.data, role.data),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not revoke school seat";
      if (message.includes("administrator access required")) return res.status(403).json({ error: message });
      console.error("Could not revoke school seat:", error);
      return res.status(500).json({ error: "Could not revoke school seat" });
    }
  });

  app.get("/api/schools/:schoolId/performance-consent", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    if (requester.role !== "student") {
      return res.status(403).json({ error: "Only student accounts can manage performance sharing" });
    }
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    try {
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      if (!membership || membership.role !== "student") {
        return res.status(403).json({ error: "An active student school membership is required" });
      }
      return res.json(await storage.getSchoolPerformanceConsent(schoolId.data, requester.id));
    } catch (error) {
      console.error("Could not load school performance consent:", error);
      return res.status(500).json({ error: "Could not load performance sharing status" });
    }
  });

  app.post("/api/schools/:schoolId/performance-consent", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    if (requester.role !== "student") {
      return res.status(403).json({ error: "Only student accounts can manage performance sharing" });
    }
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    try {
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      if (!membership || membership.role !== "student") {
        return res.status(403).json({ error: "An active student school membership is required" });
      }
      const consent = await storage.grantSchoolPerformanceConsent(
        schoolId.data,
        requester.id,
        SCHOOL_PERFORMANCE_CONSENT_VERSION,
      );
      return res.json(consent);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not record performance consent";
      if (message.includes("active student school membership")) {
        return res.status(403).json({ error: message });
      }
      console.error("Could not record school performance consent:", error);
      return res.status(500).json({ error: "Could not enable performance sharing" });
    }
  });

  app.delete("/api/schools/:schoolId/performance-consent", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    if (requester.role !== "student") {
      return res.status(403).json({ error: "Only student accounts can manage performance sharing" });
    }
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    try {
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      if (!membership || membership.role !== "student") {
        return res.status(403).json({ error: "An active student school membership is required" });
      }
      return res.json(await storage.revokeSchoolPerformanceConsent(schoolId.data, requester.id));
    } catch (error) {
      console.error("Could not revoke school performance consent:", error);
      return res.status(500).json({ error: "Could not withdraw performance sharing" });
    }
  });

  app.get("/api/schools/:schoolId/performance", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    const page = schoolPerformancePageSchema.safeParse(req.query.page);
    if (!page.success) return res.status(400).json({ error: "Invalid performance report page" });
    try {
      if (!(await requireSchoolAdmin(schoolId.data, requester.id, res))) return;
      if (!(await requireActiveSchoolEntitlement(schoolId.data, res))) return;
      return res.json(await storage.getSchoolPerformanceReport(schoolId.data, requester.id, page.data ?? 0));
    } catch (error) {
      console.error("Could not load school performance report:", error);
      return res.status(500).json({ error: "Could not load school performance" });
    }
  });

  app.get("/api/schools/:schoolId/members", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    if (!(await requireSchoolAdmin(req.params.schoolId, requester.id, res))) return;
    if (!(await requireActiveSchoolEntitlement(req.params.schoolId, res))) return;
    try {
      const [members, seats] = await Promise.all([
        storage.getSchoolMembers(req.params.schoolId),
        storage.getSchoolSeatAssignments(req.params.schoolId),
      ]);
      const assignedStudentIds = new Set(
        seats.filter((seat) => seat.role === "student").map((seat) => seat.userId),
      );
      return res.json(members.map((member) => ({
        ...member,
        hasStudentSeat: member.role === "student" && assignedStudentIds.has(member.userId),
      })));
    } catch (error) {
      console.error("Could not load school members:", error);
      return res.status(500).json({ error: "Could not load school members" });
    }
  });

  app.post("/api/schools/:schoolId/join-codes", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    if (!(await requireSchoolAdmin(req.params.schoolId, requester.id, res))) return;
    const code = randomBytes(8).toString("hex").toUpperCase();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const codeHash = createHash("sha256").update(code).digest("hex");
    try {
      const id = await storage.createSchoolJoinCode(
        req.params.schoolId,
        requester.id,
        codeHash,
        expiresAt,
      );
      return res.status(201).json({ id, code, expiresAt });
    } catch (error) {
      console.error("Could not create school join code:", error);
      return res.status(500).json({ error: "Could not create a school join code" });
    }
  });

  app.post("/api/schools/join", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    if (requester.role !== "student") {
      return res.status(403).json({ error: "Only learner accounts can join using a school code" });
    }
    try {
      const { code } = joinSchoolWithCodeSchema.parse(req.body);
      const codeHash = createHash("sha256").update(code.toUpperCase()).digest("hex");
      await storage.joinSchoolWithCode(codeHash, requester.id);
      return res.status(200).json({ schools: await storage.getUserSchools(requester.id) });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Enter a valid school code" });
      const message = error instanceof Error ? error.message : "Could not join this school";
      if (message.includes("invalid, expired, or revoked") || message.includes("not currently accepting")) {
        return res.status(400).json({ error: message });
      }
      if (message.includes("active school subscription is required")) {
        return res.status(403).json({ error: message });
      }
      if (message.includes("capacity reached") || message.includes("limit reached")) {
        return res.status(409).json({ error: message });
      }
      console.error("Could not join school using code:", error);
      return res.status(500).json({ error: "Could not join this school" });
    }
  });

  app.post("/api/schools/:schoolId/invitations", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    if (!(await requireSchoolAdmin(req.params.schoolId, requester.id, res))) return;
    try {
      const input = createSchoolInvitationSchema.parse(req.body);
      const token = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await storage.createSchoolInvitation(
        req.params.schoolId,
        input.email,
        input.role,
        requester.id,
        tokenHash,
        expiresAt,
      );
      return res.status(201).json({
        email: input.email,
        role: input.role,
        token,
        expiresAt,
      });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Could not create school invitation:", error);
      return res.status(500).json({ error: "Could not create a school invitation" });
    }
  });

  app.post("/api/schools/invitations/accept", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    try {
      const { token } = acceptSchoolInvitationSchema.parse(req.body);
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await storage.acceptSchoolInvitation(tokenHash, requester.id);
      return res.status(200).json({ schools: await storage.getUserSchools(requester.id) });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "This school invitation link is invalid" });
      const message = error instanceof Error ? error.message : "Could not accept school invitation";
      if (
        message.includes("invalid, expired, or already used")
        || message.includes("Sign in with the email")
        || message.includes("not currently accepting")
      ) {
        return res.status(400).json({ error: message });
      }
      if (message.includes("active school subscription is required")) {
        return res.status(403).json({ error: message });
      }
      if (message.includes("capacity reached") || message.includes("limit reached")) {
        return res.status(409).json({ error: message });
      }
      console.error("Could not accept school invitation:", error);
      return res.status(500).json({ error: "Could not accept this school invitation" });
    }
  });

  app.delete("/api/schools/:schoolId/membership", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const membership = await storage.getSchoolMembership(req.params.schoolId, requester.id);
    if (!membership) return res.status(404).json({ error: "School membership not found" });
    if (membership.role === "school_admin") {
      const members = await storage.getSchoolMembers(req.params.schoolId);
      if (members.filter((member) => member.role === "school_admin").length <= 1) {
        return res.status(409).json({ error: "Transfer school administrator access before leaving this school" });
      }
    }
    try {
      const left = await storage.leaveSchool(req.params.schoolId, requester.id);
      return res.json({ left });
    } catch (error) {
      console.error("Could not leave school:", error);
      return res.status(500).json({ error: "Could not leave this school" });
    }
  });

  app.delete("/api/schools/:schoolId/members/:userId", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    if (!(await requireSchoolAdmin(req.params.schoolId, requester.id, res))) return;
    if (req.params.userId === requester.id) {
      return res.status(400).json({ error: "Use Leave school to remove your own membership" });
    }
    const member = await storage.getSchoolMembership(req.params.schoolId, req.params.userId);
    if (!member) return res.status(404).json({ error: "School member not found" });
    if (member.role === "school_admin") {
      const members = await storage.getSchoolMembers(req.params.schoolId);
      if (members.filter((item) => item.role === "school_admin").length <= 1) {
        return res.status(409).json({ error: "A school must have at least one administrator" });
      }
    }
    try {
      return res.json({ removed: await storage.removeSchoolMember(req.params.schoolId, req.params.userId) });
    } catch (error) {
      console.error("Could not remove school member:", error);
      return res.status(500).json({ error: "Could not remove this school member" });
    }
  });

  app.post("/api/partnership-interests", async (req, res) => {
    try {
      const input = partnershipInterestInputSchema.parse(req.body);
      await storage.createPartnershipInterest(input);
      res.status(201).json({ success: true });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Could not save school partnership interest:", error);
      res.status(500).json({ error: "Could not submit the partnership interest form. Please try again." });
    }
  });

  app.get("/api/admin/partnership-interests", async (req, res) => {
    try {
      if (!(await requireAuthenticatedPartnerAdmin(req, res))) return;
      res.json(await storage.getPartnershipInterests());
    } catch (error) {
      console.error("Could not load school partnership interests:", error);
      res.status(500).json({ error: "Could not load partnership submissions." });
    }
  });

  app.post("/api/organization-partnership-interests", async (req, res) => {
    try {
      const input = organizationPartnershipInterestInputSchema.parse(req.body);
      await storage.createOrganizationPartnershipInterest(input);
      res.status(201).json({ success: true });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Could not save organization partnership interest:", error);
      res.status(500).json({ error: "Could not submit the organization partnership form. Please try again." });
    }
  });

  app.get("/api/admin/organization-partnership-interests", async (req, res) => {
    try {
      if (!(await requireAuthenticatedPartnerAdmin(req, res))) return;
      res.json(await storage.getOrganizationPartnershipInterests());
    } catch (error) {
      console.error("Could not load organization partnership interests:", error);
      res.status(500).json({ error: "Could not load organization partnership submissions." });
    }
  });

  const canAccessModule = async (userId: string, module: Module) => {
    const courseModules = await storage.getModulesByCourse(module.courseId);
    const orderedModules = courseModules.sort((a, b) => compareModuleOrder(a, b, courseModules));
    const moduleIndex = orderedModules.findIndex((item) => item.id === module.id);
    if (moduleIndex < 0) return false;
    if (!isModuleWithinFreeTopLevelTier(module, orderedModules)) {
      const user = await storage.getUser(userId);
      const isStaff = user && ["admin", "super_admin", "superadmin", "instructor"].includes(user.role);
      if (!isStaff && !user?.hasActiveSubscription) return false;
    }

    const requirements = new Map<string, Module>(
      orderedModules.slice(0, moduleIndex).map((previousModule) => [previousModule.id, previousModule]),
    );
    if (module.prerequisiteModuleId) {
      const prerequisite = orderedModules.find((item) => item.id === module.prerequisiteModuleId)
        ?? await storage.getModule(module.prerequisiteModuleId);
      if (!prerequisite) return false;
      requirements.set(prerequisite.id, prerequisite);
    }

    const passedQuizModuleIds = await storage.getPassedQuizModuleIds(userId, module.courseId);
    for (const requirement of Array.from(requirements.values())) {
      const hasQuiz = !!(await storage.getQuizByModule(requirement.id));
      if (hasQuiz && !passedQuizModuleIds.has(requirement.id)) return false;
    }

    return true;
  };

  const generateTemporaryPassword = () => `Learnpedia-${randomBytes(4).toString("hex")}!`;

  // Course routes
  app.get("/api/courses", async (req, res) => {
    try {
      const courses = await storage.getAllCourses();
      res.json(courses);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch courses" });
    }
  });

  app.get("/api/courses/:id", async (req, res) => {
    try {
      const course = await getCourseForAuthenticatedViewer(req, res, req.params.id);
      if (!course) return;
      res.json(course);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch course" });
    }
  });

  app.post("/api/courses/:courseId/enroll", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const courseId = z.string().uuid().parse(req.params.courseId);
      const course = await storage.getCourse(courseId);
      if (!course || !course.isPublished) return res.status(404).json({ error: "Course not found" });
      if (course.enrollmentMode !== "self") {
        return res.status(403).json({ error: "This course requires enrollment by its instructor." });
      }

      const enrollment = await storage.enrollStudent(student.id, course.id);
      res.status(200).json(enrollment);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to enroll student in course:", error);
      res.status(500).json({ error: "Failed to enroll in course" });
    }
  });

  // User course routes (unlocking)
  app.get("/api/user-courses/:userId", async (req, res) => {
    try {
      const requester = await requireAuthenticatedMessagingUser(req, res);
      if (!requester) return;
      if (requester.id !== req.params.userId) return res.status(403).json({ error: "You can only view your own course access." });
      const userCourses = await storage.getUserCourses(req.params.userId);
      res.json(userCourses);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch user courses" });
    }
  });

  app.post("/api/user-courses/unlock", async (_req, res) => {
    res.status(400).json({
      error: "Access codes are no longer used. Subscribers have full access, and the free tier includes modules 1 and 2 only.",
    });
  });

  app.get("/api/admin/courses", async (req, res) => {
    const requester = await requireAdmin(req.query.userId, res);
    if (!requester) return;
    const allCourses = await storage.getAllCourses();
    if (isSuperAdmin(requester.role)) {
      return res.json(allCourses);
    }
    res.json(allCourses.filter((course) => course.instructorId === requester.id));
  });

  app.post("/api/admin/courses", async (req, res) => {
    const requester = await requireAuthenticatedStaff(req, res);
    if (!requester) return;
    try {
      const data = insertCourseSchema.parse({ ...req.body.course, accessCode: req.body.course?.accessCode || "" });
      const instructorId = isSuperAdmin(requester.role) ? (data.instructorId || requester.id) : requester.id;
      const instructor = await storage.getUser(instructorId);
      if (!instructor || !["admin", "super_admin", "superadmin", "instructor"].includes(instructor.role)) {
        return res.status(400).json({ error: "The assigned account must be an instructor or admin" });
      }
      const course = await storage.createCourse({
        ...data,
        instructorId,
        isPublished: false,
        publishedAt: null,
      });
      res.json(course);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to create course" });
    }
  });

  app.post("/api/admin/courses/bulk-import", async (req, res) => {
    const requester = await requireAuthenticatedStaff(req, res);
    if (!requester) return;
    try {
      const payload = courseImportPayloadSchema.parse(req.body.course);
      const course = await storage.createCourseDraftFromImport(payload, requester.id);
      return res.status(201).json(course);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to import DOCX course draft:", error);
      return res.status(500).json({ error: "Failed to create the course draft. No course content was saved." });
    }
  });

  app.post("/api/admin/courses/:id/bulk-import", async (req, res) => {
    const requester = await requireAuthenticatedStaff(req, res);
    if (!requester) return;
    try {
      const course = await storage.getCourse(req.params.id);
      if (!course) return res.status(404).json({ error: "Course not found" });
      if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
        return res.status(403).json({ error: "You can only append modules to courses assigned to you" });
      }

      const payload = courseImportPayloadSchema.parse(req.body.course);
      const updatedCourse = await storage.appendCourseDraftFromImport(course.id, payload);
      return res.status(200).json(updatedCourse);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to append DOCX modules to course draft:", error);
      return res.status(500).json({ error: "Failed to append modules to the course draft. No module content was saved." });
    }
  });

  app.patch("/api/admin/courses/:id", async (req, res) => {
    const requester = await requireAdmin(req.body.userId, res);
    if (!requester) return;
    const courseBefore = await storage.getCourse(req.params.id);
    if (!courseBefore) return res.status(404).json({ error: "Course not found" });
    if (!isSuperAdmin(requester.role) && courseBefore.instructorId !== requester.id) {
      return res.status(403).json({ error: "You can only edit courses assigned to you" });
    }
    const nextCourseData = req.body.course || {};
    if (!isSuperAdmin(requester.role)) {
      if (nextCourseData.instructorId && nextCourseData.instructorId !== requester.id) {
        return res.status(403).json({ error: "Only an admin can reassign a course" });
      }
      nextCourseData.instructorId = requester.id;
    }
    if (nextCourseData.instructorId) {
      const instructor = await storage.getUser(nextCourseData.instructorId);
      if (!instructor || !["admin", "super_admin", "superadmin", "instructor"].includes(instructor.role)) {
        return res.status(400).json({ error: "The assigned account must be an instructor or admin" });
      }
    }
    const course = await storage.updateCourse(req.params.id, {
      ...nextCourseData,
      accessCode: nextCourseData.accessCode || "",
      publishedAt: nextCourseData.isPublished === true && !courseBefore.isPublished ? new Date() : nextCourseData.isPublished === false ? null : courseBefore.publishedAt,
    });
    if (!course) return res.status(404).json({ error: "Course not found" });
    res.json(course);
  });

  app.patch("/api/admin/users/:id/role", async (req, res) => {
    const requester = await requireAdmin(req.body.adminId, res);
    if (!requester) return;
    if (!isSuperAdmin(requester.role)) {
      return res.status(403).json({ error: "Only an admin can change user roles" });
    }
    const role = z.enum(["student", "instructor", "admin"]).parse(req.body.role);
    const user = await storage.updateUser(req.params.id, { role });
    if (!user) return res.status(404).json({ error: "User not found" });
    const { password, ...safeUser } = user;
    res.json({ user: safeUser });
  });

  app.delete("/api/admin/courses/:id", async (req, res) => {
    const requester = await requireAdmin(req.query.userId, res);
    if (!requester) return;

    const course = await storage.getCourse(req.params.id);
    if (!course) {
      return res.status(404).json({ error: "Course not found" });
    }

    const canDelete = isSuperAdmin(requester.role) || (!course.isPublished && course.instructorId === requester.id);
    if (!canDelete) {
      return res.status(403).json({ error: "Only a super admin can delete a published course. Unpublished courses can be removed by their creator." });
    }

    res.json({ deleted: await storage.deleteCourse(req.params.id) });
  });

  app.get("/api/admin/users", async (req, res) => {
    if (!(await requireAdmin(req.query.userId, res))) return;
    res.json((await storage.getAllUsers()).map(({ password, ...user }) => user));
  });

  app.get("/api/announcements", async (_req, res) => {
    try {
      const { data, error } = await createSupabaseAdminClient()
        .from("announcements")
        .select("id, title, message, created_at, profiles(full_name)")
        .order("created_at", { ascending: false });
      if (error) return res.status(500).json({ error: error.message });
      res.json((data ?? []).map((announcement: any) => ({
        id: announcement.id,
        title: announcement.title,
        message: announcement.message,
        createdAt: announcement.created_at,
        authorName: announcement.profiles?.full_name || "System",
      })));
    } catch {
      res.status(500).json({ error: "Failed to fetch announcements" });
    }
  });

  app.post("/api/announcements", async (req, res) => {
    try {
      const authorization = req.header("Authorization");
      const accessToken = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
      if (!accessToken) return res.status(401).json({ error: "Supabase access token required" });
      const authClient = createSupabaseAuthClient();
      const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
      if (authError || !authData.user) return res.status(401).json({ error: "Invalid Supabase session" });
      const adminClient = createSupabaseAdminClient();
      const { data: profile } = await adminClient.from("profiles").select("id, full_name, role").eq("id", authData.user.id).single();
      if (!profile || !["admin", "super_admin", "instructor"].includes(profile.role)) {
        return res.status(403).json({ error: "Staff access required" });
      }
      const input = z.object({ title: z.string().trim().min(1), message: z.string().trim().min(1) }).parse(req.body);
      const { data, error } = await adminClient.from("announcements").insert({ title: input.title, message: input.message, author_id: profile.id }).select("id, title, message, created_at").single();
      if (error) return res.status(500).json({ error: error.message });
      res.status(201).json({ ...data, createdAt: data.created_at, authorName: profile.full_name });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to create announcement" });
    }
  });

  const eventInputSchema = z.object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(10000),
    startsAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
    endsAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
    timezone: z.string().trim().min(1).max(100),
    location: z.string().trim().max(200).optional().default(""),
    meetingUrl: z.union([z.literal(""), z.string().url().max(500)]).optional().default(""),
  }).superRefine((input, context) => {
    if (input.endsAt <= input.startsAt) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endsAt"],
        message: "Event end time must be after its start time.",
      });
    }
    if (!isValidTimeZone(input.timezone)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["timezone"],
        message: "Choose a valid IANA timezone.",
      });
    }
    if (input.meetingUrl && new URL(input.meetingUrl).protocol !== "https:") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["meetingUrl"],
        message: "Meeting links must use HTTPS.",
      });
    }
  });

  const getEventForStaffOrRespond = async (
    id: string,
    requester: { id: string; role: string },
    res: Response,
  ) => {
    const event = await storage.getEvent(id);
    if (!event) {
      res.status(404).json({ error: "Event not found" });
      return undefined;
    }
    if (!isSuperAdmin(requester.role) && event.authorId !== requester.id) {
      res.status(403).json({ error: "You can only manage events you created." });
      return undefined;
    }
    return event;
  };

  app.get("/api/admin/events", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const events = await storage.getEventsForStaff(
        isSuperAdmin(requester.role) ? {} : { authorId: requester.id },
      );
      res.json(events);
    } catch (error) {
      console.error("Failed to fetch staff events:", error);
      res.status(500).json({ error: "Failed to fetch events" });
    }
  });

  app.post("/api/admin/events", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const input: EventInput = eventInputSchema.parse(req.body);
      res.status(201).json(await storage.createEvent(input, requester.id));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to create event:", error);
      res.status(500).json({ error: "Failed to create event" });
    }
  });

  app.patch("/api/admin/events/:id", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const event = await getEventForStaffOrRespond(id, requester, res);
      if (!event) return;
      if (event.status === "cancelled") return res.status(409).json({ error: "Cancelled events cannot be edited." });
      const input: EventInput = eventInputSchema.parse(req.body);
      const changed = input.title !== event.title
        || input.description !== event.description
        || input.startsAt.getTime() !== event.startsAt.getTime()
        || input.endsAt.getTime() !== event.endsAt.getTime()
        || input.timezone !== event.timezone
        || (input.location || "") !== (event.location || "")
        || (input.meetingUrl || "") !== (event.meetingUrl || "");
      if (!changed) return res.json(event);

      const updated = await storage.updateEvent(id, {
        ...input,
        ...(event.status === "published" ? { revision: event.revision + 1 } : {}),
      });
      if (!updated) return res.status(404).json({ error: "Event not found" });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to update event:", error);
      res.status(500).json({ error: "Failed to update event" });
    }
  });

  app.post("/api/admin/events/:id/publish", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const event = await getEventForStaffOrRespond(id, requester, res);
      if (!event) return;
      if (event.status !== "draft") return res.status(409).json({ error: "Only draft events can be published." });
      const updated = await storage.updateEvent(id, {
        status: "published",
        revision: event.revision + 1,
        publishedAt: new Date(),
      });
      if (!updated) return res.status(404).json({ error: "Event not found" });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to publish event:", error);
      res.status(500).json({ error: "Failed to publish event" });
    }
  });

  app.post("/api/admin/events/:id/cancel", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const event = await getEventForStaffOrRespond(id, requester, res);
      if (!event) return;
      if (event.status !== "published") return res.status(409).json({ error: "Only published events can be cancelled." });
      const updated = await storage.updateEvent(id, {
        status: "cancelled",
        revision: event.revision + 1,
      });
      if (!updated) return res.status(404).json({ error: "Event not found" });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to cancel event:", error);
      res.status(500).json({ error: "Failed to cancel event" });
    }
  });

  app.delete("/api/admin/events/:id", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const event = await getEventForStaffOrRespond(id, requester, res);
      if (!event) return;
      if (event.status !== "draft") return res.status(409).json({ error: "Only draft events can be deleted." });
      res.json({ deleted: await storage.deleteEvent(id) });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to delete event:", error);
      res.status(500).json({ error: "Failed to delete event" });
    }
  });

  app.get("/api/messages", async (req, res) => {
    try {
      const requester = await requireAuthenticatedProfile(req, res);
      if (!requester) return;
      const conversations = await storage.getCourseConversationsForUser(requester.id);
      const accessible = await Promise.all(conversations.map(async (conversation) => {
        const course = await storage.getCourse(conversation.courseId);
        return course && canAccessCourseConversation(requester, conversation, course) ? conversation : null;
      }));
      const client = createSupabaseAdminClient();
      const [studentThreads, instructorThreads] = await Promise.all([
        client.from("school_private_course_conversations")
          .select("id")
          .eq("student_id", requester.id)
          .order("updated_at", { ascending: false })
          .limit(50),
        client.from("school_private_course_conversations")
          .select("id,course:school_private_courses!inner(created_by)")
          .eq("course.created_by", requester.id)
          .order("updated_at", { ascending: false })
          .limit(50),
      ]);
      if (studentThreads.error) throw new Error(studentThreads.error.message);
      if (instructorThreads.error) throw new Error(instructorThreads.error.message);
      const schoolConversationIds = Array.from(new Set([
        ...(studentThreads.data ?? []).map((thread) => thread.id),
        ...(instructorThreads.data ?? []).map((thread) => thread.id),
      ]));
      const schoolConversations = (await Promise.all(
        schoolConversationIds.map((id) => getSchoolPrivateCourseConversation(id, requester.id)),
      )).filter((conversation) => conversation !== undefined);
      let schoolUnreadCounts = new Map<string, number>();
      if (schoolConversationIds.length) {
        const { data: unreadMessages, error: unreadError } = await client
          .from("school_private_course_messages")
          .select("conversation_id")
          .in("conversation_id", schoolConversationIds)
          .neq("sender_id", requester.id)
          .is("read_at", null);
        if (unreadError) throw new Error(unreadError.message);
        schoolUnreadCounts = new Map();
        for (const message of unreadMessages ?? []) {
          schoolUnreadCounts.set(message.conversation_id, (schoolUnreadCounts.get(message.conversation_id) ?? 0) + 1);
        }
      }
      res.json([
        ...accessible.filter((conversation) => conversation !== null),
        ...schoolConversations.map((conversation) => ({
          ...conversation,
          unreadCount: schoolUnreadCounts.get(conversation.id) ?? 0,
        })),
      ].sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()));
    } catch (error) {
      console.error("Failed to fetch course conversations:", error);
      res.status(500).json({ error: "Failed to fetch messages" });
    }
  });

  app.post("/api/messages/school-course/:schoolId/:courseId", async (req, res) => {
    const requester = await requireAuthenticatedProfile(req, res);
    if (!requester) return;
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const courseId = z.string().uuid().safeParse(req.params.courseId);
    if (!schoolId.success || !courseId.success) {
      return res.status(400).json({ error: "Invalid school or course ID" });
    }

    try {
      const client = createSupabaseAdminClient();
      const membership = await storage.getSchoolMembership(schoolId.data, requester.id);
      if (!membership || membership.role !== "student") {
        return res.status(403).json({ error: "Active student school membership required" });
      }
      const { data: course, error } = await client
        .from("school_private_courses")
        .select("id,school_id,created_by")
        .eq("id", courseId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!course || course.created_by === requester.id) {
        return res.status(404).json({ error: "Course messaging is unavailable" });
      }
      if (!(await canStudentReadSchoolCourse(schoolId.data, courseId.data, requester.id))) {
        return res.status(403).json({ error: "You cannot message this course instructor" });
      }
      const instructorMembership = await storage.getSchoolMembership(schoolId.data, course.created_by);
      if (!instructorMembership || !["school_admin", "teacher"].includes(instructorMembership.role)) {
        return res.status(404).json({ error: "Course messaging is unavailable" });
      }
      if (instructorMembership.role === "teacher") {
        const { data: teacherSeat, error: teacherSeatError } = await client
          .from("school_seat_assignments")
          .select("user_id")
          .eq("school_id", schoolId.data)
          .eq("user_id", course.created_by)
          .eq("role", "teacher")
          .eq("status", "active")
          .maybeSingle();
        if (teacherSeatError) throw new Error(teacherSeatError.message);
        if (!teacherSeat) return res.status(404).json({ error: "Course messaging is unavailable" });
      }

      const { data: conversation, error: conversationError } = await client
        .from("school_private_course_conversations")
        .upsert(
          { course_id: courseId.data, student_id: requester.id },
          { onConflict: "course_id,student_id", ignoreDuplicates: true },
        )
        .select("id")
        .maybeSingle();
      if (conversationError) throw new Error(conversationError.message);
      let conversationId = conversation?.id;
      if (!conversationId) {
        const { data: existing, error: existingError } = await client
          .from("school_private_course_conversations")
          .select("id")
          .eq("course_id", courseId.data)
          .eq("student_id", requester.id)
          .single();
        if (existingError) throw new Error(existingError.message);
        conversationId = existing.id;
      }
      const summary = await getSchoolPrivateCourseConversation(conversationId, requester.id);
      if (!summary) return res.status(403).json({ error: "Course messaging is unavailable" });
      return res.json({ ...summary, unreadCount: 0 });
    } catch (error) {
      console.error("Failed to open school course conversation:", error);
      return res.status(500).json({ error: "Could not open instructor conversation" });
    }
  });

  app.get("/api/messages/courses", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;

      const courses = await storage.getAllCourses();
      const directory = await Promise.all(courses
        .filter((course) => canStartCourseConversation(student, course))
        .map(async (course) => {
          const instructor = course.instructorId
            ? await storage.getUser(course.instructorId)
            : undefined;
          if (!instructor || !isMessagingStaffRole(instructor.role)) return null;

          return {
            id: course.id,
            title: course.title,
            instructorName: instructor.fullName,
          };
        }));

      res.json(directory.filter((course) => course !== null));
    } catch (error) {
      console.error("Failed to fetch messageable courses:", error);
      res.status(500).json({ error: "Failed to fetch courses for messaging" });
    }
  });

  app.post("/api/messages/course/:courseId", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const courseId = z.string().uuid().parse(req.params.courseId);
      const course = await storage.getCourse(courseId);
      if (!course || !canStartCourseConversation(student, course)) {
        return res.status(404).json({ error: "Course messaging is unavailable" });
      }
      res.json(await storage.getOrCreateCourseConversation(course, student.id));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to open course conversation:", error);
      res.status(500).json({ error: "Failed to open course conversation" });
    }
  });

  app.get("/api/messages/:id", async (req, res) => {
    try {
      const requester = await requireAuthenticatedProfile(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const conversation = await storage.getCourseConversation(id, requester.id);
      if (!conversation) {
        const schoolConversation = await getSchoolPrivateCourseConversation(id, requester.id);
        if (!schoolConversation) return res.status(404).json({ error: "Conversation not found" });
        const client = createSupabaseAdminClient();
        const now = new Date().toISOString();
        const { error: readError } = await client
          .from("school_private_course_messages")
          .update({ read_at: now })
          .eq("conversation_id", id)
          .neq("sender_id", requester.id)
          .is("read_at", null);
        if (readError) throw new Error(readError.message);
        const { data: rows, error: messagesError } = await client
          .from("school_private_course_messages")
          .select("id,conversation_id,sender_id,body,created_at,read_at,sender:profiles!school_private_course_messages_sender_id_fkey(full_name)")
          .eq("conversation_id", id)
          .order("created_at", { ascending: true })
          .limit(100);
        if (messagesError) throw new Error(messagesError.message);
        return res.json({
          conversation: { ...schoolConversation, unreadCount: 0 },
          messages: (rows ?? []).map((row) => {
            const sender = Array.isArray(row.sender) ? row.sender[0] : row.sender;
            return {
              id: row.id,
              conversationId: row.conversation_id,
              senderId: row.sender_id,
              senderName: sender?.full_name ?? "User",
              body: row.body,
              createdAt: row.created_at,
              readAt: row.read_at,
            };
          }),
        });
      }
      const course = await storage.getCourse(conversation.courseId);
      if (!course || !canAccessCourseConversation(requester, conversation, course)) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      await storage.markCourseMessagesRead(id, requester.id);
      const [updatedConversation, messages] = await Promise.all([
        storage.getCourseConversation(id, requester.id),
        storage.getCourseMessages(id, 100),
      ]);
      res.json({ conversation: updatedConversation, messages });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to fetch course messages:", error);
      res.status(500).json({ error: "Failed to fetch conversation" });
    }
  });

  app.post("/api/messages/:id", async (req, res) => {
    try {
      const requester = await requireAuthenticatedProfile(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const { body } = z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body);
      const conversation = await storage.getCourseConversation(id, requester.id);
      if (!conversation) {
        const schoolConversation = await getSchoolPrivateCourseConversation(id, requester.id);
        if (!schoolConversation) return res.status(404).json({ error: "Conversation not found" });
        const client = createSupabaseAdminClient();
        const { data: inserted, error: insertError } = await client
          .from("school_private_course_messages")
          .insert({ conversation_id: id, sender_id: requester.id, body })
          .select("id,conversation_id,sender_id,body,created_at,read_at")
          .single();
        if (insertError) throw new Error(insertError.message);
        const { error: updateError } = await client
          .from("school_private_course_conversations")
          .update({ updated_at: inserted.created_at })
          .eq("id", id);
        if (updateError) throw new Error(updateError.message);
        return res.status(201).json({
          id: inserted.id,
          conversationId: inserted.conversation_id,
          senderId: inserted.sender_id,
          senderName: requester.fullName,
          body: inserted.body,
          createdAt: inserted.created_at,
          readAt: inserted.read_at,
        });
      }
      const course = await storage.getCourse(conversation.courseId);
      if (!course || !canAccessCourseConversation(requester, conversation, course)) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      res.status(201).json(await storage.createCourseMessage(id, requester.id, body));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to send course message:", error);
      res.status(500).json({ error: "Failed to send message" });
    }
  });

  app.get("/api/events", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      res.json(await storage.getEventsForStudent(student.id));
    } catch (error) {
      console.error("Failed to fetch student events:", error);
      res.status(500).json({ error: "Failed to fetch events" });
    }
  });

  app.post("/api/events/:id/rsvp", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const id = z.string().uuid().parse(req.params.id);
      const { status } = z.object({
        status: z.enum(["attending", "not_attending"]),
      }).parse(req.body);
      const event = await storage.getEvent(id, student.id);
      if (!event || (event.status !== "published" && event.status !== "cancelled")) {
        return res.status(404).json({ error: "Event not found" });
      }
      if (event.status !== "published") return res.status(409).json({ error: "This event has been cancelled." });
      if (event.startsAt.getTime() <= Date.now()) return res.status(409).json({ error: "RSVP is closed after an event starts." });
      res.json(await storage.setEventRsvp(id, student.id, status));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to update event RSVP:", error);
      res.status(500).json({ error: "Failed to update RSVP" });
    }
  });

  app.get("/api/events/notifications", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      res.json(await storage.getEventNotifications(student.id));
    } catch (error) {
      console.error("Failed to fetch event notifications:", error);
      res.status(500).json({ error: "Failed to fetch event notifications" });
    }
  });

  app.post("/api/events/notifications/:id/read", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const id = z.string().uuid().parse(req.params.id);
      const updated = await storage.markEventNotificationRead(id, student.id);
      if (!updated) return res.status(404).json({ error: "Notification not found or already read." });
      res.json({ read: true });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to mark event notification read:", error);
      res.status(500).json({ error: "Failed to update notification" });
    }
  });

  const getPaystackConfig = () => {
    const secretKey = process.env.PAYSTACK_SECRET_KEY;
    const isProduction = process.env.NODE_ENV === "production";
    const vercelHostname = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
    const callbackUrl = process.env.PAYSTACK_CALLBACK_URL
      || (isProduction && vercelHostname ? `https://${vercelHostname}/profile` : undefined)
      || (isProduction ? "" : "http://localhost:5000/profile");
    if (!secretKey || secretKey.includes("replace_with")) {
      throw new Error("Paystack server configuration is missing");
    }
    let parsedCallbackUrl: URL;
    try {
      parsedCallbackUrl = new URL(callbackUrl);
    } catch {
      throw new Error("PAYSTACK_CALLBACK_URL must be a valid URL");
    }
    if (isProduction && parsedCallbackUrl.protocol !== "https:") {
      throw new Error("PAYSTACK_CALLBACK_URL must be an HTTPS URL in production; configure it or deploy with a Vercel hostname");
    }
    return { secretKey, callbackUrl };
  };

  const verifyAccessToken = async (req: any) => {
    const authorization = req.header("Authorization");
    const accessToken = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
    if (!accessToken) return undefined;
    const { data, error } = await createSupabaseAuthClient().auth.getUser(accessToken);
    if (error || !data.user) return undefined;
    return data.user;
  };

  const updateSubscriptionAccess = async (
    userId: string,
    active: boolean,
    reference: string,
    plan: PaymentPlanId | "one-time" = "one-time",
    completedAt?: Date,
  ) => {
    const client = createSupabaseAdminClient();
    const paidAt = active ? completedAt ?? new Date() : null;
    const { error: profileError } = await client.from("profiles").update({
      has_active_subscription: active,
      subscription_tier: active ? plan : "none",
      subscription_paid_at: paidAt?.toISOString() ?? null,
      subscription_expires_at: active && paidAt && plan !== "one-time"
        ? getSubscriptionExpiryDate(plan, paidAt).toISOString()
        : null,
    }).eq("id", userId);
    if (profileError) throw new Error(profileError.message);

    if (active) {
      const [{ data: courses, error: coursesError }, { data: currentAccess, error: accessError }] = await Promise.all([
        client.from("courses").select("id").eq("is_published", true),
        client.from("user_courses").select("course_id, access_source").eq("user_id", userId),
      ]);
      if (coursesError || accessError) throw new Error(coursesError?.message || accessError?.message);
      const existing = new Set((currentAccess ?? []).map((item) => item.course_id));
      const missing = (courses ?? []).filter((course) => !existing.has(course.id));
      if (missing.length) {
        const { error } = await client.from("user_courses").upsert(missing.map((course) => ({
          user_id: userId,
          course_id: course.id,
          access_source: "subscription",
        })), { onConflict: "user_id,course_id", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
      }
    } else {
      const { error } = await client.from("user_courses").delete().eq("user_id", userId).eq("access_source", "subscription");
      if (error) throw new Error(error.message);
    }

    console.log(`Paystack subscription ${active ? "activated" : "revoked"} for ${userId} (${reference})`);
  };

  const requireSchoolBillingAdmin = async (req: Request, res: Response, schoolId: string) => {
    try {
      const user = await verifyAccessToken(req);
      if (!user) {
        res.status(401).json({ error: "Valid Supabase session required" });
        return undefined;
      }
      const { data: membership, error } = await createSupabaseAdminClient()
        .from("school_memberships")
        .select("id")
        .eq("school_id", schoolId)
        .eq("user_id", user.id)
        .eq("role", "school_admin")
        .eq("status", "active")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!membership) {
        res.status(403).json({ error: "School administrator access required" });
        return undefined;
      }
      return user;
    } catch (error) {
      console.error("Could not verify school billing administrator:", error);
      res.status(500).json({ error: "Could not verify school administrator access" });
      return undefined;
    }
  };

  const recordSchoolInvoicePayment = async (
    client: ReturnType<typeof createSupabaseAdminClient>,
    providerRef: string,
    status: "success" | "failed" | "refunded",
    eventName: string,
  ) => {
    const { data: payment, error: paymentError } = await client
      .from("payments")
      .select("id, metadata")
      .eq("provider", "paystack")
      .eq("provider_ref", providerRef)
      .maybeSingle();
    if (paymentError) throw new Error(paymentError.message);
    if (!payment) throw new Error("School invoice payment record was not found");
    const { error } = await client
      .from("payments")
      .update({
        status,
        metadata: { ...(payment.metadata || {}), webhook_event: eventName },
      })
      .eq("id", payment.id);
    if (error) throw new Error(error.message);
  };

  const refreshStaleSchoolInvoice = async (
    client: ReturnType<typeof createSupabaseAdminClient>,
    invoice: Record<string, any>,
  ) => {
    if (invoice.status !== "pending") return invoice;
    if (new Date(invoice.expires_at).getTime() > Date.now()) {
      throw new Error("School checkout is still active; try again after it expires");
    }
    let providerRef = invoice.provider_ref as string | null;
    if (!providerRef) {
      const { data: payment, error } = await client.from("payments")
        .select("provider_ref")
        .eq("provider", "paystack")
        .contains("metadata", { school_invoice_id: invoice.id })
        .maybeSingle();
      if (error) throw new Error(error.message);
      providerRef = payment?.provider_ref ?? null;
    }
    if (!providerRef) {
      const { error } = await client.rpc("fail_school_billing_invoice", { p_invoice_id: invoice.id });
      if (error) throw new Error(error.message);
      return { ...invoice, status: "failed" };
    }

    const { secretKey } = getPaystackConfig();
    const verification = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(providerRef)}`,
      { headers: { Authorization: `Bearer ${secretKey}` } },
    );
    const result = await verification.json() as {
      status?: boolean;
      message?: string;
      data?: { status?: string; amount?: number; currency?: string; paid_at?: string };
    };
    if (!verification.ok || !result.status || !result.data) {
      throw new Error(result.message || "Could not verify the expired school checkout");
    }
    if (result.data.status === "success") {
      if (
        result.data.amount !== Number(invoice.total_amount) * 100
        || result.data.currency !== invoice.currency
      ) {
        throw new Error("Verified school payment does not match the invoice amount or currency");
      }
      const paidAt = result.data.paid_at ? new Date(result.data.paid_at) : new Date();
      const { data, error } = await client.rpc("complete_school_billing_invoice", {
        p_invoice_id: invoice.id,
        p_paid_at: Number.isFinite(paidAt.getTime()) ? paidAt.toISOString() : new Date().toISOString(),
        p_provider_ref: providerRef,
      });
      if (error) throw new Error(error.message);
      await recordSchoolInvoicePayment(client, providerRef, "success", "transaction.verify");
      return data;
    }
    if (["failed", "abandoned", "reversed", "cancelled"].includes(result.data.status || "")) {
      const { error } = await client.rpc("fail_school_billing_invoice", { p_invoice_id: invoice.id });
      if (error) throw new Error(error.message);
      await recordSchoolInvoicePayment(client, providerRef, "failed", "transaction.verify");
      return { ...invoice, status: "failed" };
    }
    throw new Error("Paystack still reports this checkout as pending");
  };

  app.post("/api/schools/:schoolId/billing/quote", async (req, res) => {
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    const user = await requireSchoolBillingAdmin(req, res, schoolId.data);
    if (!user) return;
    const input = schoolBillingCheckoutSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    try {
      const { data, error } = await createSupabaseAdminClient().rpc("quote_school_billing", {
        p_school_id: schoolId.data,
        p_actor_id: user.id,
        p_plan: input.data.plan,
        p_student_addon_blocks: input.data.studentAddonBlocks,
        p_coupon_code: input.data.couponCode ?? null,
      });
      if (error) {
        if (error.code === "42501") return res.status(403).json({ error: error.message });
        if (error.code === "P0002") return res.status(404).json({ error: error.message });
        if (error.code === "P0001" || error.code === "22023") return res.status(400).json({ error: error.message });
        console.error("Could not calculate school billing quote:", error);
        return res.status(500).json({ error: "Could not calculate school invoice" });
      }
      return res.json(data);
    } catch (error) {
      console.error("Could not calculate school billing quote:", error);
      return res.status(500).json({ error: "Could not calculate school invoice" });
    }
  });

  app.get("/api/schools/:schoolId/billing", async (req, res) => {
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    const user = await requireSchoolBillingAdmin(req, res, schoolId.data);
    if (!user) return;

    try {
      const client = createSupabaseAdminClient();
      const [invoiceResult, entitlement, seats] = await Promise.all([
        client.from("school_billing_invoices")
          .select("id,school_id,payer_id,plan,student_addon_blocks,base_amount,addon_amount,discount_percent,discount_amount,total_amount,currency,coupon_id,status,provider_ref,authorization_url,created_at,expires_at,paid_at,term_starts_at,term_ends_at,refunded_at")
          .eq("school_id", schoolId.data)
          .order("created_at", { ascending: false })
          .limit(10),
        storage.getActiveSchoolEntitlement(schoolId.data),
        storage.getSchoolSeatAssignments(schoolId.data),
      ]);
      if (invoiceResult.error) throw new Error(invoiceResult.error.message);
      return res.json({
        entitlement: entitlement ?? null,
        usage: {
          studentSeatsAssigned: seats.filter((seat) => seat.role === "student").length,
          teacherSeatsAssigned: seats.filter((seat) => seat.role === "teacher").length,
        },
        invoices: invoiceResult.data ?? [],
      });
    } catch (error) {
      console.error("Could not load school billing:", error);
      return res.status(500).json({ error: "Could not load school billing" });
    }
  });

  app.post("/api/schools/:schoolId/billing/checkout", async (req, res) => {
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    if (!schoolId.success) return res.status(400).json({ error: "Invalid school ID" });
    const user = await requireSchoolBillingAdmin(req, res, schoolId.data);
    if (!user) return;
    const input = schoolBillingCheckoutSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.errors });

    const client = createSupabaseAdminClient();
    try {
      const { data: existingInvoice, error: existingInvoiceError } = await client
        .from("school_billing_invoices")
        .select("id,status,expires_at")
        .eq("school_id", schoolId.data)
        .eq("status", "pending")
        .maybeSingle();
      if (existingInvoiceError) throw new Error(existingInvoiceError.message);
      if (existingInvoice) {
        return res.status(409).json({
          error: "This school already has an outstanding invoice. Refresh its payment status before starting another checkout.",
          invoiceId: existingInvoice.id,
        });
      }

      const { data: invoice, error: invoiceError } = await client.rpc("create_school_billing_invoice", {
        p_school_id: schoolId.data,
        p_actor_id: user.id,
        p_plan: input.data.plan,
        p_student_addon_blocks: input.data.studentAddonBlocks,
        p_coupon_code: input.data.couponCode ?? null,
      });
      if (invoiceError) {
        if (invoiceError.code === "42501") return res.status(403).json({ error: invoiceError.message });
        if (invoiceError.code === "P0002") return res.status(404).json({ error: invoiceError.message });
        if (invoiceError.code === "P0001" || invoiceError.code === "22023") return res.status(409).json({ error: invoiceError.message });
        throw new Error(invoiceError.message);
      }
      if (!invoice) throw new Error("School invoice could not be created");

      if (Number(invoice.total_amount) === 0) {
        const { data: completedInvoice, error } = await client.rpc("complete_school_billing_invoice", {
          p_invoice_id: invoice.id,
          p_paid_at: new Date().toISOString(),
          p_provider_ref: null,
        });
        if (error) {
          const { error: failError } = await client.rpc("fail_school_billing_invoice", { p_invoice_id: invoice.id });
          if (failError) console.error("Could not release failed coupon invoice:", failError);
          throw new Error(error.message);
        }
        return res.status(201).json({ invoice: completedInvoice, authorizationUrl: null, paidByCoupon: true });
      }

      const { secretKey, callbackUrl } = getPaystackConfig();
      const callback = new URL(callbackUrl);
      callback.pathname = "/schools";
      callback.searchParams.set("billingInvoice", invoice.id);
      const reference = `learnpedia_school_${randomBytes(12).toString("hex")}`;
      const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          amount: Number(invoice.total_amount) * 100,
          currency: "NGN",
          reference,
          callback_url: callback.toString(),
          metadata: { school_invoice_id: invoice.id, school_id: schoolId.data },
        }),
      });
      const result = await paystackResponse.json() as {
        status?: boolean;
        message?: string;
        data?: { authorization_url?: string; access_code?: string; reference?: string };
      };
      if (!paystackResponse.ok || !result.status || !result.data?.authorization_url || !result.data.reference) {
        const { error } = await client.rpc("fail_school_billing_invoice", { p_invoice_id: invoice.id });
        if (error) console.error("Could not release invoice after Paystack initialization failure:", error);
        return res.status(502).json({ error: result.message || "Paystack initialization failed" });
      }
      const { error: paymentError } = await client.from("payments").insert({
        user_id: user.id,
        provider: "paystack",
        provider_ref: result.data.reference,
        amount: Number(invoice.total_amount),
        currency: "NGN",
        status: "pending",
        metadata: {
          access_code: result.data.access_code,
          school_invoice_id: invoice.id,
          school_id: schoolId.data,
          plan: input.data.plan,
        },
      });
      if (paymentError) {
        const { error } = await client.rpc("fail_school_billing_invoice", { p_invoice_id: invoice.id });
        if (error) console.error("Could not release invoice after payment record failure:", error);
        console.error("Could not record school Paystack payment:", paymentError);
        return res.status(500).json({ error: "Could not record school payment" });
      }
      const { error: updateInvoiceError } = await client.from("school_billing_invoices")
        .update({
          provider_ref: result.data.reference,
          authorization_url: result.data.authorization_url,
        })
        .eq("id", invoice.id)
        .eq("status", "pending");
      if (updateInvoiceError) console.error("Could not attach Paystack checkout to school invoice:", updateInvoiceError);
      return res.status(201).json({
        invoice: { ...invoice, provider_ref: result.data.reference },
        authorizationUrl: result.data.authorization_url,
        paidByCoupon: false,
      });
    } catch (error) {
      console.error("Could not initialize school checkout:", error);
      return res.status(500).json({ error: "Could not initialize school checkout" });
    }
  });

  app.post("/api/schools/:schoolId/billing/invoices/:invoiceId/refresh", async (req, res) => {
    const schoolId = schoolIdSchema.safeParse(req.params.schoolId);
    const invoiceId = z.string().uuid().safeParse(req.params.invoiceId);
    if (!schoolId.success || !invoiceId.success) return res.status(400).json({ error: "Invalid school or invoice ID" });
    if (!(await requireSchoolBillingAdmin(req, res, schoolId.data))) return;
    const client = createSupabaseAdminClient();
    try {
      const { data: invoice, error } = await client.from("school_billing_invoices")
        .select("*")
        .eq("id", invoiceId.data)
        .eq("school_id", schoolId.data)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!invoice) return res.status(404).json({ error: "School invoice not found" });
      const refreshed = await refreshStaleSchoolInvoice(client, invoice);
      return res.json({ invoice: refreshed });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not refresh school invoice";
      if (message.includes("still active") || message.includes("still reports")) return res.status(409).json({ error: message });
      if (message.includes("Paystack") || message.includes("checkout")) return res.status(502).json({ error: message });
      console.error("Could not refresh school invoice:", error);
      return res.status(500).json({ error: "Could not refresh school invoice" });
    }
  });

  app.get("/api/admin/school-coupons", async (req, res) => {
    const reviewer = await requireAuthenticatedPartnerAdmin(req, res);
    if (!reviewer) return;
    if (!canReviewManualPayments(reviewer.role)) return res.status(403).json({ error: "Super administrator access required" });
    try {
      const client = createSupabaseAdminClient();
      const [{ data: coupons, error }, { data: redemptions, error: redemptionError }] = await Promise.all([
        client.from("school_coupons").select("*").order("created_at", { ascending: false }),
        client.from("school_coupon_redemptions").select("coupon_id,status"),
      ]);
      if (error || redemptionError) throw new Error(error?.message || redemptionError?.message);
      const counts = new Map<string, { reserved: number; redeemed: number }>();
      for (const redemption of redemptions ?? []) {
        const current = counts.get(redemption.coupon_id) ?? { reserved: 0, redeemed: 0 };
        if (redemption.status === "reserved") current.reserved += 1;
        if (redemption.status === "redeemed") current.redeemed += 1;
        counts.set(redemption.coupon_id, current);
      }
      return res.json((coupons ?? []).map((coupon) => ({
        ...coupon,
        usage: counts.get(coupon.id) ?? { reserved: 0, redeemed: 0 },
      })));
    } catch (error) {
      console.error("Could not load school coupons:", error);
      return res.status(500).json({ error: "Could not load school coupons" });
    }
  });

  app.post("/api/admin/school-coupons", async (req, res) => {
    const reviewer = await requireAuthenticatedPartnerAdmin(req, res);
    if (!reviewer) return;
    if (!canReviewManualPayments(reviewer.role)) return res.status(403).json({ error: "Super administrator access required" });
    const input = schoolCouponCreateSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.errors });
    try {
      const { data, error } = await createSupabaseAdminClient().from("school_coupons").insert({
        code: input.data.code,
        discount_percent: input.data.discountPercent,
        max_uses: input.data.maxUses ?? null,
        expires_at: input.data.expiresAt ?? null,
        created_by: reviewer.id,
      }).select("*").single();
      if (error?.code === "23505") return res.status(409).json({ error: "A school coupon with this code already exists" });
      if (error || !data) throw new Error(error?.message || "Coupon was not returned after creation");
      return res.status(201).json(data);
    } catch (error) {
      console.error("Could not create school coupon:", error);
      return res.status(500).json({ error: "Could not create school coupon" });
    }
  });

  app.patch("/api/admin/school-coupons/:couponId", async (req, res) => {
    const reviewer = await requireAuthenticatedPartnerAdmin(req, res);
    if (!reviewer) return;
    if (!canReviewManualPayments(reviewer.role)) return res.status(403).json({ error: "Super administrator access required" });
    const couponId = z.string().uuid().safeParse(req.params.couponId);
    const input = z.object({ isActive: z.boolean() }).safeParse(req.body);
    if (!couponId.success || !input.success) return res.status(400).json({ error: "Invalid coupon update" });
    try {
      const { data, error } = await createSupabaseAdminClient().from("school_coupons")
        .update({ is_active: input.data.isActive })
        .eq("id", couponId.data)
        .select("*")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return res.status(404).json({ error: "School coupon not found" });
      return res.json(data);
    } catch (error) {
      console.error("Could not update school coupon:", error);
      return res.status(500).json({ error: "Could not update school coupon" });
    }
  });

  app.post("/api/payments/paystack/initialize", async (req, res) => {
    try {
      const user = await verifyAccessToken(req);
      if (!user) return res.status(401).json({ error: "Valid Supabase session required" });
      const { plan } = z.object({ plan: z.enum(["monthly", "yearly"]) }).parse({
        plan: req.body?.plan ?? req.query.plan,
      });
      const { secretKey, callbackUrl } = getPaystackConfig();
      const amount = PAYMENT_PLANS[plan].amount * 100;
      const adminClient = createSupabaseAdminClient();
      const { data: profile, error: profileError } = await adminClient.from("profiles").select("has_active_subscription, subscription_expires_at").eq("id", user.id).single();
      if (profileError || !profile) return res.status(500).json({ error: "Unable to verify subscription status" });
      if (isSubscriptionActive(profile.has_active_subscription, profile.subscription_expires_at)) {
        return res.status(409).json({ error: "Your subscription is already active" });
      }
      const { data: pendingTransfer, error: pendingTransferError } = await adminClient
        .from("manual_payment_submissions")
        .select("id")
        .eq("user_id", user.id)
        .eq("status", "pending")
        .maybeSingle();
      if (pendingTransferError) return res.status(500).json({ error: "Unable to check pending bank transfers" });
      if (pendingTransfer) return res.status(409).json({ error: "A bank transfer is awaiting administrator review" });
      const reference = `learnpedia_${randomBytes(12).toString("hex")}`;
      const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount, currency: "NGN", reference, callback_url: callbackUrl }),
      });
      const result = await paystackResponse.json() as { status?: boolean; message?: string; data?: { authorization_url: string; access_code: string; reference: string } };
      if (!paystackResponse.ok || !result.status || !result.data) return res.status(502).json({ error: result.message || "Paystack initialization failed" });

      const { error } = await adminClient.from("payments").insert({
        user_id: user.id,
        provider: "paystack",
        provider_ref: result.data.reference,
        amount: amount / 100,
        currency: "NGN",
        status: "pending",
        metadata: { access_code: result.data.access_code, plan },
      });
      if (error) return res.status(500).json({ error: error.message });
      res.json({ authorizationUrl: result.data.authorization_url, reference: result.data.reference });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      if (error instanceof Error && (error.message.includes("Paystack") || error.message.includes("PAYSTACK"))) return res.status(503).json({ error: error.message });
      res.status(500).json({ error: "Unable to initialize payment" });
    }
  });

  app.get("/api/payments/manual-transfer", async (req, res) => {
    try {
      const user = await verifyAccessToken(req);
      if (!user) return res.status(401).json({ error: "Valid Supabase session required" });
      const client = createSupabaseAdminClient();
      const { data, error } = await client
        .from("manual_payment_submissions")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if (error) return res.status(500).json({ error: "Unable to fetch transfer submissions" });
      res.json(data ?? []);
    } catch {
      res.status(500).json({ error: "Unable to fetch transfer submissions" });
    }
  });

  app.post("/api/payments/manual-transfer", async (req, res) => {
    try {
      const user = await verifyAccessToken(req);
      if (!user) return res.status(401).json({ error: "Valid Supabase session required" });
      const { plan, bankName, bankReference } = z.object({
        plan: z.enum(["monthly", "yearly"]),
        bankName: z.enum(["Sterling Bank", "OPay"]),
        bankReference: z.string().trim().min(4).max(120),
      }).parse(req.body);

      const client = createSupabaseAdminClient();
      const { data: profile, error: profileError } = await client
        .from("profiles")
        .select("has_active_subscription, subscription_expires_at")
        .eq("id", user.id)
        .single();
      if (profileError || !profile) return res.status(500).json({ error: "Unable to verify subscription status" });
      if (isSubscriptionActive(profile.has_active_subscription, profile.subscription_expires_at)) {
        return res.status(409).json({ error: "Your subscription is already active" });
      }

      const { data: pendingSubmission, error: pendingError } = await client
        .from("manual_payment_submissions")
        .select("id")
        .eq("user_id", user.id)
        .eq("status", "pending")
        .maybeSingle();
      if (pendingError) return res.status(500).json({ error: "Unable to check pending transfers" });
      if (pendingSubmission) return res.status(409).json({ error: "You already have a transfer awaiting review" });

      const { data, error } = await client
        .from("manual_payment_submissions")
        .insert({
          user_id: user.id,
          plan,
          amount: PAYMENT_PLANS[plan].amount,
          currency: "NGN",
          bank_name: bankName,
          bank_reference: bankReference,
        })
        .select("*")
        .single();
      if (error) {
        if (error.code === "23505") return res.status(409).json({ error: "This transaction reference has already been submitted, or a transfer is already awaiting review" });
        return res.status(500).json({ error: "Unable to submit transfer for review" });
      }
      res.status(201).json(data);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Unable to submit transfer for review" });
    }
  });

  app.get("/api/admin/manual-payments", async (req, res) => {
    try {
      const reviewer = await requireAuthenticatedStaff(req, res);
      if (!reviewer) return;
      if (!canReviewManualPayments(reviewer.role)) return res.status(403).json({ error: "Super administrator access required" });

      const client = createSupabaseAdminClient();
      const { data: submissions, error } = await client
        .from("manual_payment_submissions")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) return res.status(500).json({ error: "Unable to fetch manual payment submissions" });

      const userIds = Array.from(new Set((submissions ?? []).map((submission) => submission.user_id)));
      const { data: profiles, error: profilesError } = userIds.length
        ? await client.from("profiles").select("id, full_name, email").in("id", userIds)
        : { data: [], error: null };
      if (profilesError) return res.status(500).json({ error: "Unable to fetch payment account details" });
      const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      res.json((submissions ?? []).map((submission) => ({
        ...submission,
        user: profilesById.get(submission.user_id) ?? null,
      })));
    } catch {
      res.status(500).json({ error: "Unable to fetch manual payment submissions" });
    }
  });

  app.post("/api/admin/manual-payments/:id/review", async (req, res) => {
    try {
      const reviewer = await requireAuthenticatedStaff(req, res);
      if (!reviewer) return;
      if (!canReviewManualPayments(reviewer.role)) return res.status(403).json({ error: "Super administrator access required" });

      const { decision, reviewNote } = z.object({
        decision: z.enum(["approved", "rejected"]),
        reviewNote: z.string().trim().max(500).optional(),
      }).parse(req.body);
      const submissionId = z.string().uuid().parse(req.params.id);
      const { data, error } = await createSupabaseAdminClient().rpc("review_manual_payment", {
        p_submission_id: submissionId,
        p_reviewer_id: reviewer.id,
        p_decision: decision,
        p_review_note: reviewNote || null,
      });
      if (error) {
        if (error.code === "P0002") return res.status(404).json({ error: error.message });
        if (error.code === "P0001") return res.status(409).json({ error: error.message });
        if (error.code === "42501") return res.status(403).json({ error: error.message });
        if (error.code === "22023") return res.status(400).json({ error: error.message });
        return res.status(500).json({ error: "Unable to review manual payment" });
      }
      res.json(data);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Unable to review manual payment" });
    }
  });

  app.post("/api/payments/coupons/redeem", async (req, res) => {
    try {
      const user = await verifyAccessToken(req);
      if (!user) return res.status(401).json({ error: "Valid Supabase session required" });
      const { code } = z.object({ code: z.string().trim().min(1).max(80) }).parse(req.body);
      const client = createSupabaseAdminClient();
      const { error: redemptionError } = await client.rpc("redeem_free_subscription_coupon", {
        p_user_id: user.id,
        p_code: code.toUpperCase(),
      });
      if (redemptionError) {
        const status = redemptionError.code === "P0001" ? 400 : 500;
        return res.status(status).json({ error: status === 400 ? redemptionError.message : "Coupon redemption failed" });
      }

      const { data: profile, error: profileError } = await client.from("profiles").select("*").eq("id", user.id).single();
      if (profileError || !profile) return res.status(500).json({ error: "Coupon redeemed, but profile refresh failed" });
      res.json({ profile });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Coupon redemption failed" });
    }
  });

  app.post("/api/payments/paystack/webhook", async (req, res) => {
    try {
      const { secretKey } = getPaystackConfig();
      const signature = req.header("x-paystack-signature");
      const rawBody = Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(JSON.stringify(req.body));
      const expected = createHmac("sha512", secretKey).update(rawBody).digest("hex");
      if (!signature || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
        return res.status(401).json({ error: "Invalid Paystack signature" });
      }

      const event = req.body as { event?: string; data?: { reference?: string; amount?: number; currency?: string; status?: string; paid_at?: string } };
      const reference = event.data?.reference;
      if (!reference) return res.status(400).json({ error: "Payment reference missing" });
      const client = createSupabaseAdminClient();
      const { data: payment, error: paymentError } = await client.from("payments").select("*").eq("provider", "paystack").eq("provider_ref", reference).maybeSingle();
      if (paymentError) return res.status(500).json({ error: paymentError.message });
      if (!payment) return res.status(404).json({ error: "Payment record not found" });

      let nextStatus: "success" | "failed" | "refunded" | undefined;
      if (event.event === "charge.success") nextStatus = "success";
      if (event.event === "charge.failed") nextStatus = "failed";
      if (event.event === "refund.processed") nextStatus = "refunded";
      if (!nextStatus) return res.json({ received: true });
      if (payment.status === nextStatus || (payment.status === "success" && nextStatus === "failed") || (payment.status === "refunded" && nextStatus !== "refunded")) {
        return res.json({ received: true });
      }
      const schoolInvoiceId = payment.metadata?.school_invoice_id;
      if (typeof schoolInvoiceId === "string") {
        const { data: invoice, error: invoiceError } = await client
          .from("school_billing_invoices")
          .select("id,status,total_amount,currency")
          .eq("id", schoolInvoiceId)
          .maybeSingle();
        if (invoiceError) return res.status(500).json({ error: "Could not load school invoice" });
        if (!invoice) return res.status(404).json({ error: "School invoice not found" });

        if (nextStatus === "success") {
          if (event.data?.status !== "success") return res.status(400).json({ error: "Paystack transaction is not successful" });
          if (event.data.amount !== Number(invoice.total_amount) * 100) return res.status(400).json({ error: "Payment amount mismatch" });
          if (event.data.currency !== invoice.currency) return res.status(400).json({ error: "Payment currency mismatch" });
          const paidAt = event.data.paid_at ? new Date(event.data.paid_at) : new Date();
          const { error } = await client.rpc("complete_school_billing_invoice", {
            p_invoice_id: invoice.id,
            p_paid_at: Number.isFinite(paidAt.getTime()) ? paidAt.toISOString() : new Date().toISOString(),
            p_provider_ref: reference,
          });
          if (error) throw new Error(error.message);
        } else if (nextStatus === "failed") {
          if (invoice.status === "paid") {
            await recordSchoolInvoicePayment(client, reference, "success", event.event || "charge.success");
            return res.json({ received: true });
          }
          if (invoice.status === "refunded") return res.json({ received: true });
          const { error } = await client.rpc("fail_school_billing_invoice", { p_invoice_id: invoice.id });
          if (error) throw new Error(error.message);
        } else {
          if (event.data?.amount !== Number(invoice.total_amount) * 100) {
            console.warn(`Ignoring partial Paystack refund for school invoice ${invoice.id}`);
            return res.json({ received: true });
          }
          const { error } = await client.rpc("refund_school_billing_invoice", { p_invoice_id: invoice.id });
          if (error) throw new Error(error.message);
        }
        await recordSchoolInvoicePayment(client, reference, nextStatus, event.event || "unknown");
        return res.json({ received: true });
      }
      if (nextStatus === "success") {
        if (event.data?.status !== "success") return res.status(400).json({ error: "Paystack transaction is not successful" });
        if (event.data.amount !== Number(payment.amount) * 100) return res.status(400).json({ error: "Payment amount mismatch" });
        if (event.data.currency !== payment.currency) return res.status(400).json({ error: "Payment currency mismatch" });
      }

      const { error: updateError } = await client.from("payments").update({ status: nextStatus, metadata: { ...(payment.metadata || {}), webhook_event: event.event } }).eq("id", payment.id);
      if (updateError) return res.status(500).json({ error: updateError.message });
      if (nextStatus === "success") {
        const plan = isPaymentPlanId(payment.metadata?.plan) ? payment.metadata.plan : "one-time";
        const paidAt = event.data?.paid_at ? new Date(event.data.paid_at) : undefined;
        await updateSubscriptionAccess(
          payment.user_id,
          true,
          reference,
          plan,
          paidAt && Number.isFinite(paidAt.getTime()) ? paidAt : undefined,
        );
      }
      if (nextStatus === "failed" || nextStatus === "refunded") await updateSubscriptionAccess(payment.user_id, false, reference);
      res.json({ received: true });
    } catch (error) {
      if (error instanceof Error && error.message.includes("Paystack")) return res.status(503).json({ error: error.message });
      res.status(500).json({ error: "Webhook processing failed" });
    }
  });

  app.post("/api/admin/instructors", async (req, res) => {
    try {
      const data = z.object({
        fullName: z.string().min(2),
        email: z.string().email(),
        password: z.string().min(8).optional(),
      }).parse(req.body);

      const authorization = req.header("Authorization");
      const accessToken = authorization?.startsWith("Bearer ")
        ? authorization.slice("Bearer ".length)
        : undefined;
      if (!accessToken) {
        return res.status(401).json({ error: "Supabase access token required" });
      }

      const authClient = createSupabaseAuthClient();
      const { data: authUser, error: authUserError } = await authClient.auth.getUser(accessToken);
      if (authUserError || !authUser.user) {
        return res.status(401).json({ error: "Invalid Supabase session" });
      }

      const adminClient = createSupabaseAdminClient();
      const { data: requesterProfile, error: requesterError } = await adminClient
        .from("profiles")
        .select("role")
        .eq("id", authUser.user.id)
        .single();
      if (requesterError || !requesterProfile || !isSuperAdmin(requesterProfile.role)) {
        return res.status(403).json({ error: "Only an admin can create instructor accounts" });
      }

      const temporaryPassword = data.password || generateTemporaryPassword();
      const { data: createdAuthUser, error: createError } = await adminClient.auth.admin.createUser({
        email: data.email,
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: { full_name: data.fullName },
      });
      if (createError || !createdAuthUser.user) {
        return res.status(400).json({ error: createError?.message || "Failed to create instructor account" });
      }

      const { data: profile, error: profileError } = await adminClient
        .from("profiles")
        .upsert({
          id: createdAuthUser.user.id,
          email: data.email,
          full_name: data.fullName,
          role: "instructor",
        }, { onConflict: "id" })
        .select("*")
        .single();
      if (profileError || !profile) {
        await adminClient.auth.admin.deleteUser(createdAuthUser.user.id);
        return res.status(500).json({ error: profileError?.message || "Failed to create instructor profile" });
      }

      res.status(201).json({
        user: {
          id: profile.id,
          email: profile.email,
          fullName: profile.full_name,
          role: profile.role,
          hasActiveSubscription: profile.has_active_subscription,
          subscriptionTier: profile.subscription_tier,
          subscriptionPaidAt: profile.subscription_paid_at,
          subscriptionExpiresAt: profile.subscription_expires_at,
          state: profile.state ?? null,
          localGovernmentArea: profile.local_government_area ?? null,
          phoneNumber: profile.phone_number ?? null,
          whatsappNumber: profile.whatsapp_number ?? null,
          referralCode: profile.referral_code ?? null,
        },
        temporaryPassword,
        delivery: "manual",
      });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      if (error instanceof Error && error.message.startsWith("Missing VITE_SUPABASE")) {
        return res.status(503).json({ error: "Supabase server configuration is missing" });
      }
      res.status(500).json({ error: "Failed to create instructor account" });
    }
  });

  app.post("/api/admin/modules", async (req, res) => {
    const requester = await requireAdmin(req.body.userId, res);
    if (!requester) return;
    try {
      const data = insertModuleSchema.parse(req.body.module);
      const course = await storage.getCourse(data.courseId);
      if (!course) return res.status(404).json({ error: "Course not found" });
      if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
        return res.status(403).json({ error: "You can only add modules to your assigned courses" });
      }
      const referencedModuleIds = [data.parentModuleId, data.prerequisiteModuleId].filter(Boolean) as string[];
      for (const referencedModuleId of referencedModuleIds) {
        const referencedModule = await storage.getModule(referencedModuleId);
        if (!referencedModule || referencedModule.courseId !== data.courseId) {
          return res.status(400).json({ error: "Parent and prerequisite modules must belong to this course" });
        }
      }
      res.json(await storage.createModule(data));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to create module" });
    }
  });

  app.delete("/api/admin/modules/:id", async (req, res) => {
    const requester = await requireAdmin(req.query.userId, res);
    if (!requester) return;
    try {
      const module = await storage.getModule(req.params.id);
      if (!module) return res.status(404).json({ error: "Module not found" });
      const course = await storage.getCourse(module.courseId);
      if (!course) return res.status(404).json({ error: "Course not found" });
      if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
        return res.status(403).json({ error: "You can only delete modules in your assigned courses" });
      }
      return res.json({ deleted: await storage.deleteModule(module.id) });
    } catch (error) {
      console.error("Could not delete course module:", error);
      return res.status(500).json({ error: "Could not delete module" });
    }
  });

  const canManageCbtQuestion = (requester: { id: string; role: string }, createdBy: string) =>
    isSuperAdmin(requester.role) || requester.id === createdBy;

  app.get("/api/cbt/catalog", async (req, res) => {
    try {
      if (!(await requireAuthenticatedStudent(req, res))) return;
      res.json(await storage.getCbtQuestionCatalog());
    } catch {
      res.status(500).json({ error: "Failed to fetch available CBT questions" });
    }
  });

  app.get("/api/cbt/attempts", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const active = await storage.getActiveCbtAttempt(student.id);
      if (active && active.expiresAt.getTime() <= Date.now()) await finalizeCbtAttempt(active, true);
      const attempts = await storage.getCbtAttemptsForUser(student.id);
      res.json(attempts.map(toCbtAttemptHistoryEntry));
    } catch {
      res.status(500).json({ error: "Failed to fetch CBT attempt history" });
    }
  });

  app.get("/api/cbt/attempts/active", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const attempt = await storage.getActiveCbtAttempt(student.id);
      if (!attempt) return res.json(null);
      const current = attempt.expiresAt.getTime() <= Date.now()
        ? await finalizeCbtAttempt(attempt, true)
        : attempt;
      res.json(toCbtStudentAttempt(current));
    } catch {
      res.status(500).json({ error: "Failed to fetch the active CBT attempt" });
    }
  });

  app.post("/api/cbt/attempts", async (req, res) => {
    let studentId: string | undefined;
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      studentId = student.id;
      const input = cbtAttemptRequestSchema.parse(req.body);

      const recentAttemptCount = await storage.countCbtAttemptsSince(
        student.id,
        new Date(Date.now() - 60_000),
      );
      if (recentAttemptCount >= 10) {
        return res.status(429).json({ error: "Please wait a minute before starting another test." });
      }

      const activeAttempt = await storage.getActiveCbtAttempt(student.id);
      if (activeAttempt) {
        if (activeAttempt.expiresAt.getTime() <= Date.now()) {
          await finalizeCbtAttempt(activeAttempt, true);
        } else {
          return res.status(409).json({
            error: "Finish or resume your active CBT attempt before starting another.",
            attemptId: activeAttempt.id,
          });
        }
      }

      const catalog = await storage.getCbtQuestionCatalog();
      const canonicalSelections: CbtAttemptSelection[] = [];
      const questionsToUse: CbtQuestion[] = [];
      for (const selection of input.selections) {
        const matchingCatalog = catalog.filter((entry) =>
          entry.examType === input.examType
          && entry.subject.toLowerCase() === selection.subject.toLowerCase()
          && (selection.examYear === undefined || entry.examYear === selection.examYear)
          && (!selection.topics || selection.topics.includes(entry.topic)),
        );
        const availableCount = matchingCatalog.reduce((total, entry) => total + entry.count, 0);
        const canonicalSubject = matchingCatalog[0]?.subject;
        if (!canonicalSubject) {
          return res.status(422).json({
            error: `No published ${selection.subject} questions are available for this ${input.examType.toUpperCase()} selection.`,
          });
        }
        if (selection.questionCount > availableCount) {
          return res.status(422).json({
            error: `Only ${availableCount} published ${canonicalSubject} questions match your selection.`,
            availableCount,
          });
        }
        canonicalSelections.push({ ...selection, subject: canonicalSubject });
        const bank = await storage.getCbtQuestions({
          examType: input.examType,
          subject: canonicalSubject,
          ...(selection.examYear !== undefined ? { examYear: selection.examYear } : {}),
          ...(selection.topics ? { topics: selection.topics } : { requireTopic: true }),
          status: "published",
        });
        if (bank.length < selection.questionCount) {
          return res.status(409).json({ error: "The question bank changed. Refresh the subject list and try again." });
        }
        questionsToUse.push(...sampleCbtQuestionsAcrossTopics(bank, selection.questionCount));
      }

      const startedAt = new Date();
      const expiresAt = new Date(startedAt.getTime() + input.durationMinutes * 60_000);
      const attempt = await storage.createCbtAttempt({
        userId: student.id,
        examType: input.examType,
        mode: input.mode,
        selections: canonicalSelections,
        durationMinutes: input.durationMinutes,
        questions: shuffleCbtQuestions(questionsToUse),
        status: "in_progress",
        startedAt,
        expiresAt,
      });
      res.status(201).json(toCbtStudentAttempt(attempt));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      if (
        error instanceof Error
        && (error.message.includes("idx_cbt_attempts_one_active_per_user")
          || error.message.includes("An active CBT attempt already exists"))
      ) {
        const activeAttempt = studentId ? await storage.getActiveCbtAttempt(studentId) : undefined;
        if (activeAttempt) {
          return res.status(409).json({
            error: "Another CBT attempt was started in a different session.",
            attemptId: activeAttempt.id,
          });
        }
      }
      res.status(500).json({ error: "Failed to start CBT attempt" });
    }
  });

  app.get("/api/cbt/attempts/:id", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const id = z.string().uuid().parse(req.params.id);
      const attempt = await storage.getCbtAttempt(id);
      if (!attempt || attempt.userId !== student.id) {
        return res.status(404).json({ error: "CBT attempt not found" });
      }
      const current = attempt.status === "in_progress" && attempt.expiresAt.getTime() <= Date.now()
        ? await finalizeCbtAttempt(attempt, true)
        : attempt;
      res.json(toCbtStudentAttempt(current));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to fetch CBT attempt" });
    }
  });

  app.patch("/api/cbt/attempts/:id/answers", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const id = z.string().uuid().parse(req.params.id);
      const input = z.object({
        questionId: z.string().uuid(),
        selectedOption: z.number().int().min(1).max(4).nullable(),
      }).parse(req.body);
      const attempt = await storage.getCbtAttempt(id);
      if (!attempt || attempt.userId !== student.id) {
        return res.status(404).json({ error: "CBT attempt not found" });
      }
      if (attempt.status !== "in_progress") {
        return res.status(409).json({ error: "This CBT attempt is already finished." });
      }
      if (attempt.expiresAt.getTime() <= Date.now()) {
        const finished = await finalizeCbtAttempt(attempt, true);
        return res.status(409).json({ error: "The time limit has ended.", attempt: toCbtStudentAttempt(finished) });
      }
      if (!attempt.questions.some((question) => question.id === input.questionId)) {
        return res.status(400).json({ error: "Question does not belong to this attempt." });
      }
      const saved = await storage.saveCbtAttemptAnswer(
        id,
        student.id,
        input.questionId,
        input.selectedOption,
      );
      if (!saved) {
        const refreshed = await storage.getCbtAttempt(id);
        if (refreshed?.status === "in_progress" && refreshed.expiresAt.getTime() <= Date.now()) {
          const finished = await finalizeCbtAttempt(refreshed, true);
          return res.status(409).json({ error: "The time limit has ended.", attempt: toCbtStudentAttempt(finished) });
        }
        return res.status(409).json({ error: "This answer could not be saved because the attempt is no longer active." });
      }
      res.json({ questionId: input.questionId, selectedOption: input.selectedOption });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to save CBT answer" });
    }
  });

  app.post("/api/cbt/attempts/:id/submit", async (req, res) => {
    try {
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      const id = z.string().uuid().parse(req.params.id);
      const attempt = await storage.getCbtAttempt(id);
      if (!attempt || attempt.userId !== student.id) {
        return res.status(404).json({ error: "CBT attempt not found" });
      }
      const finished = await finalizeCbtAttempt(attempt);
      res.json(toCbtStudentAttempt(finished));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to submit CBT attempt" });
    }
  });

  const getCbtQuestionOrRespond = async (id: string, requester: { id: string; role: string }, res: Response) => {
    const question = await storage.getCbtQuestion(id);
    if (!question) {
      res.status(404).json({ error: "CBT question not found" });
      return undefined;
    }
    if (!canManageCbtQuestion(requester, question.createdBy)) {
      res.status(403).json({ error: "You can only manage CBT questions you created" });
      return undefined;
    }
    return question;
  };

  app.get("/api/admin/cbt/questions", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const filters = z.object({
        subject: z.string().trim().min(1).max(80).optional(),
        examYear: z.coerce.number().int().min(1950).max(2100).optional(),
        status: z.enum(["draft", "published", "archived"]).optional(),
      }).parse(req.query);
      const questions = await storage.getCbtQuestions({
        ...filters,
        ...(!isSuperAdmin(requester.role) ? { createdBy: requester.id } : {}),
      });
      res.json(questions);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to fetch CBT questions" });
    }
  });

  app.post("/api/admin/cbt/questions", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const input = cbtQuestionInputSchema.parse(req.body);
      const [question] = await storage.createCbtQuestions([{ ...input, createdBy: requester.id }]);
      res.status(201).json(question);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to create CBT question" });
    }
  });

  app.post("/api/admin/cbt/questions/import", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const input = z.object({
        examType: cbtExamTypeSchema,
        subject: z.string().trim().min(1).max(80),
        examYear: z.number().int().min(1950).max(2100),
        topic: z.string().trim().min(1).max(120),
        questions: z.array(z.object({
          question: z.string(),
          questionImageUrl: z.string().optional(),
          explanation: z.string().optional(),
          explanationImageUrl: z.string().optional(),
          options: z.array(z.string()).length(4),
          correctAnswer: z.number().int().min(1).max(4),
        })).min(1).max(200),
      }).parse(req.body);
      const questions = input.questions.map((question) => cbtQuestionInputSchema.parse({
        ...question,
        examType: input.examType,
        subject: input.subject,
        examYear: input.examYear,
        topic: input.topic,
        questionImageUrl: question.questionImageUrl || undefined,
        explanation: question.explanation || undefined,
        explanationImageUrl: question.explanationImageUrl || undefined,
      }));
      const created = await storage.createCbtQuestions(questions.map((question) => ({
        ...question,
        createdBy: requester.id,
      })));
      res.status(201).json({ imported: created.length, questions: created });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to import CBT questions" });
    }
  });

  app.post("/api/admin/cbt/questions/bulk-classify", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const input = z.object({
        ids: z.array(z.string().uuid()).min(1).max(500),
        examType: cbtExamTypeSchema,
        topic: z.string().trim().min(1).max(120),
      }).parse(req.body);
      if (new Set(input.ids).size !== input.ids.length) {
        return res.status(400).json({ error: "Each question can only be selected once." });
      }

      const selectedQuestions = await storage.getCbtQuestions({
        ids: input.ids,
        ...(!isSuperAdmin(requester.role) ? { createdBy: requester.id } : {}),
      });
      if (selectedQuestions.length !== input.ids.length) {
        return res.status(403).json({ error: "You can only manage CBT questions you created." });
      }

      const updated = await storage.bulkClassifyCbtQuestions(
        input.ids,
        input.examType,
        input.topic,
        requester.id,
        isSuperAdmin(requester.role) ? undefined : requester.id,
      );
      if (updated !== input.ids.length) {
        return res.status(409).json({ error: "Some selected questions changed before they could be reclassified. Refresh the question bank and try again." });
      }
      res.json({ updated });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to bulk classify CBT questions" });
    }
  });

  app.patch("/api/admin/cbt/questions/:id", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const existing = await getCbtQuestionOrRespond(id, requester, res);
      if (!existing) return;
      const input = cbtQuestionInputSchema.parse(req.body);
      const requiresReview = existing.status === "published";
      const updated = await storage.updateCbtQuestion(id, {
        ...input,
        updatedBy: requester.id,
        ...(requiresReview ? { status: "draft", publishedBy: null, publishedAt: null } : {}),
      });
      if (!updated) return res.status(404).json({ error: "CBT question not found" });
      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to update CBT question" });
    }
  });

  app.post("/api/admin/cbt/questions/:id/publish", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const existing = await getCbtQuestionOrRespond(id, requester, res);
      if (!existing) return;
      if (existing.status !== "draft") return res.status(409).json({ error: "Only draft CBT questions can be published" });
      const question = await storage.updateCbtQuestion(id, {
        status: "published",
        updatedBy: requester.id,
        publishedBy: requester.id,
        publishedAt: new Date(),
        archivedAt: null,
      });
      if (!question) return res.status(404).json({ error: "CBT question not found" });
      res.json(question);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to publish CBT question" });
    }
  });

  app.post("/api/admin/cbt/questions/:id/archive", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const existing = await getCbtQuestionOrRespond(id, requester, res);
      if (!existing) return;
      if (existing.status === "archived") return res.status(409).json({ error: "CBT question is already archived" });
      const question = await storage.updateCbtQuestion(id, {
        status: "archived",
        updatedBy: requester.id,
        archivedAt: new Date(),
      });
      if (!question) return res.status(404).json({ error: "CBT question not found" });
      res.json(question);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to archive CBT question" });
    }
  });

  app.post("/api/admin/cbt/questions/:id/restore", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const id = z.string().uuid().parse(req.params.id);
      const existing = await getCbtQuestionOrRespond(id, requester, res);
      if (!existing) return;
      if (existing.status !== "archived") return res.status(409).json({ error: "Only archived CBT questions can be restored" });
      const question = await storage.updateCbtQuestion(id, {
        status: "draft",
        updatedBy: requester.id,
        publishedBy: null,
        publishedAt: null,
        archivedAt: null,
      });
      if (!question) return res.status(404).json({ error: "CBT question not found" });
      res.json(question);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to restore CBT question" });
    }
  });

  app.patch("/api/admin/modules/:id", async (req, res) => {
    const requester = await requireAdmin(req.body.userId, res);
    if (!requester) return;
    const existingModule = await storage.getModule(req.params.id);
    if (!existingModule) return res.status(404).json({ error: "Module not found" });
    const course = await storage.getCourse(existingModule.courseId);
    if (!course) return res.status(404).json({ error: "Course not found" });
    if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
      return res.status(403).json({ error: "You can only edit modules in your assigned courses" });
    }
    const data = insertModuleSchema.partial().parse(req.body.module || {});
    const targetCourseId = data.courseId || existingModule.courseId;
    if (targetCourseId !== existingModule.courseId) {
      return res.status(400).json({ error: "Modules cannot be moved between courses" });
    }
    const referencedModuleIds = [data.parentModuleId, data.prerequisiteModuleId].filter(Boolean) as string[];
    for (const referencedModuleId of referencedModuleIds) {
      const referencedModule = await storage.getModule(referencedModuleId);
      if (!referencedModule || referencedModule.courseId !== targetCourseId || referencedModule.id === req.params.id) {
        return res.status(400).json({ error: "Parent and prerequisite modules must belong to this course" });
      }
    }
    const module = await storage.updateModule(req.params.id, data);
    if (!module) return res.status(404).json({ error: "Module not found" });
    res.json(module);
  });

  app.get("/api/admin/quizzes", async (req, res) => {
    if (!(await requireAdmin(req.query.userId, res))) return;
    const quizzes = await storage.getAllQuizzes();
    res.json(quizzes.map((quiz) => ({
      ...quiz,
      questions: (JSON.parse(quiz.questions) as QuizQuestion[]).map(normalizeQuizQuestionIndex),
    })));
  });

  app.post("/api/admin/quizzes", async (req, res) => {
    const requester = await requireAdmin(req.body.userId, res);
    if (!requester) return;
    try {
      const input = z.object({ moduleId: z.string(), title: z.string().min(1), passScore: z.number().min(1).max(100), questions: z.array(quizQuestionInputSchema).min(1) }).parse(req.body.quiz);
      const module = await storage.getModule(input.moduleId);
      if (!module) return res.status(404).json({ error: "Module not found" });
      const course = await storage.getCourse(module.courseId);
      if (!course) return res.status(404).json({ error: "Course not found" });
      if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
        return res.status(403).json({ error: "You can only add quizzes to your assigned courses" });
      }
      const questions = input.questions.map(normalizeQuizQuestionIndex);
      const quiz = await storage.createQuiz({ ...input, questions: JSON.stringify(questions) });
      res.json({ ...quiz, questions });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to create quiz" });
    }
  });

  app.patch("/api/admin/quizzes/:id", async (req, res) => {
    const requester = await requireAdmin(req.body.userId, res);
    if (!requester) return;
    try {
      const input = z.object({
        moduleId: z.string().optional(),
        title: z.string().min(1).optional(),
        passScore: z.number().min(1).max(100).optional(),
        questions: z.array(quizQuestionInputSchema).min(1).optional(),
      }).parse(req.body.quiz || {});
      const existingQuiz = await storage.getQuiz(req.params.id);
      if (!existingQuiz) return res.status(404).json({ error: "Quiz not found" });

      const existingModule = await storage.getModule(existingQuiz.moduleId);
      const existingCourse = existingModule ? await storage.getCourse(existingModule.courseId) : undefined;
      if (!existingCourse) return res.status(404).json({ error: "Quiz module or course not found" });
      if (!isSuperAdmin(requester.role) && existingCourse.instructorId !== requester.id) {
        return res.status(403).json({ error: "You can only edit quizzes in your assigned courses" });
      }

      if (input.moduleId && input.moduleId !== existingQuiz.moduleId) {
        const targetModule = await storage.getModule(input.moduleId);
        const targetCourse = targetModule ? await storage.getCourse(targetModule.courseId) : undefined;
        if (!targetModule || !targetCourse) return res.status(404).json({ error: "Target module or course not found" });
        if (!isSuperAdmin(requester.role) && targetCourse.instructorId !== requester.id) {
          return res.status(403).json({ error: "You can only move quizzes to your assigned courses" });
        }
      }

      const questions = input.questions?.map(normalizeQuizQuestionIndex);
      const quiz = await storage.updateQuiz(req.params.id, { ...input, questions: questions ? JSON.stringify(questions) : undefined });
      if (!quiz) return res.status(404).json({ error: "Quiz not found" });
      res.json({ ...quiz, questions: questions ?? (JSON.parse(quiz.questions) as QuizQuestion[]).map(normalizeQuizQuestionIndex) });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to update quiz" });
    }
  });

  app.delete("/api/admin/quizzes/:id", async (req, res) => {
    if (!(await requireAdmin(req.query.userId, res))) return;
    res.json({ deleted: await storage.deleteQuiz(req.params.id) });
  });

  app.post("/api/admin/enrollments", async (req, res) => {
    const requester = await requireAuthenticatedStaff(req, res);
    if (!requester) return;
    try {
      const data = z.object({ userId: z.string().uuid(), courseId: z.string().uuid() }).parse(req.body);
      const course = await storage.getCourse(data.courseId);
      const student = await storage.getUser(data.userId);
      if (!course || !student || student.role !== "student") {
        return res.status(404).json({ error: "Course or student not found" });
      }
      if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
        return res.status(403).json({ error: "You can only manage enrollment for your assigned courses." });
      }
      res.json(await storage.enrollStudent(data.userId, data.courseId));
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to enroll student:", error);
      res.status(500).json({ error: "Failed to enroll student" });
    }
  });

  app.delete("/api/admin/enrollments", async (req, res) => {
    const requester = await requireAuthenticatedStaff(req, res);
    if (!requester) return;
    try {
      const data = z.object({ userId: z.string().uuid(), courseId: z.string().uuid() }).parse(req.body);
      const course = await storage.getCourse(data.courseId);
      if (!course) return res.status(404).json({ error: "Course not found" });
      if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
        return res.status(403).json({ error: "You can only manage enrollment for your assigned courses." });
      }
      res.json({ removed: await storage.removeCourseEnrollment(data.userId, data.courseId) });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to remove course enrollment:", error);
      res.status(500).json({ error: "Failed to remove enrollment" });
    }
  });

  app.get("/api/admin/courses/:courseId/progress", async (req, res) => {
    try {
      const requester = await requireAuthenticatedStaff(req, res);
      if (!requester) return;
      const courseId = z.string().uuid().parse(req.params.courseId);
      const course = await storage.getCourse(courseId);
      if (!course) return res.status(404).json({ error: "Course not found" });
      if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
        return res.status(403).json({ error: "You can only view progress for your assigned courses." });
      }

      const [enrollments, modules] = await Promise.all([
        storage.getCourseEnrollments(courseId),
        storage.getModulesByCourse(courseId),
      ]);
      const quizzes = await Promise.all(modules.map((module) => storage.getQuizByModule(module.id)));
      const quizByModuleId = new Map(
        quizzes.filter((quiz) => quiz).map((quiz) => [quiz!.moduleId, quiz!]),
      );
      const attempts = await storage.getQuizAttemptsForQuizzes(
        Array.from(quizByModuleId.keys()),
      );
      const moduleByQuizId = new Map(
        Array.from(quizByModuleId.values()).map((quiz) => [quiz.id, quiz.moduleId]),
      );
      const courseAttempts = attempts.filter((attempt) => moduleByQuizId.has(attempt.quizId));

      const learners = await Promise.all(enrollments.map(async (enrollment) => {
        const student = await storage.getUser(enrollment.userId);
        if (!student || student.role !== "student") return null;
        const [completions, passedQuizModuleIds] = await Promise.all([
          storage.getModuleCompletions(student.id, courseId),
          storage.getPassedQuizModuleIds(student.id, courseId),
        ]);
        const completionByModuleId = new Map(completions.map((completion) => [completion.moduleId, completion]));
        const studentAttempts = courseAttempts.filter((attempt) => attempt.userId === student.id);
        const latestAttemptByModuleId = new Map<string, typeof studentAttempts[number]>();
        for (const attempt of studentAttempts) {
          const moduleId = moduleByQuizId.get(attempt.quizId);
          if (!moduleId) continue;
          const existing = latestAttemptByModuleId.get(moduleId);
          if (!existing || attempt.attemptedAt > existing.attemptedAt) {
            latestAttemptByModuleId.set(moduleId, attempt);
          }
        }

        const learnerModules = modules.map((module) => {
          const completion = completionByModuleId.get(module.id);
          const quiz = quizByModuleId.get(module.id);
          const latestAttempt = latestAttemptByModuleId.get(module.id);
          return {
            id: module.id,
            title: module.title,
            order: module.order,
            parentModuleId: module.parentModuleId,
            isCompleted: !!completion,
            completedAt: completion?.completedAt ?? null,
            hasQuiz: !!quiz,
            isQuizPassed: passedQuizModuleIds.has(module.id),
            latestQuizScore: latestAttempt?.score ?? null,
            latestQuizTotal: latestAttempt?.totalQuestions ?? null,
            latestQuizPassed: latestAttempt?.passed ?? null,
            latestQuizAt: latestAttempt?.attemptedAt ?? null,
          };
        });
        const completedCount = learnerModules.filter((module) => module.isCompleted).length;
        const activityDates = [
          ...completions.map((completion) => completion.completedAt),
          ...studentAttempts.map((attempt) => attempt.attemptedAt),
        ];
        const lastActivityAt = activityDates.length
          ? activityDates.reduce((latest, date) => date > latest ? date : latest)
          : null;

        return {
          id: student.id,
          fullName: student.fullName,
          email: student.email,
          enrolledAt: enrollment.enrolledAt,
          progress: learnerModules.length ? Math.round((completedCount / learnerModules.length) * 100) : 0,
          completedModules: completedCount,
          totalModules: learnerModules.length,
          lastActivityAt,
          modules: learnerModules,
        };
      }));

      res.json({
        course: { id: course.id, title: course.title },
        learners: learners.filter((learner) => learner !== null),
      });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to fetch course learner progress:", error);
      res.status(500).json({ error: "Failed to fetch course progress" });
    }
  });

  app.post("/api/admin/progress/reset", async (req, res) => {
    const requester = await requireAuthenticatedStaff(req, res);
    if (!requester) return;
    try {
      const data = z.object({ userId: z.string().uuid(), courseId: z.string().uuid().optional() }).parse(req.body);
      if (!data.courseId && !isSuperAdmin(requester.role)) {
        return res.status(403).json({ error: "Instructors can only reset progress for a course they teach." });
      }
      if (data.courseId) {
        const course = await storage.getCourse(data.courseId);
        if (!course) return res.status(404).json({ error: "Course not found" });
        if (!isSuperAdmin(requester.role) && course.instructorId !== requester.id) {
          return res.status(403).json({ error: "You can only reset progress for your assigned courses." });
        }
      }
      await storage.resetUserProgress(data.userId, data.courseId);
      res.json({ reset: true });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Failed to reset learner progress:", error);
      res.status(500).json({ error: "Failed to reset progress" });
    }
  });

  app.get("/api/admin/analytics", async (req, res) => {
    if (!(await requireAdmin(req.query.userId, res))) return;
    const [courses, users, attempts, allEnrollments] = await Promise.all([
      storage.getAllCourses(),
      storage.getAllUsers(),
      storage.getAllQuizAttempts(),
      storage.getAllCourseEnrollments(),
    ]);
    const courseStats = await Promise.all(courses.map(async (course) => {
      const modules = await storage.getModulesByCourse(course.id);
      const enrollments = allEnrollments.filter((item) => item.courseId === course.id);
      const completed = (await Promise.all(enrollments.map((item) => storage.getModuleCompletions(item.userId, course.id)))).flat();
      return { id: course.id, title: course.title, enrollments: enrollments.length, completionRate: modules.length && enrollments.length ? Math.round((completed.length / (modules.length * enrollments.length)) * 100) : 0 };
    }));
    res.json({ totalUsers: users.length, totalCourses: courses.length, totalEnrollments: allEnrollments.length, quizAttempts: attempts.length, passedQuizzes: attempts.filter((attempt) => attempt.passed).length, courseStats });
  });

  // Module routes
  app.post("/api/offline-lessons", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const source = offlineLessonSourceSchema.safeParse(req.body);
    if (!source.success) return res.status(400).json({ error: "Invalid offline lesson request" });

    try {
      const requester = source.data.kind === "school"
        ? await requireAuthenticatedStudent(req, res)
        : await requireAuthenticatedMessagingUser(req, res);
      if (!requester) return;

      let lesson: {
        courseTitle: string;
        lessonTitle: string;
        content: string;
        contentBlocks: Module["contentBlocks"];
        imageUrl: string | null;
        imageAlt: string | null;
        duration: number;
      };

      if (source.data.kind === "public") {
        const module = await storage.getModule(source.data.moduleId);
        if (!module || module.courseId !== source.data.courseId) {
          return res.status(404).json({ error: "Lesson not found" });
        }
        const course = await getCourseForAuthenticatedViewer(req, res, module.courseId);
        if (!course) return;
        if (!(await canAccessModule(requester.id, module))) {
          return res.status(403).json({ error: "You do not currently have access to this lesson" });
        }
        lesson = {
          courseTitle: course.title,
          lessonTitle: module.title,
          content: module.content,
          contentBlocks: module.contentBlocks ?? null,
          imageUrl: module.imageUrl?.trim() ? module.imageUrl : null,
          imageAlt: module.imageAlt ?? null,
          duration: module.duration,
        };
      } else {
        const client = createSupabaseAdminClient();
        const { data: course, error: courseError } = await client
          .from("school_private_courses")
          .select("id,school_id,title,status")
          .eq("id", source.data.courseId)
          .eq("school_id", source.data.schoolId)
          .maybeSingle();
        if (courseError) throw new Error(courseError.message);
        if (!course || !["published", "archived"].includes(course.status)) {
          return res.status(404).json({ error: "School lesson not found" });
        }
        if (!(await canStudentReadSchoolCourse(source.data.schoolId, source.data.courseId, requester.id))) {
          return res.status(403).json({ error: "You are not currently assigned to this school lesson" });
        }
        const { data: module, error: moduleError } = await client
          .from("school_private_course_modules")
          .select("id,course_id,title,content,content_blocks,parent_module_id,duration_minutes")
          .eq("id", source.data.moduleId)
          .eq("course_id", source.data.courseId)
          .maybeSingle();
        if (moduleError) throw new Error(moduleError.message);
        if (!module || !module.parent_module_id) {
          return res.status(404).json({ error: "School lesson not found" });
        }
        const { data: prerequisitesPassed, error: prerequisitesError } = await client.rpc(
          "school_private_course_lesson_prerequisites_passed",
          {
            p_course_id: source.data.courseId,
            p_module_id: module.id,
            p_student_id: requester.id,
          },
        );
        if (prerequisitesError) throw new Error(prerequisitesError.message);
        if (!prerequisitesPassed) {
          return res.status(403).json({ error: "Pass previous lesson quizzes before downloading this lesson" });
        }
        lesson = {
          courseTitle: course.title,
          lessonTitle: module.title,
          content: module.content,
          contentBlocks: module.content_blocks ?? null,
          imageUrl: null,
          imageAlt: null,
          duration: module.duration_minutes,
        };
      }

      const validatedAt = new Date().toISOString();
      const hashableContent = {
        courseTitle: lesson.courseTitle,
        lessonTitle: lesson.lessonTitle,
        content: lesson.content,
        contentBlocks: lesson.contentBlocks ?? null,
        imageUrl: lesson.imageUrl,
        imageAlt: lesson.imageAlt,
        duration: lesson.duration,
      };
      const payload = offlineLessonPayloadSchema.parse({
        ownerUserId: requester.id,
        source: source.data,
        ...hashableContent,
        validatedAt,
        validForSeconds: OFFLINE_LESSON_VALIDITY_SECONDS,
        contentHash: createHash("sha256").update(JSON.stringify(hashableContent)).digest("hex"),
      });
      return res.json(payload);
    } catch (error) {
      console.error("Could not prepare offline lesson:", error);
      return res.status(500).json({ error: "Could not prepare this offline lesson" });
    }
  });

  app.get("/api/modules/course/:courseId", async (req, res) => {
    try {
      const course = await getCourseForAuthenticatedViewer(req, res, req.params.courseId);
      if (!course) return;
      const modules = await storage.getModulesByCourse(req.params.courseId);
      const modulesWithQuiz = await Promise.all(
        modules.map(async (module) => ({
          ...module,
          hasQuiz: !!(await storage.getQuizByModule(module.id)),
        })),
      );
      res.json(modulesWithQuiz);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch modules" });
    }
  });

  app.get("/api/modules/:id", async (req, res) => {
    try {
      const module = await storage.getModule(req.params.id);
      if (!module) {
        return res.status(404).json({ error: "Module not found" });
      }
      const course = await getCourseForAuthenticatedViewer(req, res, module.courseId);
      if (!course) return;
      res.json(module);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch module" });
    }
  });

  // Module completion routes
  app.get("/api/module-completions/:userId/:courseId", async (req, res) => {
    try {
      const requester = await requireAuthenticatedMessagingUser(req, res);
      if (!requester) return;
      if (requester.id !== req.params.userId) return res.status(403).json({ error: "You can only view your own progress." });
      const completions = await storage.getModuleCompletions(
        req.params.userId,
        req.params.courseId,
      );
      res.json(completions);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch module completions" });
    }
  });

  app.post("/api/module-completions", async (req, res) => {
    try {
      const data = insertModuleCompletionSchema.parse(req.body);
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      if (student.id !== data.userId) return res.status(403).json({ error: "You can only update your own progress." });
      const module = await storage.getModule(data.moduleId);
      if (!module) {
        return res.status(404).json({ error: "Module not found" });
      }
      if (!(await storage.isStudentEnrolled(student.id, module.courseId))) {
        return res.status(403).json({ error: "Enroll in this course before recording progress." });
      }

      if (!(await canAccessModule(data.userId, module))) {
        return res.status(403).json({ error: "Complete the previous module and its quiz, if present, first" });
      }

      const currentQuiz = await storage.getQuizByModule(module.id);
      if (currentQuiz && !(await storage.getPassedQuizModuleIds(data.userId, module.courseId)).has(module.id)) {
        return res.status(403).json({ error: "Pass this module's quiz before marking it complete" });
      }
      
      // Check if already completed
      const isCompleted = await storage.isModuleCompleted(data.userId, data.moduleId);
      if (isCompleted) {
        return res.status(400).json({ error: "Module already completed" });
      }

      const completion = await storage.markModuleComplete(data);
      res.json(completion);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to mark module complete" });
    }
  });

  // Quiz routes
  app.get("/api/quizzes/module/:moduleId", async (req, res) => {
    try {
      const module = await storage.getModule(req.params.moduleId);
      if (!module) return res.status(404).json({ error: "Module not found" });
      const course = await getCourseForAuthenticatedViewer(req, res, module.courseId);
      if (!course) return;
      const quiz = await storage.getQuizByModule(req.params.moduleId);
      if (!quiz) {
        return res.status(404).json({ error: "Quiz not found for this module" });
      }
      
      // Parse questions and send them
      const questions = (JSON.parse(quiz.questions) as QuizQuestion[]).map(normalizeQuizQuestionIndex);
      res.json({
        id: quiz.id,
        moduleId: quiz.moduleId,
        title: quiz.title,
        passScore: quiz.passScore,
        questions,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch quiz" });
    }
  });

  app.get("/api/quizzes/:id", async (req, res) => {
    try {
      const quiz = await storage.getQuiz(req.params.id);
      if (!quiz) {
        return res.status(404).json({ error: "Quiz not found" });
      }
      const module = await storage.getModule(quiz.moduleId);
      if (!module) return res.status(404).json({ error: "Module not found" });
      const course = await getCourseForAuthenticatedViewer(req, res, module.courseId);
      if (!course) return;
      
      const questions = (JSON.parse(quiz.questions) as QuizQuestion[]).map(normalizeQuizQuestionIndex);
      res.json({
        id: quiz.id,
        moduleId: quiz.moduleId,
        title: quiz.title,
        passScore: quiz.passScore,
        questions,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch quiz" });
    }
  });

  // Quiz attempt routes
  app.get("/api/quiz-attempts/:userId/:quizId", async (req, res) => {
    try {
      const requester = await requireAuthenticatedMessagingUser(req, res);
      if (!requester) return;
      if (requester.id !== req.params.userId) return res.status(403).json({ error: "You can only view your own quiz attempts." });
      const attempts = await storage.getQuizAttempts(
        req.params.userId,
        req.params.quizId,
      );
      res.json(attempts);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch quiz attempts" });
    }
  });

  app.post("/api/quiz-attempts", async (req, res) => {
    try {
      const data = insertQuizAttemptSchema.parse(req.body);
      const student = await requireAuthenticatedStudent(req, res);
      if (!student) return;
      if (student.id !== data.userId) return res.status(403).json({ error: "You can only submit your own quiz attempts." });
      const quiz = await storage.getQuiz(data.quizId);
      if (!quiz) {
        return res.status(404).json({ error: "Quiz not found" });
      }

      const module = await storage.getModule(quiz.moduleId);
      if (!module) return res.status(404).json({ error: "Module not found" });
      if (!(await storage.isStudentEnrolled(student.id, module.courseId))) {
        return res.status(403).json({ error: "Enroll in this course before taking its quizzes." });
      }
      if (!(await canAccessModule(data.userId, module))) {
        return res.status(403).json({ error: "Complete the previous module and its quiz, if present, first" });
      }

      const percentage = data.totalQuestions > 0 ? (data.score / data.totalQuestions) * 100 : 0;
      const attempt = await storage.createQuizAttempt({
        ...data,
        passed: percentage >= quiz.passScore,
      });
      res.json(attempt);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to save quiz attempt" });
    }
  });

  app.get("/api/quiz-progress/:userId/:courseId", async (req, res) => {
    try {
      const requester = await requireAuthenticatedMessagingUser(req, res);
      if (!requester) return;
      if (requester.id !== req.params.userId) return res.status(403).json({ error: "You can only view your own quiz progress." });
      const passedModuleIds = await storage.getPassedQuizModuleIds(req.params.userId, req.params.courseId);
      res.json({ passedModuleIds: Array.from(passedModuleIds) });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch quiz progress" });
    }
  });

  app.get("/api/dashboard/:userId/leaderboard", async (req, res) => {
    try {
      const requester = await requireAuthenticatedMessagingUser(req, res);
      if (!requester) return;
      if (requester.id !== req.params.userId) return res.status(403).json({ error: "You can only view your own leaderboard status." });
      const attempts = (await storage.getAllQuizAttempts()).filter((attempt) => attempt.userId === req.params.userId);
      const totalQuestions = attempts.reduce((sum, attempt) => sum + attempt.totalQuestions, 0);
      const totalCorrect = attempts.reduce((sum, attempt) => sum + attempt.score, 0);
      const overallScore = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
      const tier = overallScore >= 80 ? "gold" : overallScore >= 60 ? "silver" : "bronze";

      res.json({
        overallScore,
        tier,
        quizzesTaken: attempts.length,
        totalQuestions,
        tiers: [
          { id: "gold", label: "Gold", minimumScore: 80, description: "Outstanding performance" },
          { id: "silver", label: "Silver", minimumScore: 60, description: "Strong progress" },
          { id: "bronze", label: "Bronze", minimumScore: 0, description: "Keep building your skills" },
        ],
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to calculate leaderboard status" });
    }
  });

  // Project routes
  app.get("/api/projects/user/:userId", async (req, res) => {
    try {
      const projects = await storage.getUserProjects(req.params.userId);
      res.json(projects);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch projects" });
    }
  });

  app.get("/api/projects/:id", async (req, res) => {
    try {
      const project = await storage.getProject(req.params.id);
      if (!project) {
        return res.status(404).json({ error: "Project not found" });
      }
      res.json(project);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch project" });
    }
  });

  app.post("/api/projects", async (req, res) => {
    try {
      const data = insertProjectSchema.parse(req.body);
      const project = await storage.createProject(data);
      res.json(project);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create project" });
    }
  });

  // Dashboard stats route
  app.get("/api/dashboard/:userId", async (req, res) => {
    try {
      const userId = req.params.userId;
      const requester = await requireAuthenticatedMessagingUser(req, res);
      if (!requester) return;
      if (requester.id !== userId) return res.status(403).json({ error: "You can only view your own dashboard." });
      
      const allCourses = await storage.getAllCourses();
      const visibleCourses = allCourses.filter((course) => course.isPublished);

      const coursesWithProgress = await Promise.all(
        visibleCourses.map(async (course) => {
          const isEnrolled = await storage.isStudentEnrolled(userId, course.id);
          const modules = await storage.getModulesByCourse(course.id);
          const completions = isEnrolled ? await storage.getModuleCompletions(userId, course.id) : [];
          const completedModules = completions.length;
          const totalModules = modules.length;
          const progress = totalModules > 0 ? Math.round((completedModules / totalModules) * 100) : 0;

          return {
            ...course,
            isUnlocked: true,
            isEnrolled,
            progress,
            totalModules: isEnrolled ? totalModules : 0,
            completedModules,
          };
        }),
      );
      
      res.json(coursesWithProgress);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch dashboard data" });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
