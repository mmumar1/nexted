import { sql } from "drizzle-orm";
import { pgTable, text, varchar, boolean, integer, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { isNigerianLga, isNigerianState } from "./nigeria-locations.js";
import type { SchoolPlanId } from "./school-plans.js";
import { lessonContentBlocksSchema, type LessonContentBlock } from "./lesson-content.js";

// Users table
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  fullName: text("full_name").notNull(),
  role: text("role").notNull().default("student"),
  hasActiveSubscription: boolean("has_active_subscription").notNull().default(false),
  subscriptionTier: text("subscription_tier").notNull().default("none"),
  subscriptionPaidAt: timestamp("subscription_paid_at"),
  subscriptionExpiresAt: timestamp("subscription_expires_at"),
  state: text("state"),
  localGovernmentArea: text("local_government_area"),
  phoneNumber: text("phone_number"),
  whatsappNumber: text("whatsapp_number"),
  referralCode: text("referral_code"),
});

export const insertUserSchema = createInsertSchema(users).omit({ id: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect & { lastLoginAt: Date | null };

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name"),
  email: z.string().trim().email("Please enter a valid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  state: z.string().min(1, "Choose your state"),
  localGovernmentArea: z.string().min(1, "Choose your local government area"),
  phoneNumber: z.string().trim().regex(/^\+?[0-9][0-9\s().-]{6,19}$/, "Enter a valid phone number"),
  whatsappNumber: z.string().trim().refine(
    (value) => value === "" || /^\+?[0-9][0-9\s().-]{6,19}$/.test(value),
    "Enter a valid WhatsApp number",
  ),
  referralCode: z.string().trim().max(80, "Referral code must be 80 characters or fewer"),
}).superRefine((data, context) => {
  if (!isNigerianState(data.state)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["state"],
      message: "Choose a valid Nigerian state",
    });
  } else if (!isNigerianLga(data.state, data.localGovernmentArea)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["localGovernmentArea"],
      message: "Choose a local government area in the selected state",
    });
  }
});

export type RegisterData = z.infer<typeof registerSchema>;

// Courses table
export const courses = pgTable("courses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  description: text("description").notNull(),
  accessCode: text("access_code").notNull(),
  thumbnail: text("thumbnail"),
  enrollmentMode: text("enrollment_mode").notNull().default("self"),
  instructorId: varchar("instructor_id"),
  isPublished: boolean("is_published").notNull().default(false),
  publishedAt: timestamp("published_at"),
});

export const insertCourseSchema = createInsertSchema(courses).omit({ id: true });
export type InsertCourse = z.infer<typeof insertCourseSchema>;
export type Course = typeof courses.$inferSelect & { createdAt: Date; updatedAt: Date };

// Course content access grants; participation is tracked separately in course_enrollments.
export const userCourses = pgTable("user_courses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  courseId: varchar("course_id").notNull(),
  accessSource: text("access_source").notNull().default("manual"),
  unlockedAt: timestamp("unlocked_at").notNull().defaultNow(),
});

export const insertUserCourseSchema = createInsertSchema(userCourses).omit({ id: true, unlockedAt: true });
export type InsertUserCourse = z.infer<typeof insertUserCourseSchema>;
export type UserCourse = typeof userCourses.$inferSelect;

export const courseEnrollments = pgTable("course_enrollments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  courseId: varchar("course_id").notNull(),
  enrolledAt: timestamp("enrolled_at").notNull().defaultNow(),
});

export const insertCourseEnrollmentSchema = createInsertSchema(courseEnrollments).omit({ id: true, enrolledAt: true });
export type InsertCourseEnrollment = z.infer<typeof insertCourseEnrollmentSchema>;
export type CourseEnrollment = typeof courseEnrollments.$inferSelect;

// Modules table
export const modules = pgTable("modules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  courseId: varchar("course_id").notNull(),
  title: text("title").notNull(),
  order: integer("order").notNull(),
  content: text("content").notNull(),
  contentBlocks: jsonb("content_blocks").$type<LessonContentBlock[] | null>(),
  videoUrl: text("video_url"),
  videoUrls: text("video_urls").array().notNull().default(sql`'{}'::text[]`),
  imageUrl: text("image_url"),
  imageAlt: text("image_alt"),
  parentModuleId: varchar("parent_module_id"),
  prerequisiteModuleId: varchar("prerequisite_module_id"),
  duration: integer("duration").notNull().default(30),
});

