import dotenv from "dotenv";
import { isSubscriptionActive } from "../shared/payment-plans.js";
import { SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE } from "../shared/schema.js";
import { createSupabaseAdminClient } from "./supabase-admin.js";
import type { IStorage } from "./storage.js";
import type {
  Course,
  CbtQuestion,
  CbtExamType,
  CbtQuestionFilters,
  CbtQuestionCatalogEntry,
  CbtAttempt,
  EventRecord,
  EventNotification,
  EventInput,
  EventFilters,
  EventRsvp,
  EventRsvpStatus,
  CourseConversationSummary,
  CourseMessage,
  CourseEnrollment,
  InsertCbtAttempt,
  InsertCbtQuestion,
  InsertCourse,
  InsertModule,
  InsertModuleCompletion,
  InsertProject,
  InsertQuiz,
  InsertQuizAttempt,
  InsertUser,
  InsertUserCourse,
  Module,
  ModuleCompletion,
  Project,
  PartnershipInterest,
  OrganizationPartnershipInterest,
  School,
  SchoolPartnershipEntitlement,
  SchoolSeatAssignment,
  SchoolMembership,
  SchoolWorkspace,
  SchoolMemberSummary,
  SchoolPerformanceConsentStatus,
  SchoolPerformanceReport,
  SchoolStudentPerformance,
  Quiz,
  QuizAttempt,
  User,
  UserCourse,
} from "../shared/schema.js";
import type { CourseImportPayload } from "../shared/course-import.js";
import type { PartnershipInterestInput } from "../shared/partnership-interest.js";
import type { OrganizationPartnershipInterestInput } from "../shared/organization-partnership-interest.js";
import type {
  SchoolEntitlementGrant,
  SchoolMembershipRole,
  SchoolSeatRole,
} from "../shared/schools.js";

// The server reads the local file during development; production uses platform env vars.
dotenv.config({ path: ".env.local" });

type DatabaseRow = Record<string, any>;
const eventSelect = "*, profiles!events_author_id_fkey(full_name), event_rsvps(student_id,status)";

function required<T>(data: T | null, error: { message?: string } | null): T | undefined {
  if (error) throw new Error(error.message || "Supabase request failed");
  return data ?? undefined;
}

function mapProfile(row: DatabaseRow): User {
  return {
    id: row.id,
    email: row.email,
    password: "",
    fullName: row.full_name,
    role: row.role,
    hasActiveSubscription: isSubscriptionActive(row.has_active_subscription, row.subscription_expires_at),
    subscriptionTier: row.subscription_tier,
    subscriptionPaidAt: row.subscription_paid_at ? new Date(row.subscription_paid_at) : null,
    subscriptionExpiresAt: row.subscription_expires_at ? new Date(row.subscription_expires_at) : null,
    state: row.state ?? null,
    localGovernmentArea: row.local_government_area ?? null,
    phoneNumber: row.phone_number ?? null,
    whatsappNumber: row.whatsapp_number ?? null,
    referralCode: row.referral_code ?? null,
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at) : null,
  };
}

function mapSchool(row: DatabaseRow): School {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    cityOrLga: row.city_or_lga,
    state: row.state,
    schoolType: row.school_type,
    websiteOrSocialPage: row.website_or_social_page ?? null,
    partnershipTier: row.partnership_tier,
    status: row.status,
    createdAt: new Date(row.created_at),
  };
}

function mapSchoolMembership(row: DatabaseRow): SchoolMembership {
  return {
    id: row.id,
    schoolId: row.school_id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    invitedBy: row.invited_by ?? null,
    joinedAt: new Date(row.joined_at),
  };
}

function mapSchoolEntitlement(row: DatabaseRow): SchoolPartnershipEntitlement {
  return {
    id: row.id,
    schoolId: row.school_id,
    invoiceId: row.invoice_id ?? null,
    plan: row.plan,
    status: row.status,
    startsAt: new Date(row.starts_at),
    endsAt: new Date(row.ends_at),
    studentAddonBlocks: Number(row.student_addon_blocks),
    grantedBy: row.granted_by,
    grantReason: row.grant_reason,
    createdAt: new Date(row.created_at),
    revokedAt: row.revoked_at ? new Date(row.revoked_at) : null,
    revokedBy: row.revoked_by ?? null,
    revocationReason: row.revocation_reason ?? null,
  };
}

function mapSchoolSeatAssignment(row: DatabaseRow): SchoolSeatAssignment {
  return {
    id: row.id,
    schoolId: row.school_id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    grantedBy: row.granted_by,
    grantedAt: new Date(row.granted_at),
    revokedAt: row.revoked_at ? new Date(row.revoked_at) : null,
    revokedBy: row.revoked_by ?? null,
    revocationReason: row.revocation_reason ?? null,
  };
}

