import type { Course, CourseConversationSummary, User } from "../shared/schema.js";

export const isMessagingStaffRole = (role: string) =>
  ["instructor", "admin", "super_admin", "superadmin"].includes(role);

export function canStartCourseConversation(user: User, course: Course): boolean {
  return user.role === "student"
    && course.isPublished
    && !!course.instructorId;
}

export function canAccessCourseConversation(
  user: User,
  conversation: CourseConversationSummary,
  course: Course,
): boolean {
  if (conversation.courseId !== course.id || !course.isPublished) return false;
  if (user.role === "student") return conversation.studentId === user.id;
  return isMessagingStaffRole(user.role) && course.instructorId === user.id;
}

export interface SchoolPrivateCourseConversationAccess {
  requesterId: string;
  studentId: string;
  instructorId: string;
  membershipRole: string | null;
  schoolIsActive: boolean;
  hasCourseAccess: boolean;
  hasActiveTeacherSeat: boolean;
}

export function canAccessSchoolPrivateCourseConversation(
  access: SchoolPrivateCourseConversationAccess,
): boolean {
  if (!access.schoolIsActive) return false;
  if (access.requesterId === access.studentId) {
    return access.membershipRole === "student" && access.hasCourseAccess;
  }
  if (access.requesterId === access.instructorId) {
    return access.membershipRole === "school_admin"
      || (access.membershipRole === "teacher" && access.hasActiveTeacherSeat);
  }
  return false;
}