export const httpImageUrlSchema = z.string().url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "http:" || protocol === "https:";
}, "Images must use an HTTP or HTTPS URL");

export const youtubeVideoUrlSchema = z.string().trim().url().refine((value) => {
  const url = new URL(value);
  const youtubeHosts = [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
  ];
  return youtubeHosts.includes(url.hostname.toLowerCase())
    && (url.protocol === "http:" || url.protocol === "https:");
}, "Enter a valid YouTube video URL");

export const insertModuleSchema = createInsertSchema(modules)
  .omit({ id: true })
  .extend({
    imageUrl: httpImageUrlSchema.nullable().optional(),
    imageAlt: z.string().trim().max(500).nullable().optional(),
    videoUrls: z.array(youtubeVideoUrlSchema).optional(),
    contentBlocks: lessonContentBlocksSchema.nullable().optional(),
  });
export type InsertModule = z.infer<typeof insertModuleSchema>;
export type Module = typeof modules.$inferSelect;

// Module completion tracking
export const moduleCompletions = pgTable("module_completions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  moduleId: varchar("module_id").notNull(),
  completedAt: timestamp("completed_at").notNull().defaultNow(),
});

export const insertModuleCompletionSchema = createInsertSchema(moduleCompletions).omit({ id: true, completedAt: true });
export type InsertModuleCompletion = z.infer<typeof insertModuleCompletionSchema>;
export type ModuleCompletion = typeof moduleCompletions.$inferSelect;

// Quizzes table
export const quizzes = pgTable("quizzes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  moduleId: varchar("module_id").notNull(),
  title: text("title").notNull(),
  questions: text("questions").notNull(), // JSON string of questions array
  passScore: integer("pass_score").notNull().default(70),
});

export const insertQuizSchema = createInsertSchema(quizzes).omit({ id: true });
export type InsertQuiz = z.infer<typeof insertQuizSchema>;
export type Quiz = typeof quizzes.$inferSelect;

// Quiz question type (not stored in DB, used in questions JSON)
export const quizQuestionImageUrlSchema = httpImageUrlSchema;

export const quizQuestionSchema = z.object({
  id: z.string(),
  question: z.string().min(1),
  questionImageUrl: quizQuestionImageUrlSchema.optional(),
  options: z.array(z.string()).length(4),
  correctAnswer: z.number().int().min(1).max(4),
  correctAnswerBase: z.literal(1).optional(),
  explanation: z.string().optional(),
  explanationImageUrl: quizQuestionImageUrlSchema.optional(),
});

export type QuizQuestion = z.infer<typeof quizQuestionSchema>;

export const cbtQuestionStatusSchema = z.enum(["draft", "published", "archived"]);
export type CbtQuestionStatus = z.infer<typeof cbtQuestionStatusSchema>;
export const cbtExamTypeSchema = z.enum(["jamb", "waec"]);
export type CbtExamType = z.infer<typeof cbtExamTypeSchema>;

export const cbtQuestionInputSchema = z.object({
  examType: cbtExamTypeSchema,
  subject: z.string().trim().min(1).max(80),
  examYear: z.number().int().min(1950).max(2100),
  topic: z.string().trim().min(1).max(120),
  question: z.string().trim().min(1).max(10000),
  questionImageUrl: quizQuestionImageUrlSchema.optional(),
  options: z.array(z.string().trim().min(1).max(2000)).length(4),
  correctAnswer: z.number().int().min(1).max(4),
  explanation: z.string().trim().max(10000).optional(),
  explanationImageUrl: quizQuestionImageUrlSchema.optional(),
});

export type CbtQuestionInput = z.infer<typeof cbtQuestionInputSchema>;