function mapCourse(row: DatabaseRow): Course {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    accessCode: row.access_code,
    thumbnail: row.thumbnail,
    enrollmentMode: row.enrollment_mode,
    instructorId: row.instructor_id,
    isPublished: row.is_published,
    publishedAt: row.published_at ? new Date(row.published_at) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function mapModule(row: DatabaseRow): Module {
  return {
    id: row.id,
    courseId: row.course_id,
    title: row.title,
    order: row.sort_order,
    content: row.content,
    contentBlocks: Array.isArray(row.content_blocks) ? row.content_blocks : null,
    videoUrl: row.video_url,
    videoUrls: Array.isArray(row.video_urls) && row.video_urls.length
      ? row.video_urls
      : row.video_url
        ? [row.video_url]
        : [],
    imageUrl: row.image_url,
    imageAlt: row.image_alt ?? null,
    parentModuleId: row.parent_module_id,
    prerequisiteModuleId: row.prerequisite_module_id,
    duration: row.duration_minutes,
  };
}

function mapCompletion(row: DatabaseRow): ModuleCompletion {
  return { id: row.id, userId: row.user_id, moduleId: row.module_id, completedAt: new Date(row.completed_at) };
}

function mapQuiz(row: DatabaseRow): Quiz {
  return {
    id: row.id,
    moduleId: row.module_id,
    title: row.title,
    questions: JSON.stringify(row.questions ?? []),
    passScore: row.pass_score,
  };
}

function mapCbtQuestion(row: DatabaseRow): CbtQuestion {
  if (!Array.isArray(row.options) || !row.options.every((option: unknown) => typeof option === "string")) {
    throw new Error("CBT question has invalid options data");
  }
  return {
    id: row.id,
    examType: row.exam_type ?? null,
    subject: row.subject,
    examYear: row.exam_year,
    topic: row.topic ?? null,
    question: row.question,
    questionImageUrl: row.question_image_url,
    options: row.options,
    correctAnswer: row.correct_answer,
    explanation: row.explanation,
    explanationImageUrl: row.explanation_image_url,
    status: row.status,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    publishedBy: row.published_by,
    publishedAt: row.published_at ? new Date(row.published_at) : null,
    archivedAt: row.archived_at ? new Date(row.archived_at) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function mapCbtAttempt(row: DatabaseRow, answers: Record<string, number> = {}): CbtAttempt {
  if (!Array.isArray(row.selections) || !Array.isArray(row.question_snapshot)) {
    throw new Error("CBT attempt has invalid snapshot data");
  }
  return {
    id: row.id,
    examType: row.exam_type ?? null,
    userId: row.user_id,
    mode: row.mode,
    selections: row.selections,
    durationMinutes: row.duration_minutes,
    questions: row.question_snapshot,
    answers,
    status: row.status,
    score: row.score,
    startedAt: new Date(row.started_at),
    expiresAt: new Date(row.expires_at),
    submittedAt: row.submitted_at ? new Date(row.submitted_at) : null,
    createdAt: new Date(row.created_at),
  };
}

function mapEvent(row: DatabaseRow, studentId?: string): EventRecord {
  const author = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  const rsvps = Array.isArray(row.event_rsvps) ? row.event_rsvps : [];
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startsAt: new Date(row.starts_at),
    endsAt: new Date(row.ends_at),
    timezone: row.timezone,
    location: row.location,
    meetingUrl: row.meeting_url,
    status: row.status,
    revision: row.revision,
    authorId: row.author_id,
    authorName: author?.full_name || "Staff",
    publishedAt: row.published_at ? new Date(row.published_at) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    rsvpCount: rsvps.filter((rsvp: DatabaseRow) => rsvp.status === "attending").length,
    rsvpStatus: rsvps.find((rsvp: DatabaseRow) => rsvp.student_id === studentId)?.status ?? null,
  };
}

function mapCourseConversation(row: DatabaseRow, unreadCount = 0): CourseConversationSummary {
  const course = Array.isArray(row.course) ? row.course[0] : row.course;
  const instructor = Array.isArray(course?.instructor) ? course.instructor[0] : course?.instructor;
  const student = Array.isArray(row.student) ? row.student[0] : row.student;
  if (!course || !instructor || !student) throw new Error("Course conversation is missing participant data");
  return {
    id: row.id,
    courseId: row.course_id,
    courseTitle: course.title,
    studentId: row.student_id,
    studentName: student.full_name,
    instructorId: course.instructor_id,
    instructorName: instructor.full_name,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    unreadCount,
  };
}

function mapCourseMessage(row: DatabaseRow): CourseMessage {
  const sender = Array.isArray(row.sender) ? row.sender[0] : row.sender;
  if (!sender) throw new Error("Course message is missing sender data");
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    senderName: sender.full_name,
    body: row.body,
    createdAt: new Date(row.created_at),
    readAt: row.read_at ? new Date(row.read_at) : null,
  };
}

const courseConversationSelect = [
  "id, course_id, student_id, created_at, updated_at",
  "course:courses!inner(id, title, instructor_id, instructor:profiles!courses_instructor_id_fkey(full_name))",
  "student:profiles!course_conversations_student_id_fkey(full_name)",
].join(", ");

function mapAttempt(row: DatabaseRow): QuizAttempt {
  return {
    id: row.id,
    userId: row.user_id,
    quizId: row.quiz_id,
    score: row.score,
    totalQuestions: row.total_questions,
    passed: row.passed,
    attemptedAt: new Date(row.attempted_at),
  };
}

function mapCourseEnrollment(row: DatabaseRow): CourseEnrollment {
  return {
    id: row.id,
    userId: row.user_id,
    courseId: row.course_id,
    enrolledAt: new Date(row.enrolled_at),
  };
}

function mapProject(row: DatabaseRow): Project {
  return {
    id: row.id,
    userId: row.user_id,
    courseId: row.course_id,
    title: row.title,
    link: row.link,
    description: row.description,
    status: row.status,
    submittedAt: new Date(row.submitted_at),
  };
}

function mapUserCourse(row: DatabaseRow): UserCourse {
  return {
    id: row.id,
    userId: row.user_id,
    courseId: row.course_id,
    accessSource: row.access_source ?? "manual",
    unlockedAt: new Date(row.unlocked_at),
  };
}

export class SupabaseStorage implements IStorage {
  private readonly client = createSupabaseAdminClient();

  async getUser(id: string) {
    const { data, error } = await this.client.from("profiles").select("*").eq("id", id).maybeSingle();
    return data ? mapProfile(required(data, error)!) : undefined;
  }

  async getUserByEmail(email: string) {
    const { data, error } = await this.client.from("profiles").select("*").ilike("email", email).maybeSingle();
    return data ? mapProfile(required(data, error)!) : undefined;
  }

  async createUser(user: InsertUser) {
    const { data, error } = await this.client.from("profiles").insert({
      email: user.email,
      full_name: user.fullName,
      role: user.role ?? "student",
      has_active_subscription: user.hasActiveSubscription ?? false,
      subscription_tier: user.subscriptionTier ?? "none",
      subscription_paid_at: user.subscriptionPaidAt?.toISOString() ?? null,
      subscription_expires_at: user.subscriptionExpiresAt?.toISOString() ?? null,
      state: user.state ?? null,
      local_government_area: user.localGovernmentArea ?? null,
      phone_number: user.phoneNumber ?? null,
      whatsapp_number: user.whatsappNumber ?? null,
      referral_code: user.referralCode ?? null,
    }).select("*").single();
    return mapProfile(required(data, error)!);
  }

  async updateUser(id: string, update: Partial<Pick<User, "fullName" | "email" | "role">>) {
    const payload: DatabaseRow = {};
    if (update.fullName !== undefined) payload.full_name = update.fullName;
    if (update.email !== undefined) payload.email = update.email;
    if (update.role !== undefined) payload.role = update.role;
    const { data, error } = await this.client.from("profiles").update(payload).eq("id", id).select("*").maybeSingle();
    return data ? mapProfile(required(data, error)!) : undefined;
  }

  async getAllUsers() {
    const { data, error } = await this.client.from("profiles").select("*").order("created_at", { ascending: true });
    return (required(data, error) ?? []).map(mapProfile);
  }

  async recordStaffLogin(userId: string): Promise<void> {
    const { data, error } = await this.client
      .from("profiles")
      .update({ last_login_at: new Date().toISOString() })
      .eq("id", userId)
      .in("role", ["instructor", "admin", "super_admin", "superadmin"])
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Staff profile was not found while recording login activity");
  }

  async getCourse(id: string) {
    const { data, error } = await this.client.from("courses").select("*").eq("id", id).maybeSingle();
    return data ? mapCourse(required(data, error)!) : undefined;
  }

  async getAllCourses() {
    const { data, error } = await this.client.from("courses").select("*").order("created_at", { ascending: true });
    return (required(data, error) ?? []).map(mapCourse);
  }

  async getCourseByAccessCode(accessCode: string) {
    const { data, error } = await this.client.from("courses").select("*").eq("access_code", accessCode).maybeSingle();
    return data ? mapCourse(required(data, error)!) : undefined;
  }

  async createCourse(course: InsertCourse) {
    const { data, error } = await this.client.from("courses").insert({
      title: course.title,
      description: course.description,
      access_code: course.accessCode,
      thumbnail: course.thumbnail ?? null,
      enrollment_mode: course.enrollmentMode ?? "self",
      instructor_id: course.instructorId ?? null,
      is_published: course.isPublished ?? false,
      published_at: course.publishedAt?.toISOString() ?? null,
    }).select("*").single();
    const createdCourse = mapCourse(required(data, error)!);
    if (createdCourse.isPublished) await this.grantCourseToSubscribers(createdCourse.id);
    return createdCourse;
  }

  async createCourseDraftFromImport(payload: CourseImportPayload, instructorId: string): Promise<Course> {
    const { data, error } = await this.client.rpc("create_course_draft_from_import", {
      p_title: payload.title,
      p_description: payload.description,
      p_instructor_id: instructorId,
      p_modules: payload.modules,
    });
    if (error) throw new Error(error.message);
    if (typeof data !== "string") throw new Error("Course import did not return a course ID");
    const course = await this.getCourse(data);
    if (!course) throw new Error("Imported draft course was not found after creation");
    return course;
  }

  async appendCourseDraftFromImport(courseId: string, payload: CourseImportPayload): Promise<Course> {
    const { data, error } = await this.client.rpc("append_course_draft_from_import", {
      p_course_id: courseId,
      p_modules: payload.modules,
    });
    if (error) throw new Error(error.message);
    if (data !== courseId) throw new Error("Course import did not confirm the selected course");
    const course = await this.getCourse(courseId);
    if (!course) throw new Error("Updated draft course was not found after import");
    return course;
  }

  async updateCourse(id: string, update: Partial<InsertCourse>) {
    const payload: DatabaseRow = {};
    const fields: Array<[keyof InsertCourse, string]> = [
      ["title", "title"], ["description", "description"], ["accessCode", "access_code"],
      ["thumbnail", "thumbnail"], ["enrollmentMode", "enrollment_mode"], ["instructorId", "instructor_id"],
      ["isPublished", "is_published"], ["publishedAt", "published_at"],
    ];
    for (const [source, target] of fields) {
      if (update[source] !== undefined) {
        const value = update[source];
        payload[target] = value instanceof Date ? value.toISOString() : value;
      }
    }
    const { data, error } = await this.client.from("courses").update(payload).eq("id", id).select("*").maybeSingle();
    if (!data) return undefined;
    const updatedCourse = mapCourse(required(data, error)!);
    if (updatedCourse.isPublished) await this.grantCourseToSubscribers(updatedCourse.id);
    return updatedCourse;
  }

  private async grantCourseToSubscribers(courseId: string) {
    const [{ data: subscribers, error: subscriberError }, { data: existing, error: accessError }] = await Promise.all([
      this.client.from("profiles").select("id").eq("has_active_subscription", true),
      this.client.from("user_courses").select("user_id").eq("course_id", courseId),
    ]);
    if (subscriberError || accessError) throw new Error(subscriberError?.message || accessError?.message);
    const existingUsers = new Set((existing ?? []).map((item) => item.user_id));
    const missing = (subscribers ?? []).filter((subscriber) => !existingUsers.has(subscriber.id));
    if (!missing.length) return;
    const { error } = await this.client.from("user_courses").insert(missing.map((subscriber) => ({
      user_id: subscriber.id,
      course_id: courseId,
      access_source: "subscription",
    })));
    if (error) throw new Error(error.message);
  }

  async deleteCourse(id: string) {
    const { error } = await this.client.from("courses").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return true;
  }

  async deleteModule(id: string) {
    const module = await this.getModule(id);
    if (!module) return false;
    const { data: deleted, error } = await this.client.rpc("delete_public_module_tree", {
      p_course_id: module.courseId,
      p_module_id: id,
    });
    if (error) throw new Error(error.message);
    return deleted === true;
  }

  async getUserCourses(userId: string) {
    const { data, error } = await this.client.from("user_courses").select("*").eq("user_id", userId);
    return (required(data, error) ?? []).map(mapUserCourse);
  }

  async unlockCourse(data: InsertUserCourse) {
    const { data: row, error } = await this.client.from("user_courses").upsert({ user_id: data.userId, course_id: data.courseId }, { onConflict: "user_id,course_id" }).select("*").single();
    return mapUserCourse(required(row, error)!);
  }

  async isUserCourseUnlocked(userId: string, courseId: string) {
    const { data, error } = await this.client.from("user_courses").select("id").eq("user_id", userId).eq("course_id", courseId).maybeSingle();
    required(data, error);
    return !!data;
  }

  async removeEnrollment(userId: string, courseId: string) {
    const { error } = await this.client.from("user_courses").delete().eq("user_id", userId).eq("course_id", courseId);
    if (error) throw new Error(error.message);
    return true;
  }

  async getCourseEnrollments(courseId: string) {
    const { data, error } = await this.client
      .from("course_enrollments")
      .select("*")
      .eq("course_id", courseId)
      .order("enrolled_at", { ascending: true });
    return (required(data, error) ?? []).map(mapCourseEnrollment);
  }

  async getAllCourseEnrollments() {
    const { data, error } = await this.client.from("course_enrollments").select("*");
    return (required(data, error) ?? []).map(mapCourseEnrollment);
  }

  async enrollStudent(userId: string, courseId: string) {
    const { data, error } = await this.client
      .from("course_enrollments")
      .upsert({ user_id: userId, course_id: courseId }, { onConflict: "user_id,course_id" })
      .select("*")
      .single();
    return mapCourseEnrollment(required(data, error)!);
  }

  async isStudentEnrolled(userId: string, courseId: string) {
    const { data, error } = await this.client
      .from("course_enrollments")
      .select("id")
      .eq("user_id", userId)
      .eq("course_id", courseId)
      .maybeSingle();
    required(data, error);
    return !!data;
  }

  async removeCourseEnrollment(userId: string, courseId: string) {
    const { error } = await this.client
      .from("course_enrollments")
      .delete()
      .eq("user_id", userId)
      .eq("course_id", courseId);
    if (error) throw new Error(error.message);
    return true;
  }

  async resetUserProgress(userId: string, courseId?: string) {
    let moduleIds: string[] | undefined;
    if (courseId) moduleIds = (await this.getModulesByCourse(courseId)).map((module) => module.id);
    let completions = this.client.from("module_completions").delete().eq("user_id", userId);
    if (moduleIds?.length) completions = completions.in("module_id", moduleIds);
    const { error: completionError } = await completions;
    if (completionError) throw new Error(completionError.message);
    if (moduleIds?.length) {
      const { data: quizzes, error } = await this.client.from("quizzes").select("id").in("module_id", moduleIds);
      if (error) throw new Error(error.message);
      const { error: attemptError } = await this.client.from("quiz_attempts").delete().eq("user_id", userId).in("quiz_id", (quizzes ?? []).map((quiz) => quiz.id));
      if (attemptError) throw new Error(attemptError.message);
    } else {
      const { error } = await this.client.from("quiz_attempts").delete().eq("user_id", userId);
      if (error) throw new Error(error.message);
    }
  }

  async getModule(id: string) {
    const { data, error } = await this.client.from("modules").select("*").eq("id", id).maybeSingle();
    return data ? mapModule(required(data, error)!) : undefined;
  }

  async getModulesByCourse(courseId: string) {
    const { data, error } = await this.client.from("modules").select("*").eq("course_id", courseId).order("sort_order", { ascending: true });
    return (required(data, error) ?? []).map(mapModule);
  }

  async createModule(module: InsertModule) {
    const { data, error } = await this.client.from("modules").insert({
      course_id: module.courseId,
      title: module.title,
      sort_order: module.order,
      content: module.content,
      content_blocks: module.contentBlocks ?? null,
      video_url: module.videoUrls?.[0] ?? module.videoUrl ?? null,
      video_urls: module.videoUrls ?? (module.videoUrl ? [module.videoUrl] : []),
      image_url: module.imageUrl ?? null,
      image_alt: module.imageAlt ?? null,
      parent_module_id: module.parentModuleId ?? null,
      prerequisite_module_id: module.prerequisiteModuleId ?? null,
      duration_minutes: module.duration ?? 30,
    }).select("*").single();
    return mapModule(required(data, error)!);
  }

  async updateModule(id: string, update: Partial<InsertModule>) {
    const payload: DatabaseRow = {};
    const fields: Array<[keyof InsertModule, string]> = [
      ["courseId", "course_id"], ["title", "title"], ["order", "sort_order"], ["content", "content"],
      ["contentBlocks", "content_blocks"],
      ["videoUrl", "video_url"], ["videoUrls", "video_urls"], ["imageUrl", "image_url"], ["imageAlt", "image_alt"], ["parentModuleId", "parent_module_id"],
      ["prerequisiteModuleId", "prerequisite_module_id"], ["duration", "duration_minutes"],
    ];
    for (const [source, target] of fields) if (update[source] !== undefined) payload[target] = update[source];
    if (update.videoUrls !== undefined && update.videoUrl === undefined) {
      payload.video_url = update.videoUrls[0] ?? null;
    }
    const { data, error } = await this.client.from("modules").update(payload).eq("id", id).select("*").maybeSingle();
    return data ? mapModule(required(data, error)!) : undefined;
  }

  async getModuleCompletions(userId: string, courseId: string) {
    const modules = await this.getModulesByCourse(courseId);
    const { data, error } = await this.client.from("module_completions").select("*").eq("user_id", userId).in("module_id", modules.map((module) => module.id));
    return (required(data, error) ?? []).map(mapCompletion);
  }

  async getPassedQuizModuleIds(userId: string, courseId: string) {
    const modules = await this.getModulesByCourse(courseId);
    const moduleByQuiz = new Map<string, string>();
    const { data: quizzes, error: quizError } = await this.client.from("quizzes").select("id,module_id").in("module_id", modules.map((module) => module.id));
    if (quizError) throw new Error(quizError.message);
    for (const quiz of quizzes ?? []) moduleByQuiz.set(quiz.id, quiz.module_id);
    const { data: attempts, error } = await this.client.from("quiz_attempts").select("quiz_id").eq("user_id", userId).eq("passed", true).in("quiz_id", Array.from(moduleByQuiz.keys()));
    if (error) throw new Error(error.message);
    return new Set((attempts ?? []).map((attempt) => moduleByQuiz.get(attempt.quiz_id)).filter(Boolean) as string[]);
  }

  async markModuleComplete(data: InsertModuleCompletion) {
    const { data: row, error } = await this.client.from("module_completions").upsert({ user_id: data.userId, module_id: data.moduleId }, { onConflict: "user_id,module_id" }).select("*").single();
    return mapCompletion(required(row, error)!);
  }

  async isModuleCompleted(userId: string, moduleId: string) {
    const { data, error } = await this.client.from("module_completions").select("id").eq("user_id", userId).eq("module_id", moduleId).maybeSingle();
    required(data, error);
    return !!data;
  }

  async getQuiz(id: string) {
    const { data, error } = await this.client.from("quizzes").select("*").eq("id", id).maybeSingle();
    return data ? mapQuiz(required(data, error)!) : undefined;
  }

  async getQuizByModule(moduleId: string) {
    const { data, error } = await this.client.from("quizzes").select("*").eq("module_id", moduleId).maybeSingle();
    return data ? mapQuiz(required(data, error)!) : undefined;
  }

  async createQuiz(quiz: InsertQuiz) {
    const { data, error } = await this.client.from("quizzes").insert({ module_id: quiz.moduleId, title: quiz.title, questions: JSON.parse(quiz.questions), pass_score: quiz.passScore ?? 70 }).select("*").single();
    return mapQuiz(required(data, error)!);
  }

  async getAllQuizzes() {
    const { data, error } = await this.client.from("quizzes").select("*").order("created_at", { ascending: true });
    return (required(data, error) ?? []).map(mapQuiz);
  }

  async updateQuiz(id: string, update: Partial<InsertQuiz>) {
    const payload: DatabaseRow = {};
    if (update.moduleId !== undefined) payload.module_id = update.moduleId;
    if (update.title !== undefined) payload.title = update.title;
    if (update.questions !== undefined) payload.questions = JSON.parse(update.questions);
    if (update.passScore !== undefined) payload.pass_score = update.passScore;
    const { data, error } = await this.client.from("quizzes").update(payload).eq("id", id).select("*").maybeSingle();
    return data ? mapQuiz(required(data, error)!) : undefined;
  }

  async deleteQuiz(id: string) {
    const { error } = await this.client.from("quizzes").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return true;
  }

  async getCbtQuestions(filters: CbtQuestionFilters = {}) {
    let query = this.client.from("cbt_questions").select("*").order("updated_at", { ascending: false }).limit(500);
    if (filters.ids) query = query.in("id", filters.ids);
    if (filters.examType) query = query.eq("exam_type", filters.examType);
    if (filters.subject) query = query.ilike("subject", filters.subject);
    if (filters.examYear !== undefined) query = query.eq("exam_year", filters.examYear);
    if (filters.topic) query = query.eq("topic", filters.topic);
    if (filters.topics) query = query.in("topic", filters.topics);
    if (filters.requireTopic) query = query.not("topic", "is", null);
    if (filters.status) query = query.eq("status", filters.status);
    if (filters.createdBy) query = query.eq("created_by", filters.createdBy);
    const { data, error } = await query;
    return (required(data, error) ?? []).map(mapCbtQuestion);
  }

  async getCbtQuestion(id: string) {
    const { data, error } = await this.client.from("cbt_questions").select("*").eq("id", id).maybeSingle();
    return data ? mapCbtQuestion(required(data, error)!) : undefined;
  }

  async createCbtQuestions(questions: InsertCbtQuestion[]) {
    if (!questions.length) return [];
    const { data, error } = await this.client.from("cbt_questions").insert(questions.map((question) => ({
      subject: question.subject,
      exam_type: question.examType,
      exam_year: question.examYear,
      topic: question.topic,
      question: question.question,
      question_image_url: question.questionImageUrl ?? null,
      options: question.options,
      correct_answer: question.correctAnswer,
      explanation: question.explanation || null,
      explanation_image_url: question.explanationImageUrl ?? null,
      status: "draft",
      created_by: question.createdBy,
      updated_by: question.createdBy,
    }))).select("*");
    return (required(data, error) ?? []).map(mapCbtQuestion);
  }

  async updateCbtQuestion(id: string, update: Partial<CbtQuestion>) {
    const payload: DatabaseRow = {};
    const fields: Array<[keyof CbtQuestion, string]> = [
      ["examType", "exam_type"], ["subject", "subject"], ["examYear", "exam_year"], ["topic", "topic"], ["question", "question"],
      ["questionImageUrl", "question_image_url"], ["options", "options"],
      ["correctAnswer", "correct_answer"], ["explanation", "explanation"],
      ["explanationImageUrl", "explanation_image_url"], ["status", "status"],
      ["updatedBy", "updated_by"], ["publishedBy", "published_by"],
      ["publishedAt", "published_at"], ["archivedAt", "archived_at"],
    ];
    for (const [source, target] of fields) {
      if (update[source] !== undefined) {
        const value = update[source];
        payload[target] = value instanceof Date ? value.toISOString() : value;
      }
    }
    payload.updated_at = new Date().toISOString();
    const { data, error } = await this.client.from("cbt_questions").update(payload).eq("id", id).select("*").maybeSingle();
    return data ? mapCbtQuestion(required(data, error)!) : undefined;
  }

  async bulkClassifyCbtQuestions(
    ids: string[],
    examType: CbtExamType,
    topic: string,
    updatedBy: string,
    createdBy?: string,
  ) {
    let query = this.client
      .from("cbt_questions")
      .update({
        exam_type: examType,
        topic,
        status: "draft",
        published_by: null,
        published_at: null,
        updated_by: updatedBy,
        updated_at: new Date().toISOString(),
      })
      .in("id", ids);
    if (createdBy) query = query.eq("created_by", createdBy);
    const { data, error } = await query.select("id");
    if (error) throw new Error(error.message);
    return data?.length ?? 0;
  }

  async getCbtQuestionCatalog(): Promise<CbtQuestionCatalogEntry[]> {
    const grouped = new Map<string, CbtQuestionCatalogEntry>();
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await this.client
        .from("cbt_questions")
        .select("exam_type, subject, exam_year, topic")
        .not("exam_type", "is", null)
        .not("topic", "is", null)
        .eq("status", "published")
        .order("subject")
        .order("exam_year")
        .order("id")
        .range(offset, offset + pageSize - 1);
      const rows = required(data, error) ?? [];
      for (const row of rows) {
        if (row.exam_type !== "jamb" && row.exam_type !== "waec") continue;
        const key = `${row.exam_type}\u0000${String(row.subject).toLowerCase()}\u0000${row.exam_year}\u0000${String(row.topic)}`;
        const existing = grouped.get(key);
        if (existing) existing.count += 1;
        else grouped.set(key, {
          examType: row.exam_type,
          subject: row.subject,
          examYear: row.exam_year,
          topic: row.topic,
          count: 1,
        });
      }
      if (rows.length < pageSize) break;
    }
    return Array.from(grouped.values()).sort((a, b) =>
      a.examType.localeCompare(b.examType)
      || a.subject.localeCompare(b.subject)
      || b.examYear - a.examYear
      || a.topic.localeCompare(b.topic),
    );
  }

  async createCbtAttempt(attempt: InsertCbtAttempt): Promise<CbtAttempt> {
    const { data, error } = await this.client.from("cbt_attempts").insert({
      user_id: attempt.userId,
      exam_type: attempt.examType,
      mode: attempt.mode,
      selections: attempt.selections,
      duration_minutes: attempt.durationMinutes,
      question_snapshot: attempt.questions,
      status: attempt.status,
      started_at: attempt.startedAt.toISOString(),
      expires_at: attempt.expiresAt.toISOString(),
    }).select("*").single();
    return mapCbtAttempt(required(data, error)!);
  }

  async countCbtAttemptsSince(userId: string, since: Date): Promise<number> {
    const { count, error } = await this.client
      .from("cbt_attempts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", since.toISOString());
    if (error) throw new Error(error.message);
    return count ?? 0;
  }

  async getCbtAttempt(id: string): Promise<CbtAttempt | undefined> {
    const { data, error } = await this.client.from("cbt_attempts").select("*").eq("id", id).maybeSingle();
    const row = required(data, error);
    if (!row) return undefined;
    const { data: answerRows, error: answersError } = await this.client
      .from("cbt_attempt_answers")
      .select("question_id, selected_option")
      .eq("attempt_id", id);
    const answers: Record<string, number> = {};
    for (const answer of required(answerRows, answersError) ?? []) {
      answers[answer.question_id] = answer.selected_option;
    }
    return mapCbtAttempt(row, answers);
  }

  async getActiveCbtAttempt(userId: string): Promise<CbtAttempt | undefined> {
    const { data, error } = await this.client
      .from("cbt_attempts")
      .select("id")
      .eq("user_id", userId)
      .eq("status", "in_progress")
      .maybeSingle();
    const row = required(data, error);
    return row ? this.getCbtAttempt(row.id) : undefined;
  }

  async getCbtAttemptsForUser(userId: string): Promise<CbtAttempt[]> {
    const { data, error } = await this.client
      .from("cbt_attempts")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20);
    return (required(data, error) ?? []).map((row) => mapCbtAttempt(row));
  }

  async saveCbtAttemptAnswer(
    attemptId: string,
    userId: string,
    questionId: string,
    selectedOption: number | null,
  ): Promise<boolean> {
    const { data, error } = await this.client
      .from("cbt_attempts")
      .select("user_id, status, expires_at, question_snapshot")
      .eq("id", attemptId)
      .maybeSingle();
    const attempt = required(data, error);
    if (
      !attempt
      || attempt.user_id !== userId
      || attempt.status !== "in_progress"
      || new Date(attempt.expires_at).getTime() <= Date.now()
      || !Array.isArray(attempt.question_snapshot)
      || !attempt.question_snapshot.some((question: DatabaseRow) => question.id === questionId)
    ) return false;

    if (selectedOption === null) {
      const { error } = await this.client
        .from("cbt_attempt_answers")
        .delete()
        .eq("attempt_id", attemptId)
        .eq("question_id", questionId);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await this.client.from("cbt_attempt_answers").upsert({
        attempt_id: attemptId,
        question_id: questionId,
        selected_option: selectedOption,
        answered_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
    }
    return true;
  }

  async finishCbtAttempt(
    id: string,
    update: Pick<CbtAttempt, "status" | "score" | "submittedAt">,
  ): Promise<CbtAttempt | undefined> {
    const payload: DatabaseRow = {};
    payload.status = update.status;
    payload.score = update.score;
    payload.submitted_at = update.submittedAt?.toISOString() ?? null;
    const { data, error } = await this.client
      .from("cbt_attempts")
      .update(payload)
      .eq("id", id)
      .eq("status", "in_progress")
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.getCbtAttempt(id) : undefined;
  }

  async getEventsForStaff(filters: EventFilters = {}): Promise<EventRecord[]> {
    let query = this.client.from("events").select(eventSelect).order("updated_at", { ascending: false });
    if (filters.authorId) query = query.eq("author_id", filters.authorId);
    const { data, error } = await query;
    return (required(data, error) ?? []).map((row) => mapEvent(row));
  }

  async getEventsForStudent(studentId: string): Promise<EventRecord[]> {
    const { data, error } = await this.client
      .from("events")
      .select(eventSelect)
      .in("status", ["published", "cancelled"])
      .order("starts_at", { ascending: true });
    return (required(data, error) ?? []).map((row) => mapEvent(row, studentId));
  }

  async getEvent(id: string, studentId?: string): Promise<EventRecord | undefined> {
    const { data, error } = await this.client.from("events").select(eventSelect).eq("id", id).maybeSingle();
    return data ? mapEvent(required(data, error)!, studentId) : undefined;
  }

  async createEvent(input: EventInput, authorId: string): Promise<EventRecord> {
    const { data, error } = await this.client.from("events").insert({
      title: input.title,
      description: input.description,
      starts_at: input.startsAt.toISOString(),
      ends_at: input.endsAt.toISOString(),
      timezone: input.timezone,
      location: input.location || null,
      meeting_url: input.meetingUrl || null,
      status: "draft",
      revision: 0,
      author_id: authorId,
    }).select(eventSelect).single();
    return mapEvent(required(data, error)!);
  }

  async updateEvent(
    id: string,
    update: Partial<EventInput> & { status?: "draft" | "published" | "cancelled"; revision?: number; publishedAt?: Date | null },
  ): Promise<EventRecord | undefined> {
    const payload: DatabaseRow = { updated_at: new Date().toISOString() };
    const fields: Array<[keyof EventInput, string]> = [
      ["title", "title"], ["description", "description"], ["startsAt", "starts_at"],
      ["endsAt", "ends_at"], ["timezone", "timezone"], ["location", "location"],
      ["meetingUrl", "meeting_url"],
    ];
    for (const [source, target] of fields) {
      if (update[source] !== undefined) {
        const value = update[source];
        payload[target] = value instanceof Date ? value.toISOString() : value || null;
      }
    }
    if (update.status !== undefined) payload.status = update.status;
    if (update.revision !== undefined) payload.revision = update.revision;
    if (update.publishedAt !== undefined) payload.published_at = update.publishedAt?.toISOString() ?? null;
    const { data, error } = await this.client.from("events").update(payload).eq("id", id).select(eventSelect).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapEvent(data) : undefined;
  }

  async deleteEvent(id: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("events")
      .delete()
      .eq("id", id)
      .eq("status", "draft")
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return !!data;
  }

  async setEventRsvp(eventId: string, studentId: string, status: EventRsvpStatus): Promise<EventRsvp> {
    const { data, error } = await this.client.from("event_rsvps").upsert({
      event_id: eventId,
      student_id: studentId,
      status,
      updated_at: new Date().toISOString(),
    }).select("*").single();
    if (error) throw new Error(error.message);
    return {
      eventId: data.event_id,
      studentId: data.student_id,
      status: data.status,
      updatedAt: new Date(data.updated_at),
    };
  }

  async getEventNotifications(studentId: string): Promise<EventNotification[]> {
    const { data, error } = await this.client
      .from("event_notifications")
      .select("id, event_id, revision, created_at, read_at, events!event_notifications_event_id_fkey(title, starts_at, status)")
      .eq("student_id", studentId)
      .order("created_at", { ascending: false })
      .limit(30);
    return (required(data, error) ?? []).map((row) => {
      const event = Array.isArray(row.events) ? row.events[0] : row.events;
      if (!event) throw new Error("Event notification has no associated event");
      return {
        id: row.id,
        eventId: row.event_id,
        revision: row.revision,
        title: event.title,
        startsAt: new Date(event.starts_at),
        status: event.status,
        createdAt: new Date(row.created_at),
        readAt: row.read_at ? new Date(row.read_at) : null,
      };
    });
  }

  async markEventNotificationRead(notificationId: string, studentId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("event_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", notificationId)
      .eq("student_id", studentId)
      .is("read_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return !!data;
  }

  async getOrCreateCourseConversation(course: Course, studentId: string): Promise<CourseConversationSummary> {
    const { data: inserted, error } = await this.client
      .from("course_conversations")
      .upsert({ course_id: course.id, student_id: studentId }, { onConflict: "course_id,student_id", ignoreDuplicates: true })
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    let conversationId = inserted?.id;
    if (!conversationId) {
      const { data, error: lookupError } = await this.client
        .from("course_conversations")
        .select("id")
        .eq("course_id", course.id)
        .eq("student_id", studentId)
        .single();
      if (lookupError) throw new Error(lookupError.message);
      if (!data || !("id" in data) || typeof data.id !== "string") {
        throw new Error("Course conversation could not be found");
      }
      conversationId = data.id;
    }
    const summary = await this.getCourseConversation(conversationId, studentId);
    if (!summary) throw new Error("Course conversation could not be loaded");
    return summary;
  }

  async getCourseConversation(id: string, userId: string): Promise<CourseConversationSummary | undefined> {
    const { data, error } = await this.client
      .from("course_conversations")
      .select(courseConversationSelect)
      .eq("id", id)
      .maybeSingle();
    if (!data) return undefined;
    const row = required(data, error)!;
    const unreadCounts = await this.getCourseUnreadCounts([id], userId);
    return mapCourseConversation(row, unreadCounts.get(id) ?? 0);
  }

  async getCourseConversationsForUser(userId: string): Promise<CourseConversationSummary[]> {
    const [studentResult, instructorResult] = await Promise.all([
      this.client.from("course_conversations").select(courseConversationSelect).eq("student_id", userId).returns<DatabaseRow[]>(),
      this.client.from("course_conversations").select(courseConversationSelect).eq("course.instructor_id", userId).returns<DatabaseRow[]>(),
    ]);
    const rows = new Map<string, DatabaseRow>();
    for (const result of [studentResult, instructorResult]) {
      for (const row of required(result.data, result.error) ?? []) rows.set(row.id, row);
    }
    const unreadCounts = await this.getCourseUnreadCounts(Array.from(rows.keys()), userId);
    return Array.from(rows.values())
      .map((row) => mapCourseConversation(row, unreadCounts.get(row.id) ?? 0))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  private async getCourseUnreadCounts(conversationIds: string[], userId: string): Promise<Map<string, number>> {
    if (conversationIds.length === 0) return new Map();
    const { data, error } = await this.client
      .from("course_messages")
      .select("conversation_id")
      .in("conversation_id", conversationIds)
      .neq("sender_id", userId)
      .is("read_at", null);
    const counts = new Map<string, number>();
    for (const row of required(data, error) ?? []) {
      counts.set(row.conversation_id, (counts.get(row.conversation_id) ?? 0) + 1);
    }
    return counts;
  }

  async getCourseMessages(conversationId: string, limit = 100): Promise<CourseMessage[]> {
    const { data, error } = await this.client
      .from("course_messages")
      .select("id, conversation_id, sender_id, body, created_at, read_at, sender:profiles!course_messages_sender_id_fkey(full_name)")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(limit);
    return (required(data, error) ?? []).map(mapCourseMessage).reverse();
  }

  async createCourseMessage(conversationId: string, senderId: string, body: string): Promise<CourseMessage> {
    const { data, error } = await this.client
      .from("course_messages")
      .insert({ conversation_id: conversationId, sender_id: senderId, body })
      .select("id, conversation_id, sender_id, body, created_at, read_at, sender:profiles!course_messages_sender_id_fkey(full_name)")
      .single();
    return mapCourseMessage(required(data, error)!);
  }

  async markCourseMessagesRead(conversationId: string, readerId: string): Promise<void> {
    const { error } = await this.client
      .from("course_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("conversation_id", conversationId)
      .neq("sender_id", readerId)
      .is("read_at", null);
    if (error) throw new Error(error.message);
  }

  async getQuizAttempts(userId: string, quizId: string) {
    const { data, error } = await this.client.from("quiz_attempts").select("*").eq("user_id", userId).eq("quiz_id", quizId).order("attempted_at", { ascending: false });
    return (required(data, error) ?? []).map(mapAttempt);
  }

  async getQuizAttemptsForQuizzes(quizIds: string[]) {
    if (quizIds.length === 0) return [];
    const { data, error } = await this.client
      .from("quiz_attempts")
      .select("*")
      .in("quiz_id", quizIds);
    return (required(data, error) ?? []).map(mapAttempt);
  }

  async createQuizAttempt(attempt: InsertQuizAttempt) {
    const { data, error } = await this.client.from("quiz_attempts").insert({ user_id: attempt.userId, quiz_id: attempt.quizId, score: attempt.score, total_questions: attempt.totalQuestions, passed: attempt.passed ?? false }).select("*").single();
    return mapAttempt(required(data, error)!);
  }

  async getAllQuizAttempts() {
    const { data, error } = await this.client.from("quiz_attempts").select("*");
    return (required(data, error) ?? []).map(mapAttempt);
  }

  async getProject(id: string) {
    const { data, error } = await this.client.from("projects").select("*").eq("id", id).maybeSingle();
    return data ? mapProject(required(data, error)!) : undefined;
  }

  async getUserProjects(userId: string) {
    const { data, error } = await this.client.from("projects").select("*").eq("user_id", userId).order("submitted_at", { ascending: false });
    return (required(data, error) ?? []).map(mapProject);
  }

  async createProject(project: InsertProject) {
    const { data, error } = await this.client.from("projects").insert({ user_id: project.userId, course_id: project.courseId, title: project.title, link: project.link, description: project.description, status: project.status ?? "pending" }).select("*").single();
    return mapProject(required(data, error)!);
  }

  async createPartnershipInterest(input: PartnershipInterestInput) {
    const payload: DatabaseRow = {
      school_name: input.schoolName,
      school_address: input.schoolAddress,
      city_or_lga: input.cityOrLga,
      state: input.state,
      school_type: input.schoolType,
      website_or_social_page: input.websiteOrSocialPage,
      contact_name: input.contactName,
      contact_position: input.contactPosition,
      phone_number: input.phoneNumber,
      email_address: input.emailAddress,
      preferred_communication: input.preferredCommunication,
      student_count: input.studentCount,
      classes_available: input.classesAvailable,
      uses_digital_learning: input.usesDigitalLearning,
      digital_learning_details: input.digitalLearningDetails,
      areas_of_interest: input.areasOfInterest,
      other_interest: input.otherInterest,
      challenges_and_needs: input.challengesAndNeeds,
      partnership_arrangement: input.partnershipArrangement,
      partnership_value: input.partnershipValue,
      orientation_interest: input.orientationInterest,
      follow_up_period: input.followUpPeriod,
      additional_comments: input.additionalComments,
      acknowledged: input.acknowledged,
    };
    const { error } = await this.client.from("partnership_interests").insert(payload);
    if (error) throw new Error(error.message);
  }

  async getPartnershipInterests(): Promise<PartnershipInterest[]> {
    const { data, error } = await this.client
      .from("partnership_interests")
      .select("*")
      .order("submitted_at", { ascending: false });
    return (required(data, error) ?? []).map((row: DatabaseRow) => ({
      id: row.id,
      schoolName: row.school_name,
      schoolAddress: row.school_address,
      cityOrLga: row.city_or_lga,
      state: row.state,
      schoolType: row.school_type,
      websiteOrSocialPage: row.website_or_social_page,
      contactName: row.contact_name,
      contactPosition: row.contact_position,
      phoneNumber: row.phone_number,
      emailAddress: row.email_address,
      preferredCommunication: row.preferred_communication,
      studentCount: row.student_count,
      classesAvailable: row.classes_available,
      usesDigitalLearning: row.uses_digital_learning,
      digitalLearningDetails: row.digital_learning_details,
      areasOfInterest: row.areas_of_interest,
      otherInterest: row.other_interest,
      challengesAndNeeds: row.challenges_and_needs,
      partnershipArrangement: row.partnership_arrangement,
      partnershipValue: row.partnership_value,
      orientationInterest: row.orientation_interest,
      followUpPeriod: row.follow_up_period,
      additionalComments: row.additional_comments,
      acknowledged: row.acknowledged,
      submittedAt: new Date(row.submitted_at),
      reviewStatus: row.review_status,
      reviewedAt: row.reviewed_at ? new Date(row.reviewed_at) : null,
      reviewedBy: row.reviewed_by ?? null,
      schoolId: row.school_id ?? null,
    }));
  }

  async approveSchoolPartnership(interestId: string, reviewerId: string): Promise<School> {
    const { data, error } = await this.client.rpc("approve_school_partnership", {
      p_interest_id: interestId,
      p_reviewer_id: reviewerId,
    });
    return mapSchool(required(data, error)!);
  }

  async getUserSchools(userId: string): Promise<SchoolWorkspace[]> {
    const { data, error } = await this.client
      .from("school_memberships")
      .select("role, joined_at, schools!inner(id, name, city_or_lga, state, partnership_tier, status)")
      .eq("user_id", userId)
      .eq("status", "active")
      .order("joined_at", { ascending: false });
    return (required(data, error) ?? []).map((row: DatabaseRow) => {
      const school = Array.isArray(row.schools) ? row.schools[0] : row.schools;
      return {
        id: school.id,
        name: school.name,
        cityOrLga: school.city_or_lga,
        state: school.state,
        partnershipTier: school.partnership_tier,
        status: school.status,
        role: row.role,
        joinedAt: new Date(row.joined_at),
      };
    });
  }

  async getSchoolMembership(schoolId: string, userId: string): Promise<SchoolMembership | undefined> {
    const { data, error } = await this.client
      .from("school_memberships")
      .select("*")
      .eq("school_id", schoolId)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();
    return data ? mapSchoolMembership(required(data, error)!) : undefined;
  }

  async getActiveSchoolEntitlement(
    schoolId: string,
    now = new Date(),
  ): Promise<SchoolPartnershipEntitlement | undefined> {
    const { data, error } = await this.client
      .from("school_partnership_entitlements")
      .select("*")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .lte("starts_at", now.toISOString())
      .gt("ends_at", now.toISOString())
      .order("starts_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const row = required(data, error);
    return row ? mapSchoolEntitlement(row) : undefined;
  }

  async grantSchoolEntitlement(
    schoolId: string,
    actorId: string,
    grant: SchoolEntitlementGrant,
  ): Promise<SchoolPartnershipEntitlement> {
    const { data, error } = await this.client.rpc("create_school_partnership_entitlement", {
      p_school_id: schoolId,
      p_actor_id: actorId,
      p_plan: grant.plan,
      p_starts_at: grant.startsAt.toISOString(),
      p_ends_at: grant.endsAt.toISOString(),
      p_student_addon_blocks: grant.studentAddonBlocks,
      p_reason: grant.reason,
    });
    const row = required(data, error);
    if (!row) throw new Error("School entitlement could not be created");
    return mapSchoolEntitlement(row);
  }

  async getSchoolSeatAssignments(schoolId: string): Promise<SchoolSeatAssignment[]> {
    const { data, error } = await this.client
      .from("school_seat_assignments")
      .select("*")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .order("granted_at", { ascending: true });
    return (required(data, error) ?? []).map(mapSchoolSeatAssignment);
  }

  async grantSchoolSeat(
    schoolId: string,
    actorId: string,
    userId: string,
    role: SchoolSeatRole,
  ): Promise<SchoolSeatAssignment> {
    const { data, error } = await this.client.rpc("grant_school_seat", {
      p_school_id: schoolId,
      p_actor_id: actorId,
      p_user_id: userId,
      p_role: role,
    });
    const row = required(data, error);
    if (!row) throw new Error("School seat could not be assigned");
    return mapSchoolSeatAssignment(row);
  }

  async revokeSchoolSeat(
    schoolId: string,
    actorId: string,
    userId: string,
    role: SchoolSeatRole,
  ): Promise<boolean> {
    const { data, error } = await this.client.rpc("revoke_school_seat", {
      p_school_id: schoolId,
      p_actor_id: actorId,
      p_user_id: userId,
      p_role: role,
    });
    if (error) throw new Error(error.message);
    return data === true;
  }

  async getSchoolMembers(schoolId: string): Promise<SchoolMemberSummary[]> {
    const { data, error } = await this.client
      .from("school_memberships")
      .select("user_id, role, status, joined_at, profiles!school_memberships_user_id_fkey(email, full_name)")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .order("joined_at", { ascending: true });
    return (required(data, error) ?? []).map((row: DatabaseRow) => {
      const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
      return {
        userId: row.user_id,
        email: profile.email,
        fullName: profile.full_name,
        role: row.role,
        status: row.status,
        joinedAt: new Date(row.joined_at),
      };
    });
  }

  async createSchoolJoinCode(
    schoolId: string,
    createdBy: string,
    codeHash: string,
    expiresAt: Date,
  ): Promise<string> {
    const { error: revokeError } = await this.client
      .from("school_join_codes")
      .update({ revoked_at: new Date().toISOString() })
      .eq("school_id", schoolId)
      .is("revoked_at", null);
    if (revokeError) throw new Error(revokeError.message);

    const { data, error } = await this.client
      .from("school_join_codes")
      .insert({
        school_id: schoolId,
        code_hash: codeHash,
        created_by: createdBy,
        expires_at: expiresAt.toISOString(),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return data.id;
  }

  async joinSchoolWithCode(codeHash: string, userId: string): Promise<SchoolMembership> {
    const { data, error } = await this.client.rpc("join_school_with_code", {
      p_code_hash: codeHash,
      p_user_id: userId,
    });
    const result = required(data, error)!;
    return mapSchoolMembership(result.membership);
  }

  async createSchoolInvitation(
    schoolId: string,
    email: string,
    role: SchoolMembershipRole,
    invitedBy: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void> {
    const { error } = await this.client.from("school_invitations").insert({
      school_id: schoolId,
      email: email.trim().toLowerCase(),
      role,
      token_hash: tokenHash,
      invited_by: invitedBy,
      expires_at: expiresAt.toISOString(),
    });
    if (error) throw new Error(error.message);
  }

  async acceptSchoolInvitation(tokenHash: string, userId: string): Promise<SchoolMembership> {
    const { data, error } = await this.client.rpc("accept_school_invitation", {
      p_token_hash: tokenHash,
      p_user_id: userId,
    });
    const result = required(data, error)!;
    return mapSchoolMembership(result.membership);
  }

  async leaveSchool(schoolId: string, userId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("school_memberships")
      .update({ status: "left" })
      .eq("school_id", schoolId)
      .eq("user_id", userId)
      .eq("status", "active")
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return !!data;
  }

  async removeSchoolMember(schoolId: string, userId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("school_memberships")
      .update({ status: "removed" })
      .eq("school_id", schoolId)
      .eq("user_id", userId)
      .eq("status", "active")
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return !!data;
  }

  async getSchoolPerformanceConsent(
    schoolId: string,
    userId: string,
  ): Promise<SchoolPerformanceConsentStatus> {
    const { data, error } = await this.client
      .from("school_performance_consents")
      .select("consented_at")
      .eq("school_id", schoolId)
      .eq("user_id", userId)
      .is("revoked_at", null)
      .maybeSingle();
    const row = required(data, error);
    return {
      consented: !!row,
      consentedAt: row ? new Date(row.consented_at) : null,
    };
  }

  async grantSchoolPerformanceConsent(
    schoolId: string,
    userId: string,
    consentVersion: string,
  ): Promise<SchoolPerformanceConsentStatus> {
    const { data, error } = await this.client.rpc("grant_school_performance_consent", {
      p_school_id: schoolId,
      p_user_id: userId,
      p_consent_version: consentVersion,
    });
    const result = required(data, error);
    const row = Array.isArray(result) ? result[0] : result;
    if (!row || typeof row.consented_at !== "string") {
      throw new Error("School performance consent could not be recorded");
    }
    return { consented: true, consentedAt: new Date(row.consented_at) };
  }

  async revokeSchoolPerformanceConsent(
    schoolId: string,
    userId: string,
  ): Promise<SchoolPerformanceConsentStatus> {
    const { error } = await this.client
      .from("school_performance_consents")
      .update({ revoked_at: new Date().toISOString() })
      .eq("school_id", schoolId)
      .eq("user_id", userId)
      .is("revoked_at", null);
    if (error) throw new Error(error.message);
    return { consented: false, consentedAt: null };
  }

  async getSchoolPerformanceReport(
    schoolId: string,
    requesterId: string,
    page = 0,
  ): Promise<SchoolPerformanceReport> {
    if (!(await this.getActiveSchoolEntitlement(schoolId))) {
      throw new Error("An active school subscription is required to view school performance");
    }
    const requesterMembership = await this.getSchoolMembership(schoolId, requesterId);
    if (requesterMembership?.role !== "school_admin") {
      throw new Error("School administrator access required");
    }

    const { data: membershipRows, error: membershipsError } = await this.client
      .from("school_memberships")
      .select("user_id, profiles!school_memberships_user_id_fkey(full_name)")
      .eq("school_id", schoolId)
      .eq("role", "student")
      .eq("status", "active")
      .order("joined_at", { ascending: true })
      .returns<DatabaseRow[]>();
    const memberships = required(membershipRows, membershipsError) ?? [];
    if (memberships.length === 0) return { students: [], page, hasMore: false };

    const userIds = memberships.map((row) => row.user_id as string);
    const { data: consentRows, error: consentsError } = await this.client
      .from("school_performance_consents")
      .select("user_id, consented_at")
      .eq("school_id", schoolId)
      .is("revoked_at", null)
      .in("user_id", userIds)
      .returns<DatabaseRow[]>();
    const consents = required(consentRows, consentsError) ?? [];
    const consentByUserId = new Map(
      consents.map((row) => [row.user_id as string, new Date(row.consented_at)]),
    );
    const students: SchoolStudentPerformance[] = memberships.map((row) => {
      const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
      return {
        userId: row.user_id,
        fullName: profile?.full_name ?? "Student",
        consentedAt: consentByUserId.get(row.user_id) ?? null,
        quizAttempts: [],
        cbtAttempts: [],
        projectSubmissions: [],
      };
    });
    const consentedUserIds = students
      .filter((student) => student.consentedAt)
      .map((student) => student.userId);
    if (consentedUserIds.length === 0) {
      return { students: students.sort((a, b) => a.fullName.localeCompare(b.fullName)), page, hasMore: false };
    }

    const offset = page * SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE;
    const pageEnd = offset + SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE;
    const [quizAttemptsResult, cbtAttemptsResult, projectsResult] = await Promise.all([
      this.client
        .from("quiz_attempts")
        .select("id, user_id, quiz_id, score, total_questions, passed, attempted_at")
        .in("user_id", consentedUserIds)
        .order("attempted_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, pageEnd)
        .returns<DatabaseRow[]>(),
      this.client
        .from("cbt_attempts")
        .select("id, user_id, exam_type, mode, selections, status, score, started_at, submitted_at")
        .in("user_id", consentedUserIds)
        .in("status", ["submitted", "expired"])
        .not("score", "is", null)
        .order("started_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, pageEnd)
        .returns<DatabaseRow[]>(),
      this.client
        .from("projects")
        .select("id, user_id, course_id, title, status, submitted_at")
        .in("user_id", consentedUserIds)
        .order("submitted_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, pageEnd)
        .returns<DatabaseRow[]>(),
    ]);
    const quizAttemptPage = required(quizAttemptsResult.data, quizAttemptsResult.error) ?? [];
    const cbtAttemptPage = required(cbtAttemptsResult.data, cbtAttemptsResult.error) ?? [];
    const projectPage = required(projectsResult.data, projectsResult.error) ?? [];
    const hasMore = [
      quizAttemptPage.length,
      cbtAttemptPage.length,
      projectPage.length,
    ].some((length) => length > SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE);
    const quizAttemptRows = quizAttemptPage.slice(0, SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE);
    const cbtAttemptRows = cbtAttemptPage.slice(0, SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE);
    const projectRows = projectPage.slice(0, SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE);

    const quizIds = Array.from(new Set(quizAttemptRows.map((row) => row.quiz_id as string)));
    const { data: quizRows, error: quizzesError } = quizIds.length
      ? await this.client.from("quizzes").select("id, module_id, title").in("id", quizIds).returns<DatabaseRow[]>()
      : { data: [], error: null };
    const quizzes = required(quizRows, quizzesError) ?? [];
    const moduleIds = Array.from(new Set(quizzes.map((row) => row.module_id as string)));
    const { data: moduleRows, error: modulesError } = moduleIds.length
      ? await this.client.from("modules").select("id, course_id, title").in("id", moduleIds).returns<DatabaseRow[]>()
      : { data: [], error: null };
    const modules = required(moduleRows, modulesError) ?? [];
    const courseIds = Array.from(new Set([
      ...modules.map((row) => row.course_id as string),
      ...projectRows.map((row) => row.course_id as string),
    ]));
    const { data: courseRows, error: coursesError } = courseIds.length
      ? await this.client.from("courses").select("id, title").in("id", courseIds).returns<DatabaseRow[]>()
      : { data: [], error: null };
    const courses = required(courseRows, coursesError) ?? [];

    const studentById = new Map(students.map((student) => [student.userId, student]));
    const quizById = new Map(quizzes.map((quiz) => [quiz.id as string, quiz]));
    const moduleById = new Map(modules.map((module) => [module.id as string, module]));
    const courseById = new Map(courses.map((course) => [course.id as string, course]));

    for (const row of quizAttemptRows) {
      const quiz = quizById.get(row.quiz_id);
      const module = quiz ? moduleById.get(quiz.module_id) : undefined;
      const course = module ? courseById.get(module.course_id) : undefined;
      const student = studentById.get(row.user_id);
      if (!quiz || !module || !course || !student) continue;
      student.quizAttempts.push({
        id: row.id,
        quizTitle: quiz.title,
        moduleTitle: module.title,
        courseTitle: course.title,
        score: row.score,
        totalQuestions: row.total_questions,
        passed: row.passed,
        attemptedAt: new Date(row.attempted_at),
      });
    }

    for (const row of cbtAttemptRows) {
      const student = studentById.get(row.user_id);
      if (!student || typeof row.score !== "number") continue;
      const selections = Array.isArray(row.selections) ? row.selections : [];
      student.cbtAttempts.push({
        id: row.id,
        examType: row.exam_type ?? null,
        mode: row.mode,
        status: row.status,
        score: row.score,
        totalQuestions: selections.reduce(
          (total: number, selection: DatabaseRow) => total + (Number(selection.questionCount) || 0),
          0,
        ),
        startedAt: new Date(row.started_at),
        submittedAt: row.submitted_at ? new Date(row.submitted_at) : null,
      });
    }

    for (const row of projectRows) {
      const student = studentById.get(row.user_id);
      const course = courseById.get(row.course_id);
      if (!student || !course) continue;
      student.projectSubmissions.push({
        id: row.id,
        title: row.title,
        courseTitle: course.title,
        status: row.status,
        submittedAt: new Date(row.submitted_at),
      });
    }

    const { data: currentConsentRows, error: currentConsentsError } = await this.client
      .from("school_performance_consents")
      .select("user_id")
      .eq("school_id", schoolId)
      .is("revoked_at", null)
      .in("user_id", consentedUserIds)
      .returns<DatabaseRow[]>();
    const currentConsentUserIds = new Set(
      (required(currentConsentRows, currentConsentsError) ?? []).map((row) => row.user_id as string),
    );
    for (const student of students) {
      if (student.consentedAt && !currentConsentUserIds.has(student.userId)) {
        student.consentedAt = null;
        student.quizAttempts = [];
        student.cbtAttempts = [];
        student.projectSubmissions = [];
      }
    }

    return { students: students.sort((a, b) => a.fullName.localeCompare(b.fullName)), page, hasMore };
  }

  async createOrganizationPartnershipInterest(input: OrganizationPartnershipInterestInput) {
    const { error } = await this.client.from("organization_partnership_interests").insert({
      organization_name: input.organizationName,
      organization_type: input.organizationType,
      contact_name: input.contactName,
      contact_role: input.contactRole,
      email_address: input.emailAddress,
      phone_number: input.phoneNumber,
      website_or_social_page: input.websiteOrSocialPage,
      location: input.location,
      areas_of_interest: input.areasOfInterest,
      other_interest: input.otherInterest,
      partnership_proposal: input.partnershipProposal,
      partnership_arrangement: input.partnershipArrangement,
      additional_comments: input.additionalComments,
      acknowledged: input.acknowledged,
    });
    if (error) throw new Error(error.message);
  }

  async getOrganizationPartnershipInterests(): Promise<OrganizationPartnershipInterest[]> {
    const { data, error } = await this.client
      .from("organization_partnership_interests")
      .select("*")
      .order("submitted_at", { ascending: false });
    return (required(data, error) ?? []).map((row: DatabaseRow) => ({
      id: row.id,
      organizationName: row.organization_name,
      organizationType: row.organization_type,
      contactName: row.contact_name,
      contactRole: row.contact_role,
      emailAddress: row.email_address,
      phoneNumber: row.phone_number,
      websiteOrSocialPage: row.website_or_social_page,
      location: row.location,
      areasOfInterest: row.areas_of_interest,
      otherInterest: row.other_interest,
      partnershipProposal: row.partnership_proposal,
      partnershipArrangement: row.partnership_arrangement,
      additionalComments: row.additional_comments,
      acknowledged: row.acknowledged,
      submittedAt: new Date(row.submitted_at),
    }));
  }
}