export type CbtQuestion = Omit<CbtQuestionInput, "examType" | "topic" | "questionImageUrl" | "explanation" | "explanationImageUrl"> & {
  id: string;
  examType: CbtExamType | null;
  topic: string | null;
  questionImageUrl: string | null;
  explanation: string | null;
  explanationImageUrl: string | null;
  status: CbtQuestionStatus;
  createdBy: string;
  updatedBy: string;
  publishedBy: string | null;
  publishedAt: Date | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type InsertCbtQuestion = CbtQuestionInput & { createdBy: string };

export interface CbtQuestionFilters {
  ids?: string[];
  examType?: CbtExamType;
  subject?: string;
  examYear?: number;
  topic?: string;
  topics?: string[];
  requireTopic?: boolean;
  status?: CbtQuestionStatus;
  createdBy?: string;
}

export interface CbtQuestionCatalogEntry {
  examType: CbtExamType;
  subject: string;
  examYear: number;
  topic: string;
  count: number;
}

export type CbtAttemptMode = "self" | "mock";
export type CbtAttemptStatus = "in_progress" | "submitted" | "expired";

export interface CbtAttemptSelection {
  subject: string;
  examYear?: number;
  topics?: string[];
  questionCount: number;
}

export interface CbtAttemptQuestion {
  id: string;
  subject: string;
  examYear: number;
  topic?: string | null;
  question: string;
  questionImageUrl: string | null;
  options: string[];
  correctAnswer: number;
  explanation: string | null;
  explanationImageUrl: string | null;
}

export interface CbtAttempt {
  id: string;
  examType: CbtExamType | null;
  userId: string;
  mode: CbtAttemptMode;
  selections: CbtAttemptSelection[];
  durationMinutes: number;
  questions: CbtAttemptQuestion[];
  answers: Record<string, number>;
  status: CbtAttemptStatus;
  score: number | null;
  startedAt: Date;
  expiresAt: Date;
  submittedAt: Date | null;
  createdAt: Date;
}

export type InsertCbtAttempt = Omit<CbtAttempt, "id" | "answers" | "score" | "submittedAt" | "createdAt">;

export const cbtQuestions = pgTable("cbt_questions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  examType: text("exam_type"),
  subject: text("subject").notNull(),
  examYear: integer("exam_year").notNull(),
  topic: text("topic"),
  question: text("question").notNull(),
  questionImageUrl: text("question_image_url"),
  options: jsonb("options").$type<string[]>().notNull(),
  correctAnswer: integer("correct_answer").notNull(),
  explanation: text("explanation"),
  explanationImageUrl: text("explanation_image_url"),
  status: text("status").notNull().default("draft"),
  createdBy: varchar("created_by").notNull(),
  updatedBy: varchar("updated_by").notNull(),
  publishedBy: varchar("published_by"),
  publishedAt: timestamp("published_at"),
  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const cbtAttempts = pgTable("cbt_attempts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  examType: text("exam_type"),
  mode: text("mode").notNull(),
  selections: jsonb("selections").$type<CbtAttemptSelection[]>().notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  questions: jsonb("question_snapshot").$type<CbtAttemptQuestion[]>().notNull(),
  status: text("status").notNull().default("in_progress"),
  score: integer("score"),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
  submittedAt: timestamp("submitted_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const cbtAttemptAnswers = pgTable("cbt_attempt_answers", {
  attemptId: varchar("attempt_id").notNull(),
  questionId: varchar("question_id").notNull(),
  selectedOption: integer("selected_option").notNull(),
  answeredAt: timestamp("answered_at").notNull().defaultNow(),
});

export const events = pgTable("events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  description: text("description").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  timezone: text("timezone").notNull(),
  location: text("location"),
  meetingUrl: text("meeting_url"),
  status: text("status").notNull().default("draft"),
  revision: integer("revision").notNull().default(0),
  authorId: varchar("author_id").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const courseConversations = pgTable("course_conversations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  courseId: varchar("course_id").notNull(),
  studentId: varchar("student_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const courseMessages = pgTable("course_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  conversationId: varchar("conversation_id").notNull(),
  senderId: varchar("sender_id").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
});

export type EventStatus = "draft" | "published" | "cancelled";
export type EventRsvpStatus = "attending" | "not_attending";

export interface CourseConversationSummary {
  id: string;
  courseId: string;
  courseTitle: string;
  studentId: string;
  studentName: string;
  instructorId: string;
  instructorName: string;
  createdAt: Date;
  updatedAt: Date;
  unreadCount: number;
}

export interface CourseMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: Date;
  readAt: Date | null;
}

export interface EventRecord {
  id: string;
  title: string;
  description: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  location: string | null;
  meetingUrl: string | null;
  status: EventStatus;
  revision: number;
  authorId: string;
  authorName: string;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  rsvpCount: number;
  rsvpStatus: EventRsvpStatus | null;
}

export interface EventNotification {
  id: string;
  eventId: string;
  revision: number;
  title: string;
  startsAt: Date;
  status: EventStatus;
  createdAt: Date;
  readAt: Date | null;
}

export interface EventInput {
  title: string;
  description: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  location?: string;
  meetingUrl?: string;
}

export interface EventFilters {
  authorId?: string;
}

export interface EventRsvp {
  eventId: string;
  studentId: string;
  status: EventRsvpStatus;
  updatedAt: Date;
}

// Quiz attempts table
export const quizAttempts = pgTable("quiz_attempts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  quizId: varchar("quiz_id").notNull(),
  score: integer("score").notNull(),
  totalQuestions: integer("total_questions").notNull(),
  passed: boolean("passed").notNull().default(false),
  attemptedAt: timestamp("attempted_at").notNull().defaultNow(),
});

export const insertQuizAttemptSchema = createInsertSchema(quizAttempts).omit({ id: true, attemptedAt: true });
export type InsertQuizAttempt = z.infer<typeof insertQuizAttemptSchema>;
export type QuizAttempt = typeof quizAttempts.$inferSelect;

// Projects table
export const projects = pgTable("projects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  courseId: varchar("course_id").notNull(),
  title: text("title").notNull(),
  link: text("link").notNull(),
  description: text("description").notNull(),
  status: text("status").notNull().default("pending"),
  submittedAt: timestamp("submitted_at").notNull().defaultNow(),
});

export const insertProjectSchema = createInsertSchema(projects).omit({ id: true, submittedAt: true });
export type InsertProject = z.infer<typeof insertProjectSchema>;
export type Project = typeof projects.$inferSelect;

export const partnershipInterests = pgTable("partnership_interests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolName: text("school_name").notNull(),
  schoolAddress: text("school_address").notNull(),
  cityOrLga: text("city_or_lga").notNull(),
  state: text("state").notNull(),
  schoolType: text("school_type").notNull(),
  websiteOrSocialPage: text("website_or_social_page"),
  contactName: text("contact_name").notNull(),
  contactPosition: text("contact_position").notNull(),
  phoneNumber: text("phone_number").notNull(),
  emailAddress: text("email_address").notNull(),
  preferredCommunication: text("preferred_communication").notNull(),
  studentCount: text("student_count").notNull(),
  classesAvailable: text("classes_available").notNull(),
  usesDigitalLearning: text("uses_digital_learning").notNull(),
  digitalLearningDetails: text("digital_learning_details"),
  areasOfInterest: text("areas_of_interest").array().notNull(),
  otherInterest: text("other_interest"),
  challengesAndNeeds: text("challenges_and_needs").notNull(),
  partnershipArrangement: text("partnership_arrangement").notNull(),
  partnershipValue: text("partnership_value").notNull(),
  orientationInterest: text("orientation_interest").notNull(),
  followUpPeriod: text("follow_up_period"),
  additionalComments: text("additional_comments"),
  acknowledged: boolean("acknowledged").notNull().default(false),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  reviewStatus: text("review_status").notNull().default("pending"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewedBy: varchar("reviewed_by"),
  schoolId: varchar("school_id"),
});

export type PartnershipInterest = typeof partnershipInterests.$inferSelect;

export const organizationPartnershipInterests = pgTable("organization_partnership_interests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationName: text("organization_name").notNull(),
  organizationType: text("organization_type").notNull(),
  contactName: text("contact_name").notNull(),
  contactRole: text("contact_role").notNull(),
  emailAddress: text("email_address").notNull(),
  phoneNumber: text("phone_number").notNull(),
  websiteOrSocialPage: text("website_or_social_page"),
  location: text("location").notNull(),
  areasOfInterest: text("areas_of_interest").array().notNull(),
  otherInterest: text("other_interest"),
  partnershipProposal: text("partnership_proposal").notNull(),
  partnershipArrangement: text("partnership_arrangement").notNull(),
  additionalComments: text("additional_comments"),
  acknowledged: boolean("acknowledged").notNull().default(false),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
});

export type OrganizationPartnershipInterest = typeof organizationPartnershipInterests.$inferSelect;

export const schools = pgTable("schools", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  address: text("address").notNull(),
  cityOrLga: text("city_or_lga").notNull(),
  state: text("state").notNull(),
  schoolType: text("school_type").notNull(),
  websiteOrSocialPage: text("website_or_social_page"),
  partnershipTier: text("partnership_tier").notNull().default("tier2"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type School = typeof schools.$inferSelect;

export const schoolCoupons = pgTable("school_coupons", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull().unique(),
  discountPercent: integer("discount_percent").notNull(),
  maxUses: integer("max_uses"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const schoolBillingInvoices = pgTable("school_billing_invoices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").notNull(),
  payerId: varchar("payer_id").notNull(),
  plan: text("plan").notNull(),
  studentAddonBlocks: integer("student_addon_blocks").notNull().default(0),
  baseAmount: integer("base_amount").notNull(),
  addonAmount: integer("addon_amount").notNull(),
  discountPercent: integer("discount_percent").notNull().default(0),
  discountAmount: integer("discount_amount").notNull().default(0),
  totalAmount: integer("total_amount").notNull(),
  currency: text("currency").notNull().default("NGN"),
  couponId: varchar("coupon_id"),
  status: text("status").notNull().default("pending"),
  providerRef: text("provider_ref").unique(),
  authorizationUrl: text("authorization_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  termStartsAt: timestamp("term_starts_at", { withTimezone: true }),
  termEndsAt: timestamp("term_ends_at", { withTimezone: true }),
  refundedAt: timestamp("refunded_at", { withTimezone: true }),
});

export const schoolCouponRedemptions = pgTable("school_coupon_redemptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  couponId: varchar("coupon_id").notNull(),
  invoiceId: varchar("invoice_id").notNull().unique(),
  schoolId: varchar("school_id").notNull(),
  status: text("status").notNull().default("reserved"),
  reservedAt: timestamp("reserved_at", { withTimezone: true }).notNull().defaultNow(),
  redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
  releasedAt: timestamp("released_at", { withTimezone: true }),
});

export const schoolPartnershipEntitlements = pgTable("school_partnership_entitlements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").notNull(),
  invoiceId: varchar("invoice_id"),
  plan: text("plan").notNull(),
  status: text("status").notNull().default("active"),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  studentAddonBlocks: integer("student_addon_blocks").notNull().default(0),
  grantedBy: varchar("granted_by").notNull(),
  grantReason: text("grant_reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: varchar("revoked_by"),
  revocationReason: text("revocation_reason"),
});

export interface SchoolPartnershipEntitlement {
  id: string;
  schoolId: string;
  invoiceId?: string | null;
  plan: SchoolPlanId;
  status: "active" | "revoked";
  startsAt: Date;
  endsAt: Date;
  studentAddonBlocks: number;
  grantedBy: string;
  grantReason: string;
  createdAt: Date;
  revokedAt: Date | null;
  revokedBy: string | null;
  revocationReason: string | null;
}

export interface SchoolBillingInvoice {
  id: string;
  schoolId: string;
  payerId: string;
  plan: SchoolPlanId;
  studentAddonBlocks: number;
  baseAmount: number;
  addonAmount: number;
  discountPercent: number;
  discountAmount: number;
  totalAmount: number;
  currency: string;
  couponId: string | null;
  status: "pending" | "paid" | "failed" | "refunded";
  providerRef: string | null;
  authorizationUrl: string | null;
  createdAt: Date;
  expiresAt: Date;
  paidAt: Date | null;
  termStartsAt: Date | null;
  termEndsAt: Date | null;
  refundedAt: Date | null;
}

export interface SchoolCoupon {
  id: string;
  code: string;
  discountPercent: number;
  maxUses: number | null;
  expiresAt: Date | null;
  isActive: boolean;
  createdBy: string;
  createdAt: Date;
}

export const schoolSeatAssignments = pgTable("school_seat_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").notNull(),
  userId: varchar("user_id").notNull(),
  role: text("role").notNull(),
  status: text("status").notNull().default("active"),
  grantedBy: varchar("granted_by").notNull(),
  grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: varchar("revoked_by"),
  revocationReason: text("revocation_reason"),
});

export interface SchoolSeatAssignment {
  id: string;
  schoolId: string;
  userId: string;
  role: "student" | "teacher";
  status: "active" | "revoked";
  grantedBy: string;
  grantedAt: Date;
  revokedAt: Date | null;
  revokedBy: string | null;
  revocationReason: string | null;
}

export interface SchoolWorkspace {
  id: string;
  name: string;
  cityOrLga: string;
  state: string;
  partnershipTier: string;
  status: string;
  role: string;
  joinedAt: Date;
}

export interface SchoolMemberSummary {
  userId: string;
  email: string;
  fullName: string;
  role: string;
  status: string;
  joinedAt: Date;
}

export interface SchoolPerformanceConsentStatus {
  consented: boolean;
  consentedAt: Date | null;
}

export const SCHOOL_PERFORMANCE_CONSENT_VERSION = "school-performance-v1";
export const SCHOOL_PERFORMANCE_REPORT_PAGE_SIZE = 50;

export interface SchoolQuizPerformance {
  id: string;
  quizTitle: string;
  moduleTitle: string;
  courseTitle: string;
  score: number;
  totalQuestions: number;
  passed: boolean;
  attemptedAt: Date;
}

export interface SchoolCbtPerformance {
  id: string;
  examType: CbtExamType | null;
  mode: CbtAttemptMode;
  status: CbtAttemptStatus;
  score: number;
  totalQuestions: number;
  startedAt: Date;
  submittedAt: Date | null;
}

export interface SchoolProjectPerformance {
  id: string;
  title: string;
  courseTitle: string;
  status: string;
  submittedAt: Date;
}

export interface SchoolStudentPerformance {
  userId: string;
  fullName: string;
  consentedAt: Date | null;
  quizAttempts: SchoolQuizPerformance[];
  cbtAttempts: SchoolCbtPerformance[];
  projectSubmissions: SchoolProjectPerformance[];
}

export interface SchoolPerformanceReport {
  students: SchoolStudentPerformance[];
  page: number;
  hasMore: boolean;
}

export const schoolPerformanceConsents = pgTable("school_performance_consents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").notNull(),
  userId: varchar("user_id").notNull(),
  consentVersion: text("consent_version").notNull(),
  consentedAt: timestamp("consented_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export type SchoolPerformanceConsentRecord = typeof schoolPerformanceConsents.$inferSelect;

export const schoolMemberships = pgTable("school_memberships", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").notNull(),
  userId: varchar("user_id").notNull(),
  role: text("role").notNull(),
  status: text("status").notNull().default("active"),
  invitedBy: varchar("invited_by"),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SchoolMembership = typeof schoolMemberships.$inferSelect;

export const schoolJoinCodes = pgTable("school_join_codes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").notNull(),
  codeHash: text("code_hash").notNull(),
  createdBy: varchar("created_by").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SchoolJoinCode = typeof schoolJoinCodes.$inferSelect;

export const schoolInvitations = pgTable("school_invitations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").notNull(),
  email: text("email").notNull(),
  role: text("role").notNull(),
  tokenHash: text("token_hash").notNull(),
  invitedBy: varchar("invited_by").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SchoolInvitation = typeof schoolInvitations.$inferSelect;

// Login schema
export const loginSchema = z.object({
  email: z.string().email("Please enter a valid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export type LoginData = z.infer<typeof loginSchema>;

// Unlock course schema
export const unlockCourseSchema = z.object({
  courseId: z.string(),
  accessCode: z.string().min(1, "Access code is required"),
});

export type UnlockCourseData = z.infer<typeof unlockCourseSchema>;
