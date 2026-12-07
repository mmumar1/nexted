import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Menu, MessageCircle, Pencil, Plus, School, Trash2 } from "lucide-react";
import { useLocation } from "wouter";
import { Navbar } from "@/components/navbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  LessonContentBlockEditor,
  LessonContentBlocks,
  LessonContentMetadata,
  LessonContentPrintSheet,
  LessonPdfButton,
} from "@/components/course/lesson-content-blocks";
import { LessonContentRenderer } from "@/components/course/lesson-content-renderer";
import { LessonVideoList } from "@/components/course/lesson-video";
import { OfflineLessonControls } from "@/components/course/offline-lesson-controls";
import { SchoolLearningResources } from "@/components/school/school-learning-resources";
import { QuizMarkdownEditor } from "@/components/quiz/quiz-markdown";
import { LessonSpeechControls } from "@/components/course/lesson-speech-controls";
import { ModuleSidebar, type CourseModuleItem } from "@/components/course/module-sidebar";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { getSchoolAccessIssue, getSchoolApiErrorMessage } from "@/lib/school-errors";
import { apiRequest } from "@/lib/queryClient";
import { lessonContentForSpeech, type LessonContentBlock } from "@shared/lesson-content";
import type { CourseImportPayload } from "@shared/course-import";
import {
  parseSchoolClassRosterCsv,
  type SchoolClass,
} from "@shared/school-classes";
import { getLockedSchoolLessonIds } from "@shared/school-course-progress";
import type { SchoolWorkspace } from "@shared/schema";
import type {
  SchoolPrivateCourseLessonProgress,
  SchoolPrivateCourseModule,
  SchoolPrivateCourseAccessRequest,
  SchoolPrivateCourseQuizAttemptResult,
  SchoolPrivateCourseQuizLearnerSummary,
  SchoolPrivateCourseQuizQuestion,
  SchoolPrivateCourseQuizSave,
  SchoolPrivateCourseQuizSummary,
  SchoolPrivateCourseStudentProgress,
  SchoolCourseStudentPage,
  SchoolPrivateCourseSummary,
} from "@shared/school-courses";

const STUDENT_PICKER_PAGE_SIZE = 25;

interface EligibleStudent {
  userId: string;
  fullName: string;
  email: string;
}

interface StudentClassOption {
  id: string;
  name: string;
  academic_year: string;
  membershipStatus: "available" | "pending" | "joined";
}

interface StudentClassOptions {
  hasActiveStudentSeat: boolean;
  classes: StudentClassOption[];
}

interface ClassJoinRequestResult {
  classId: string;
  className: string;
  academicYear: string;
  status: "pending";
}

interface CourseAccessRequestResult {
  id: string;
  courseId: string;
  courseTitle: string;
  status: "pending";
}

interface DraftLesson {
  id: string;
  title: string;
  content: string;
  contentBlocks: LessonContentBlock[];
}

interface DraftModule {
  id: string;
  title: string;
  lessons: DraftLesson[];
}

interface SchoolCourseDetail {
  course: SchoolPrivateCourseSummary;
  modules: SchoolPrivateCourseModule[];
  quizzes: (SchoolPrivateCourseQuizSummary | SchoolPrivateCourseQuizLearnerSummary)[];
  lessonProgress: Record<string, SchoolPrivateCourseLessonProgress>;
  canInteract: boolean;
  rosterStudentIds?: string[];
  classTargetIds?: string[];
}

interface SchoolCourseProgressReport {
  courseId: string;
  students: SchoolPrivateCourseStudentProgress[];
}

interface SchoolQuizEditorDraft {
  title: string;
  passScore: string;
  questions: SchoolPrivateCourseQuizQuestion[];
}

interface SchoolLearningCapabilities {
  plan: "basic" | "pro";
}

interface SchoolModuleEditDraft {
  id: string;
  isLesson: boolean;
  title: string;
  sortOrder: string;
  content: string;
  contentBlocks: LessonContentBlock[];
  videoUrls: string;
  durationMinutes: string;
}

const createLesson = (): DraftLesson => ({
  id: crypto.randomUUID(),
  title: "",
  content: "",
  contentBlocks: [],
});

const createModule = (): DraftModule => ({
  id: crypto.randomUUID(),
  title: "",
  lessons: [createLesson()],
});

const createQuizQuestion = (): SchoolPrivateCourseQuizQuestion => ({
  id: crypto.randomUUID(),
  question: "",
  options: ["", "", "", ""],
  correctAnswer: 1,
  correctAnswerBase: 1,
});

export default function SchoolLearningPage() {
  const { user, isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [selectedSchoolId, setSelectedSchoolId] = useState(() => new URLSearchParams(window.location.search).get("schoolId") ?? "");
  const [selectedCourseId, setSelectedCourseId] = useState(() => new URLSearchParams(window.location.search).get("courseId") ?? "");
  const [selectedLessonId, setSelectedLessonId] = useState(() => new URLSearchParams(window.location.search).get("lessonId") ?? "");
  const [activePanel, setActivePanel] = useState<"courses" | "create-course" | "resources" | "classes">("courses");
  const [courseTitle, setCourseTitle] = useState("");
  const [courseDescription, setCourseDescription] = useState("");
  const [editingCourse, setEditingCourse] = useState(false);
  const [courseEditTitle, setCourseEditTitle] = useState("");
  const [courseEditDescription, setCourseEditDescription] = useState("");
  const [rosterStudentIds, setRosterStudentIds] = useState<string[]>([]);
  const [rosterSearch, setRosterSearch] = useState("");
  const [rosterPage, setRosterPage] = useState(0);
  const [rosterCsvSummary, setRosterCsvSummary] = useState("");
  const [courseClassIds, setCourseClassIds] = useState<string[]>([]);
  const [moduleEditDraft, setModuleEditDraft] = useState<SchoolModuleEditDraft | null>(null);
  const [draftModules, setDraftModules] = useState<DraftModule[]>([createModule()]);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [studentPage, setStudentPage] = useState(0);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [quizEditor, setQuizEditor] = useState<SchoolQuizEditorDraft>({
    title: "",
    passScore: "70",
    questions: Array.from({ length: 5 }, createQuizQuestion),
  });
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<SchoolPrivateCourseQuizAttemptResult | null>(null);
  const [studentClassId, setStudentClassId] = useState("");
  const [classJoinCode, setClassJoinCode] = useState("");
  const [isModuleSheetOpen, setModuleSheetOpen] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) window.location.assign("/login");
  }, [isAuthenticated]);

  const schools = useQuery<SchoolWorkspace[]>({
    queryKey: ["/api/schools", user?.id],
    queryFn: () => apiRequest("GET", "/api/schools"),
    enabled: isAuthenticated && !!user?.id,
  });

  useEffect(() => {
    if (!selectedSchoolId && schools.data?.length) setSelectedSchoolId(schools.data[0].id);
    if (selectedSchoolId && schools.data && !schools.data.some((school) => school.id === selectedSchoolId)) {
      setSelectedSchoolId(schools.data[0]?.id ?? "");
    }
  }, [schools.data, selectedSchoolId]);

  const selectedSchool = schools.data?.find((school) => school.id === selectedSchoolId);
  const isSchoolStaff = selectedSchool?.role === "school_admin" || selectedSchool?.role === "teacher";
  const isSchoolAdmin = selectedSchool?.role === "school_admin";
  const capabilities = useQuery<SchoolLearningCapabilities>({
    queryKey: ["/api/schools", selectedSchoolId, "learning", "capabilities"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/learning/capabilities`),
    enabled: !!selectedSchoolId && !!isSchoolStaff,
  });
  const isSchoolPro = capabilities.data?.plan === "pro";
  const accessIssue = getSchoolAccessIssue(capabilities.error);
  const courses = useQuery<SchoolPrivateCourseSummary[]>({
    queryKey: ["/api/schools", selectedSchoolId, "learning", "courses"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/learning/courses`),
    enabled: !!selectedSchoolId && (!isSchoolStaff || capabilities.isSuccess),
  });
  const pickerSearch = activePanel === "create-course" ? studentSearch : rosterSearch;
  const pickerPage = activePanel === "create-course" ? studentPage : rosterPage;
  const eligibleStudents = useQuery<SchoolCourseStudentPage>({
    queryKey: ["/api/schools", selectedSchoolId, "learning", "students", "search", pickerSearch, pickerPage],
    queryFn: () => apiRequest(
      "GET",
      `/api/schools/${selectedSchoolId}/learning/students/search?search=${encodeURIComponent(pickerSearch)}&offset=${pickerPage * STUDENT_PICKER_PAGE_SIZE}&limit=${STUDENT_PICKER_PAGE_SIZE}`,
    ),
    enabled: !!selectedSchoolId && !!isSchoolStaff && capabilities.isSuccess
      && (activePanel === "create-course" || (activePanel === "courses" && !!selectedCourseId)),
  });
  const schoolClasses = useQuery<SchoolClass[]>({
    queryKey: ["/api/schools", selectedSchoolId, "learning", "classes"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/learning/classes`),
    enabled: !!selectedSchoolId && !!isSchoolStaff && capabilities.isSuccess,
  });
  const studentClassOptions = useQuery<StudentClassOptions>({
    queryKey: ["/api/schools", selectedSchoolId, "learning", "class-options"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/learning/class-options`),
    enabled: !!selectedSchoolId && !isSchoolStaff && activePanel === "classes",
  });
  const courseDetail = useQuery<SchoolCourseDetail>({
    queryKey: ["/api/schools", selectedSchoolId, "learning", "courses", selectedCourseId],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}`),
    enabled: !!selectedSchoolId && !!selectedCourseId && (!isSchoolStaff || capabilities.isSuccess),
  });
  const courseProgress = useQuery<SchoolCourseProgressReport>({
    queryKey: ["/api/schools", selectedSchoolId, "learning", "courses", selectedCourseId, "progress"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/progress`),
    enabled: !!selectedSchoolId && !!selectedCourseId && !!isSchoolStaff && !!isSchoolPro && capabilities.isSuccess,
  });
  const courseAccessRequests = useQuery<SchoolPrivateCourseAccessRequest[]>({
    queryKey: ["/api/schools", selectedSchoolId, "learning", "courses", selectedCourseId, "access-requests"],
    queryFn: () => apiRequest(
      "GET",
      `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/access-requests`,
    ),
    enabled: !!selectedSchoolId && !!selectedCourseId && !!isSchoolAdmin && capabilities.isSuccess,
  });

  useEffect(() => {
    const selectableCourses = isSchoolStaff
      ? courses.data ?? []
      : (courses.data ?? []).filter((course) => course.student_access === "assigned");
    if (!selectableCourses.length) {
      setSelectedCourseId("");
      setModuleEditDraft(null);
      return;
    }
    if (selectedCourseId && !selectableCourses.some((course) => course.id === selectedCourseId)) {
      setSelectedCourseId("");
      setModuleEditDraft(null);
      return;
    }
    if (isSchoolStaff && !selectedCourseId) {
      setSelectedCourseId(selectableCourses[0].id);
    }
  }, [courses.data, isSchoolStaff, selectedCourseId]);

  useEffect(() => {
    if (!courseDetail.data) return;
    setCourseEditTitle(courseDetail.data.course.title);
    setCourseEditDescription(courseDetail.data.course.description);
    setRosterStudentIds(courseDetail.data.rosterStudentIds ?? []);
    setRosterSearch("");
    setRosterPage(0);
    setRosterCsvSummary("");
    setCourseClassIds(courseDetail.data.classTargetIds ?? []);
  }, [courseDetail.dataUpdatedAt, courseDetail.data]);

  const courseRootModules = useMemo(
    () => (courseDetail.data?.modules ?? [])
      .filter((module) => !module.parent_module_id)
      .sort((left, right) => left.sort_order - right.sort_order || left.id.localeCompare(right.id)),
    [courseDetail.data?.modules],
  );
  const lessonModules = useMemo(() => {
    const rootOrder = new Map(courseRootModules.map((module, index) => [module.id, index]));
    return (courseDetail.data?.modules ?? [])
      .filter((module) => !!module.parent_module_id)
      .sort((left, right) =>
        (rootOrder.get(left.parent_module_id ?? "") ?? 0) - (rootOrder.get(right.parent_module_id ?? "") ?? 0)
        || left.sort_order - right.sort_order
        || left.id.localeCompare(right.id),
      );
  }, [courseDetail.data?.modules, courseRootModules]);
  const lockedLessonIds = useMemo(
    () => getLockedSchoolLessonIds(
      lessonModules,
      courseDetail.data?.quizzes ?? [],
      courseDetail.data?.lessonProgress ?? {},
    ),
    [courseDetail.data?.lessonProgress, courseDetail.data?.quizzes, lessonModules],
  );
  const activeLesson = lessonModules.find((module) =>
    module.id === selectedLessonId && (isSchoolStaff || !lockedLessonIds.has(module.id)),
  ) ?? lessonModules.find((module) => isSchoolStaff || !lockedLessonIds.has(module.id)) ?? lessonModules[0];
  const activeModule = activeLesson
    ? courseDetail.data?.modules.find((module) => module.id === activeLesson.parent_module_id)
    : undefined;
  const activeQuiz = courseDetail.data?.quizzes.find((quiz) =>
    quiz.module_id === activeLesson?.id && (isSchoolStaff || quiz.status === "published"),
  );
  const activeLessonProgress = activeLesson
    ? courseDetail.data?.lessonProgress[activeLesson.id]
    : undefined;
  const activeLessonIndex = activeLesson ? lessonModules.findIndex((module) => module.id === activeLesson.id) : -1;
  const previousLesson = activeLessonIndex > 0 ? lessonModules[activeLessonIndex - 1] : undefined;
  const nextLessonCandidate = activeLessonIndex >= 0 ? lessonModules[activeLessonIndex + 1] : undefined;
  const nextLesson = nextLessonCandidate && (
    isSchoolStaff || !lockedLessonIds.has(nextLessonCandidate.id)
  ) ? nextLessonCandidate : undefined;
  const sidebarModules = useMemo<CourseModuleItem[]>(() => {
    if (!courseDetail.data) return [];
    const { course, modules, lessonProgress, quizzes } = courseDetail.data;
    return modules.map((module) => {
      const childLessons = lessonModules.filter((lesson) => lesson.parent_module_id === module.id);
      const lessonStatus = lessonProgress[module.id];
      return {
        id: module.id,
        courseId: course.id,
        title: module.title,
        order: module.sort_order,
        content: module.content,
        contentBlocks: module.content_blocks,
        videoUrl: null,
        videoUrls: module.video_urls,
        imageUrl: null,
        imageAlt: null,
        parentModuleId: module.parent_module_id,
        prerequisiteModuleId: null,
        duration: module.duration_minutes,
        isCompleted: module.parent_module_id
          ? !!lessonStatus?.completedAt
          : childLessons.length > 0 && childLessons.every((lesson) => !!lessonProgress[lesson.id]?.completedAt),
        isLocked: !isSchoolStaff && (module.parent_module_id
          ? lockedLessonIds.has(module.id)
          : childLessons.length > 0 && childLessons.every((lesson) => lockedLessonIds.has(lesson.id))),
        requiresSubscription: false,
        hasQuiz: quizzes.some((quiz) => quiz.module_id === module.id && quiz.status === "published"),
        isQuizPassed: lessonStatus?.quizPassed === true,
      };
    });
  }, [courseDetail.data, isSchoolStaff, lessonModules, lockedLessonIds]);
  const eligibleStudentRows = eligibleStudents.data?.students ?? [];
  const pickerDisplayPage = eligibleStudents.data
    ? Math.floor(eligibleStudents.data.offset / STUDENT_PICKER_PAGE_SIZE)
    : pickerPage;
  const availableStudentClasses = studentClassOptions.data?.classes.filter(
    (schoolClass) => schoolClass.membershipStatus === "available",
  ) ?? [];
  const pendingStudentClasses = studentClassOptions.data?.classes.filter(
    (schoolClass) => schoolClass.membershipStatus === "pending",
  ) ?? [];
  const joinedStudentClasses = studentClassOptions.data?.classes.filter(
    (schoolClass) => schoolClass.membershipStatus === "joined",
  ) ?? [];

  useEffect(() => {
    const quiz = courseDetail.data?.quizzes.find((item) => item.module_id === activeLesson?.id);
    setQuizEditor(quiz
      ? {
        title: quiz.title,
        passScore: String(quiz.pass_score),
        questions: quiz.questions.map((question) => ({
          ...question,
          correctAnswer: "correctAnswer" in question ? question.correctAnswer : 1,
        })),
      }
      : { title: "", passScore: "70", questions: Array.from({ length: 5 }, createQuizQuestion) });
    setQuizAnswers({});
    setQuizResult(null);
  }, [selectedCourseId, activeLesson?.id]);

  useEffect(() => {
    if (activeLesson && activeLesson.id !== selectedLessonId) setSelectedLessonId(activeLesson.id);
  }, [activeLesson, selectedLessonId]);

  const createCourse = useMutation({
    mutationFn: () => {
      const modules: CourseImportPayload["modules"] = [];
      draftModules.forEach((module, moduleIndex) => {
        const parentIndex = modules.length;
        modules.push({
          title: module.title,
          order: moduleIndex + 1,
          content: "",
          contentBlocks: [],
          videoUrls: [],
          parentIndex: null,
        });
        module.lessons.forEach((lesson, lessonIndex) => {
          modules.push({
            title: lesson.title,
            order: lessonIndex + 1,
            content: lesson.content,
            contentBlocks: lesson.contentBlocks,
            videoUrls: [],
            parentIndex,
          });
        });
      });
      return apiRequest(
        "POST",
        `/api/schools/${selectedSchoolId}/learning/courses`,
        { title: courseTitle, description: courseDescription, modules, studentIds, classIds },
      );
    },
    onSuccess: async (created: SchoolPrivateCourseSummary) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "learning", "courses"] });
      setSelectedCourseId(created.id);
      setCourseTitle("");
      setCourseDescription("");
      setDraftModules([createModule()]);
      setStudentIds([]);
      setClassIds([]);
      toast({ title: "Private course created", description: "The course is available only to assigned students and classes." });
    },
    onError: (error: Error) => toast({ title: "Could not create school course", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const invalidateSelectedCourse = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "learning", "courses"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "learning", "courses", selectedCourseId] }),
      queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "learning", "courses", selectedCourseId, "progress"] }),
    ]);
  };

  const updateCourse = useMutation({
    mutationFn: () => apiRequest("PATCH", `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}`, {
      title: courseEditTitle,
      description: courseEditDescription,
    }),
    onSuccess: async () => {
      await invalidateSelectedCourse();
      setEditingCourse(false);
      toast({ title: "Course details saved" });
    },
    onError: (error: Error) => toast({ title: "Could not update course", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const updateCourseStatus = useMutation({
    mutationFn: (status: "published" | "archived") => apiRequest(
      "PATCH",
      `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/status`,
      { status },
    ),
    onSuccess: async (_course, status) => {
      await invalidateSelectedCourse();
      toast({ title: status === "archived" ? "Course archived" : "Course restored" });
    },
    onError: (error: Error) => toast({ title: "Could not update course status", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const updateRoster = useMutation({
    mutationFn: () => apiRequest(
      "PUT",
      `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/roster`,
      { studentIds: rosterStudentIds },
    ),
    onSuccess: async () => {
      await invalidateSelectedCourse();
      toast({ title: "Course student assignments saved", description: "Removed students retain read access for the 28-day grace period." });
    },
    onError: (error: Error) => toast({ title: "Could not update course roster", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const requestClassJoin = useMutation({
    mutationFn: (classId: string) => apiRequest(
      "POST",
      `/api/schools/${selectedSchoolId}/learning/classes/${classId}/join-requests`,
      {},
    ),
    onSuccess: async (request: ClassJoinRequestResult) => {
      setStudentClassId("");
      await queryClient.invalidateQueries({
        queryKey: ["/api/schools", selectedSchoolId, "learning", "class-options"],
      });
      toast({
        title: "Class join request sent",
        description: `Your request to join ${request.className} (${request.academicYear}) is awaiting school-admin approval.`,
      });
    },
    onError: (error: Error) => toast({
      title: "Could not request class enrollment",
      description: getSchoolApiErrorMessage(error),
      variant: "destructive",
    }),
  });

  const requestClassJoinByCode = useMutation({
    mutationFn: () => apiRequest("POST", "/api/schools/class-join-requests", { code: classJoinCode }),
    onSuccess: async (request: ClassJoinRequestResult) => {
      setClassJoinCode("");
      await queryClient.invalidateQueries({
        queryKey: ["/api/schools", selectedSchoolId, "learning", "class-options"],
      });
      toast({
        title: "Class join request sent",
        description: `Your request to join ${request.className} (${request.academicYear}) is awaiting school-admin approval.`,
      });
    },
    onError: (error: Error) => toast({
      title: "Could not request class enrollment",
      description: getSchoolApiErrorMessage(error),
      variant: "destructive",
    }),
  });

  const requestCourseAccess = useMutation({
    mutationFn: (courseId: string) => apiRequest(
      "POST",
      `/api/schools/${selectedSchoolId}/learning/courses/${courseId}/access-requests`,
      {},
    ),
    onSuccess: async (request: CourseAccessRequestResult) => {
      await queryClient.invalidateQueries({
        queryKey: ["/api/schools", selectedSchoolId, "learning", "courses"],
      });
      toast({
        title: "Course access requested",
        description: `Your request for ${request.courseTitle} is awaiting school-admin approval.`,
      });
    },
    onError: (error: Error) => toast({
      title: "Could not request course access",
      description: getSchoolApiErrorMessage(error),
      variant: "destructive",
    }),
  });

  const openSchoolInstructorConversation = useMutation({
    mutationFn: () => apiRequest(
      "POST",
      `/api/messages/school-course/${selectedSchoolId}/${selectedCourseId}`,
      {},
    ),
    onSuccess: async (conversation: { id: string }) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/messages", user?.id] });
      setLocation(`/messages/${conversation.id}`);
    },
    onError: (error: Error) => toast({
      title: "Could not open instructor conversation",
      description: getSchoolApiErrorMessage(error),
      variant: "destructive",
    }),
  });

  const reviewCourseAccessRequest = useMutation({
    mutationFn: ({ requestId, decision }: { requestId: string; decision: "approve" | "deny" }) => apiRequest(
      "POST",
      `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/access-requests/${requestId}/review`,
      { decision },
    ),
    onSuccess: async () => {
      await Promise.all([
        invalidateSelectedCourse(),
        queryClient.invalidateQueries({
          queryKey: ["/api/schools", selectedSchoolId, "learning", "courses", selectedCourseId, "access-requests"],
        }),
      ]);
      toast({ title: "Course access request reviewed" });
    },
    onError: (error: Error) => toast({
      title: "Could not review course access request",
      description: getSchoolApiErrorMessage(error),
      variant: "destructive",
    }),
  });

  const updateClassTargets = useMutation({
    mutationFn: () => apiRequest(
      "PUT",
      `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/class-targets`,
      { classIds: courseClassIds },
    ),
    onSuccess: async () => {
      await invalidateSelectedCourse();
      toast({ title: "Course class assignments saved", description: "Students added through a class keep read access for 28 days after leaving it." });
    },
    onError: (error: Error) => toast({ title: "Could not update class assignments", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const updatePrivateModule = useMutation({
    mutationFn: () => {
      if (!moduleEditDraft) throw new Error("Choose a course module to edit");
      return apiRequest(
        "PATCH",
        `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/modules/${moduleEditDraft.id}`,
        {
          title: moduleEditDraft.title,
          sortOrder: Number(moduleEditDraft.sortOrder),
          ...(moduleEditDraft.isLesson ? {
            content: moduleEditDraft.content,
            contentBlocks: moduleEditDraft.contentBlocks,
            videoUrls: moduleEditDraft.videoUrls.split(/\r?\n/).map((video) => video.trim()).filter(Boolean),
          } : {}),
          durationMinutes: Number(moduleEditDraft.durationMinutes),
        },
      );
    },
    onSuccess: async () => {
      await invalidateSelectedCourse();
      setModuleEditDraft(null);
      toast({ title: "Course module saved" });
    },
    onError: (error: Error) => toast({ title: "Could not save module", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const deletePrivateModule = useMutation({
    mutationFn: (moduleId: string) => apiRequest(
      "DELETE",
      `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/modules/${moduleId}`,
    ),
    onSuccess: async () => {
      await invalidateSelectedCourse();
      setSelectedLessonId("");
      setModuleEditDraft(null);
      toast({ title: "Course module deleted", description: "The selected module and its lessons were removed." });
    },
    onError: (error: Error) => toast({ title: "Could not delete module", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const savePrivateQuiz = useMutation({
    mutationFn: () => {
      if (!activeLesson) throw new Error("Choose a lesson to add a quiz");
      const payload: SchoolPrivateCourseQuizSave = {
        title: quizEditor.title,
        passScore: Number(quizEditor.passScore),
        questions: quizEditor.questions,
      };
      return apiRequest(
        "PUT",
        `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/modules/${activeLesson.id}/quiz`,
        payload,
      );
    },
    onSuccess: async () => {
      await invalidateSelectedCourse();
      toast({ title: "Lesson quiz saved", description: "Learners must pass the latest quiz revision to complete this lesson." });
    },
    onError: (error: Error) => toast({ title: "Could not save quiz", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const archivePrivateQuiz = useMutation({
    mutationFn: () => {
      if (!activeLesson) throw new Error("Choose a lesson to archive its quiz");
      return apiRequest(
        "DELETE",
        `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/modules/${activeLesson.id}/quiz`,
      );
    },
    onSuccess: async () => {
      await invalidateSelectedCourse();
      toast({ title: "Lesson quiz archived", description: "Learners may now continue without passing this quiz." });
    },
    onError: (error: Error) => toast({ title: "Could not archive quiz", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const submitPrivateQuiz = useMutation({
    mutationFn: () => {
      if (!activeLesson) throw new Error("Choose a lesson to submit its quiz");
      return apiRequest(
        "POST",
        `/api/schools/${selectedSchoolId}/learning/courses/${selectedCourseId}/modules/${activeLesson.id}/quiz/attempts`,
        { answers: quizAnswers },
      );
    },
    onSuccess: async (result: SchoolPrivateCourseQuizAttemptResult) => {
      setQuizResult(result);
      await invalidateSelectedCourse();
    },
    onError: (error: Error) => toast({ title: "Could not submit quiz", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const updateModule = (moduleId: string, update: Partial<DraftModule>) => {
    setDraftModules((modules) => modules.map((module) => module.id === moduleId ? { ...module, ...update } : module));
  };

  const updateLesson = (moduleId: string, lessonId: string, update: Partial<DraftLesson>) => {
    setDraftModules((modules) => modules.map((module) => module.id === moduleId
      ? { ...module, lessons: module.lessons.map((lesson) => lesson.id === lessonId ? { ...lesson, ...update } : lesson) }
      : module));
  };

  const toggleStudent = (studentId: string) => {
    setStudentIds((selected) => {
      if (selected.includes(studentId)) return selected.filter((id) => id !== studentId);
      if (selected.length >= 500) {
        toast({ title: "Course assignment limit reached", description: "A course can be assigned to no more than 500 individual students.", variant: "destructive" });
        return selected;
      }
      return [...selected, studentId];
    });
  };

  const toggleClass = (classId: string) => {
    setClassIds((selected) => selected.includes(classId)
      ? selected.filter((id) => id !== classId)
      : [...selected, classId]);
  };

  const toggleCourseClass = (classId: string) => {
    setCourseClassIds((selected) => selected.includes(classId)
      ? selected.filter((id) => id !== classId)
      : [...selected, classId]);
  };

  const toggleRosterStudent = (studentId: string) => {
    setRosterStudentIds((selected) => {
      if (selected.includes(studentId)) return selected.filter((id) => id !== studentId);
      if (selected.length >= 500) {
        toast({ title: "Course roster limit reached", description: "A course roster can contain no more than 500 students.", variant: "destructive" });
        return selected;
      }
      return [...selected, studentId];
    });
  };

  const selectLesson = (lessonId: string) => {
    if (!isSchoolStaff && lockedLessonIds.has(lessonId)) {
      toast({
        title: "Lesson locked",
        description: "Pass the previous lesson's quiz to continue.",
        variant: "destructive",
      });
      return;
    }
    setSelectedLessonId(lessonId);
    setQuizAnswers({});
    setQuizResult(null);
  };

  const selectSidebarModule = (moduleId: string) => {
    setModuleSheetOpen(false);
    const selectedModule = courseDetail.data?.modules.find((module) => module.id === moduleId);
    if (!selectedModule) return;
    if (selectedModule.parent_module_id) {
      selectLesson(selectedModule.id);
      return;
    }
    const firstLesson = lessonModules.find((lesson) =>
      lesson.parent_module_id === selectedModule.id
      && (isSchoolStaff || !lockedLessonIds.has(lesson.id)),
    );
    if (firstLesson) selectLesson(firstLesson.id);
  };

  const importCourseRosterCsv = async (file: File) => {
    if (file.size > 1_000_000) throw new Error("Roster CSV must be 1 MB or smaller.");
    const parsed = parseSchoolClassRosterCsv(await file.text());
    const matchedStudents: EligibleStudent[] = await apiRequest(
      "POST",
      `/api/schools/${selectedSchoolId}/learning/students/lookup`,
      { emails: parsed.emails },
    );
    const matchedIds = matchedStudents.map((student) => student.userId);
    const unmatchedEmails = parsed.emails.length - matchedStudents.length;
    const nextRosterIds = Array.from(new Set([...rosterStudentIds, ...matchedIds]));
    if (nextRosterIds.length > 500) {
      setRosterCsvSummary("A course roster can contain no more than 500 students. Remove some selections before importing this CSV.");
      return;
    }
    setRosterStudentIds(nextRosterIds);
    setRosterCsvSummary(
      `${matchedIds.length} eligible student${matchedIds.length === 1 ? "" : "s"} selected; `
      + `${unmatchedEmails} unmatched or ineligible email${unmatchedEmails === 1 ? "" : "s"}; `
      + `${parsed.invalidRows} invalid row${parsed.invalidRows === 1 ? "" : "s"}. Save the assignments to apply changes.`,
    );
  };

  const editSavedModule = (module: SchoolPrivateCourseModule) => {
    setModuleEditDraft({
      id: module.id,
      isLesson: !!module.parent_module_id,
      title: module.title,
      sortOrder: String(module.sort_order),
      content: module.content,
      contentBlocks: module.content_blocks ?? [],
      videoUrls: module.video_urls.join("\n"),
      durationMinutes: String(module.duration_minutes),
    });
  };

  const updateQuizQuestion = (questionId: string, update: Partial<SchoolPrivateCourseQuizQuestion>) => {
    setQuizEditor((editor) => ({
      ...editor,
      questions: editor.questions.map((question) => question.id === questionId ? { ...question, ...update } : question),
    }));
  };

  const updateQuizOption = (questionId: string, optionIndex: number, value: string) => {
    const question = quizEditor.questions.find((item) => item.id === questionId);
    if (!question) return;
    updateQuizQuestion(questionId, {
      options: question.options.map((option, index) => index === optionIndex ? value : option),
    });
  };

  const handleCreateCourse = () => {
    const hasMissingCourseField = !courseTitle.trim() || !courseDescription.trim();
    const hasMissingModuleOrLesson = draftModules.some((module) =>
      !module.title.trim() || !module.lessons.length || module.lessons.some((lesson) => !lesson.title.trim() || !lesson.content.trim()),
    );
    if (hasMissingCourseField || hasMissingModuleOrLesson || (!studentIds.length && !classIds.length)) {
      toast({
        title: "Complete the course details",
        description: "Add a course title and description, a title and explanation for every lesson, and assign at least one student or class.",
        variant: "destructive",
      });
      return;
    }
    createCourse.mutate();
  };

  if (!user) return null;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-primary">School learning</p>
            <h1 className="mt-1 text-3xl font-bold">{isSchoolStaff ? "Private courses" : "School learning"}</h1>
            <p className="mt-2 text-muted-foreground">
              {isSchoolStaff
                ? "School courses use the same interactive lessons as Learnpedia courses, but remain private to assigned students."
                : "View your school courses and resources, or request to join an active class."}
            </p>
          </div>
          <Button asChild variant="outline"><Link href="/schools"><ArrowLeft className="mr-2 h-4 w-4" />My schools</Link></Button>
        </header>

        {schools.isLoading ? <p className="text-muted-foreground">Loading your schools…</p> : null}
        {schools.error ? <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(schools.error)}</p> : null}
        {!schools.isLoading && !schools.data?.length ? (
          <Card><CardContent className="py-8 text-center">
            <School className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <p>You are not currently a member of a school.</p>
            <Button asChild variant="ghost"><Link href="/schools">Join or manage a school</Link></Button>
          </CardContent></Card>
        ) : null}

        {schools.data && schools.data.length > 0 && (
          <>
            <Card>
              <CardContent className="pt-6">
                <Label htmlFor="school-learning-select">School</Label>
                <select
                  id="school-learning-select"
                  className="mt-2 h-10 w-full rounded-md border bg-background px-3 text-sm"
                  value={selectedSchoolId}
                  onChange={(event) => {
                    setSelectedSchoolId(event.currentTarget.value);
                    setSelectedCourseId("");
                    setStudentClassId("");
                    setClassJoinCode("");
                    setActivePanel("courses");
                  }}
                >
                  {schools.data.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
                </select>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-3">
                <nav aria-label="School learning screens" className="flex flex-wrap gap-2">
                  <Button type="button" variant={activePanel === "courses" ? "default" : "outline"} aria-pressed={activePanel === "courses"} onClick={() => setActivePanel("courses")}>
                    {isSchoolStaff ? "Private courses" : "My courses"}
                  </Button>
                  {isSchoolStaff && (
                    <>
                      <Button type="button" variant={activePanel === "create-course" ? "default" : "outline"} aria-pressed={activePanel === "create-course"} onClick={() => setActivePanel("create-course")}>
                        Create a course
                      </Button>
                      <Button type="button" variant={activePanel === "resources" ? "default" : "outline"} aria-pressed={activePanel === "resources"} onClick={() => setActivePanel("resources")}>
                        Resources and classes
                      </Button>
                    </>
                  )}
                  {!isSchoolStaff && (
                    <>
                      <Button type="button" variant={activePanel === "classes" ? "default" : "outline"} aria-pressed={activePanel === "classes"} onClick={() => setActivePanel("classes")}>
                        Join a class
                      </Button>
                      <Button type="button" variant={activePanel === "resources" ? "default" : "outline"} aria-pressed={activePanel === "resources"} onClick={() => setActivePanel("resources")}>
                        My resources
                      </Button>
                    </>
                  )}
                </nav>
              </CardContent>
            </Card>

            {isSchoolStaff && capabilities.error && (
              <Card>
                <CardHeader>
                  <CardTitle>
                    {accessIssue === "subscription" ? "School subscription inactive"
                      : accessIssue === "pro" ? "School Pro is required"
                        : accessIssue === "teacher-seat" ? "Teacher seat required"
                          : accessIssue === "inactive-school" ? "School workspace inactive"
                            : "Could not verify school access"}
                  </CardTitle>
                  <CardDescription>
                    {accessIssue === "subscription"
                      ? "Renew the school subscription to access school resources and staff tools."
                      : accessIssue === "pro"
                        ? "Private courses and course creation require an active School Pro term."
                        : accessIssue === "teacher-seat"
                          ? "Ask your school administrator to assign an active teacher seat."
                          : accessIssue === "inactive-school"
                            ? "Contact your school administrator to reactivate this workspace."
                            : "We could not confirm your access right now. Please try again."}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {selectedSchool?.role === "school_admin" && accessIssue === "subscription" ? (
                    <Button asChild><Link href={`/schools?schoolId=${selectedSchoolId}&section=billing`}>Manage school subscription</Link></Button>
                  ) : accessIssue === null ? (
                    <Button type="button" variant="outline" onClick={() => capabilities.refetch()}>Try again</Button>
                  ) : null}
                </CardContent>
              </Card>
            )}

            {activePanel === "resources" && (!isSchoolStaff || capabilities.isSuccess) && (
              <SchoolLearningResources
                schoolId={selectedSchoolId}
                isStaff={!!isSchoolStaff}
                isSchoolAdmin={selectedSchool?.role === "school_admin"}
                staffAccessReady={!isSchoolStaff || capabilities.isSuccess}
              />
            )}

            {!isSchoolStaff && activePanel === "classes" && (
              <Card>
                <CardHeader>
                  <CardTitle>Request to join a class</CardTitle>
                  <CardDescription>
                    Choose an active class at your school and send a request for administrator approval. School seats are paid for by the school; students are not charged.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {studentClassOptions.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading available classes…</p>}
                  {studentClassOptions.isError && (
                    <div role="alert" className="space-y-2 text-sm text-destructive">
                      <p>{getSchoolApiErrorMessage(studentClassOptions.error)}</p>
                      <Button type="button" variant="outline" size="sm" onClick={() => studentClassOptions.refetch()}>Try again</Button>
                    </div>
                  )}
                  {!studentClassOptions.isLoading && !studentClassOptions.isError && studentClassOptions.data && (
                    <>
                      {!studentClassOptions.data.hasActiveStudentSeat && (
                        <p role="status" className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
                          Ask your school administrator to assign you an active student seat before requesting a class. This uses the school’s capacity and does not require student payment.
                        </p>
                      )}
                      {studentClassOptions.data.classes.length === 0 ? (
                        <p className="text-sm text-muted-foreground">There are no active classes available at this school yet.</p>
                      ) : (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                          <div className="flex-1 space-y-2">
                            <Label htmlFor="student-class-select">Available classes</Label>
                            <select
                              id="student-class-select"
                              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                              value={studentClassId}
                              onChange={(event) => setStudentClassId(event.currentTarget.value)}
                            >
                              <option value="">Select a class</option>
                              {availableStudentClasses.map((schoolClass) => (
                                <option key={schoolClass.id} value={schoolClass.id}>
                                  {schoolClass.name} · {schoolClass.academic_year}
                                </option>
                              ))}
                            </select>
                          </div>
                          <Button
                            type="button"
                            disabled={!studentClassId || !studentClassOptions.data.hasActiveStudentSeat || requestClassJoin.isPending}
                            onClick={() => requestClassJoin.mutate(studentClassId)}
                          >
                            {requestClassJoin.isPending ? "Sending request…" : "Request to join"}
                          </Button>
                        </div>
                      )}
                      {pendingStudentClasses.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                          Awaiting approval: {pendingStudentClasses.map((schoolClass) => `${schoolClass.name} · ${schoolClass.academic_year}`).join(", ")}.
                        </p>
                      )}
                      {joinedStudentClasses.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                          Your classes: {joinedStudentClasses.map((schoolClass) => `${schoolClass.name} · ${schoolClass.academic_year}`).join(", ")}.
                        </p>
                      )}
                    </>
                  )}

                  <section className="space-y-3 border-t pt-4">
                    <div>
                      <h3 className="font-medium">Have a class request code?</h3>
                      <p className="text-sm text-muted-foreground">You can also use a code shared by your school administrator.</p>
                    </div>
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <Input
                        aria-label="Class join request code"
                        value={classJoinCode}
                        onChange={(event) => setClassJoinCode(event.currentTarget.value.toUpperCase())}
                        placeholder="Enter class request code"
                        autoComplete="off"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="shrink-0"
                        disabled={!classJoinCode.trim() || studentClassOptions.isLoading || !studentClassOptions.data?.hasActiveStudentSeat || requestClassJoinByCode.isPending}
                        onClick={() => requestClassJoinByCode.mutate()}
                      >
                        {requestClassJoinByCode.isPending ? "Sending request…" : "Request with code"}
                      </Button>
                    </div>
                  </section>
                </CardContent>
              </Card>
            )}

            {isSchoolStaff && activePanel === "create-course" && !isSchoolPro && !capabilities.error && (
              <Card>
                <CardHeader>
                  <CardTitle>{capabilities.isLoading ? "Checking school plan" : "School Pro is required"}</CardTitle>
                  <CardDescription>
                    {capabilities.isLoading
                      ? "Confirming your school subscription before showing course tools."
                      : "Creating and managing private courses requires an active School Pro term."}
                  </CardDescription>
                </CardHeader>
                {!capabilities.isLoading && selectedSchool?.role === "school_admin" && (
                  <CardContent>
                    <Button asChild><Link href={`/schools?schoolId=${selectedSchoolId}&section=billing`}>View plans and billing</Link></Button>
                  </CardContent>
                )}
              </Card>
            )}

            {isSchoolPro && activePanel === "create-course" && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Plus className="h-5 w-5" />Create a private course</CardTitle>
                  <CardDescription>
                    Available to School Pro staff. Assign eligible students, active classes, or both. Quizzes are expected for each lesson by default but remain optional; each quiz needs at least 5 questions, and passing one unlocks later lessons.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <Button
                    disabled={createCourse.isPending || eligibleStudents.isLoading || schoolClasses.isLoading || (!studentIds.length && !classIds.length)}
                    onClick={handleCreateCourse}
                  >
                    {createCourse.isPending ? "Creating course…" : "Create and assign course"}
                  </Button>
                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="grid gap-2 text-sm font-medium">Course title
                      <Input value={courseTitle} maxLength={200} onChange={(event) => setCourseTitle(event.currentTarget.value)} />
                    </label>
                    <label className="grid gap-2 text-sm font-medium">Short description
                      <Input value={courseDescription} maxLength={2000} onChange={(event) => setCourseDescription(event.currentTarget.value)} />
                    </label>
                  </div>
                  <div className="space-y-4">
                    {draftModules.map((module, moduleIndex) => (
                      <section key={module.id} className="space-y-4 rounded-lg border p-4">
                        <div className="flex items-end gap-3">
                          <label className="grid flex-1 gap-2 text-sm font-medium">Module {moduleIndex + 1} title
                            <Input value={module.title} maxLength={200} onChange={(event) => updateModule(module.id, { title: event.currentTarget.value })} />
                          </label>
                          {draftModules.length > 1 && (
                            <Button type="button" variant="ghost" size="icon" aria-label={`Remove module ${moduleIndex + 1}`} onClick={() => setDraftModules((items) => items.filter((item) => item.id !== module.id))}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                        {module.lessons.map((lesson, lessonIndex) => (
                          <section key={lesson.id} className="space-y-3 rounded-md bg-muted/30 p-4">
                            <div className="flex items-end gap-3">
                              <label className="grid flex-1 gap-2 text-sm font-medium">Lesson {lessonIndex + 1} title
                                <Input value={lesson.title} maxLength={200} onChange={(event) => updateLesson(module.id, lesson.id, { title: event.currentTarget.value })} />
                              </label>
                              {module.lessons.length > 1 && (
                                <Button type="button" variant="ghost" size="icon" aria-label={`Remove lesson ${lessonIndex + 1}`} onClick={() => updateModule(module.id, { lessons: module.lessons.filter((item) => item.id !== lesson.id) })}>
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                            <QuizMarkdownEditor
                              value={lesson.content}
                              maxLength={30_000}
                              placeholder="Write the lesson explanation. Markdown formatting is supported."
                              enableVideoInsert
                              onChange={(content) => updateLesson(module.id, lesson.id, { content })}
                            />
                            <LessonContentBlockEditor
                              value={lesson.contentBlocks}
                              onChange={(contentBlocks) => updateLesson(module.id, lesson.id, { contentBlocks })}
                            />
                          </section>
                        ))}
                        <Button type="button" variant="outline" size="sm" onClick={() => updateModule(module.id, { lessons: [...module.lessons, createLesson()] })}>
                          <Plus className="mr-2 h-4 w-4" />Add lesson
                        </Button>
                      </section>
                    ))}
                    <Button type="button" variant="outline" onClick={() => setDraftModules((modules) => [...modules, createModule()])}>
                      <Plus className="mr-2 h-4 w-4" />Add module
                    </Button>
                  </div>

                  <fieldset className="space-y-2">
                    <legend className="text-sm font-semibold">Assign to individual students (optional)</legend>
                    <label className="grid gap-2 text-sm font-medium">
                      Search eligible students
                      <Input
                        value={studentSearch}
                        onChange={(event) => {
                          setStudentSearch(event.currentTarget.value);
                          setStudentPage(0);
                        }}
                        placeholder="Search by name or email"
                      />
                    </label>
                    <p className="text-xs text-muted-foreground">
                      {studentIds.length} selected · {eligibleStudents.data?.total ?? 0} eligible students
                    </p>
                    {eligibleStudents.isLoading && <p className="text-sm text-muted-foreground">Loading eligible students…</p>}
                    {eligibleStudents.error && <p className="text-sm text-destructive">{getSchoolApiErrorMessage(eligibleStudents.error)}</p>}
                    {!eligibleStudents.isLoading && !eligibleStudents.error && eligibleStudents.data?.total === 0 && (
                      <p className="text-sm text-muted-foreground">
                        {studentSearch.trim()
                          ? "No eligible students match that search."
                          : "No eligible students yet. Add members and assign student seats in My schools first."}
                      </p>
                    )}
                    <div className="grid gap-2 sm:grid-cols-2">
                      {eligibleStudentRows.map((student) => (
                        <label key={student.userId} className="flex items-center gap-2 rounded-md border p-3 text-sm">
                          <input
                            type="checkbox"
                            checked={studentIds.includes(student.userId)}
                            disabled={!studentIds.includes(student.userId) && studentIds.length >= 500}
                            onChange={() => toggleStudent(student.userId)}
                          />
                          <span className="min-w-0">
                            <span className="block truncate">{student.fullName}</span>
                            <span className="block truncate text-xs text-muted-foreground">{student.email}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    {!!eligibleStudents.data?.total && (
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-xs text-muted-foreground">
                          Showing {eligibleStudents.data.offset + 1}–
                          {Math.min(eligibleStudents.data.offset + STUDENT_PICKER_PAGE_SIZE, eligibleStudents.data.total)} of {eligibleStudents.data.total}
                        </p>
                        <div className="flex gap-2">
                          <Button type="button" size="sm" variant="outline" disabled={pickerDisplayPage === 0 || eligibleStudents.isFetching} onClick={() => setStudentPage(pickerDisplayPage - 1)}>
                            Previous
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={(pickerDisplayPage + 1) * STUDENT_PICKER_PAGE_SIZE >= eligibleStudents.data.total || eligibleStudents.isFetching}
                            onClick={() => setStudentPage(pickerDisplayPage + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                    )}
                  </fieldset>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-semibold">Assign to classes (optional)</legend>
                    {schoolClasses.isLoading && <p className="text-sm text-muted-foreground">Loading classes…</p>}
                    {schoolClasses.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(schoolClasses.error)}</p>}
                    {!schoolClasses.isLoading && !schoolClasses.error && !schoolClasses.data?.some((schoolClass) => schoolClass.status === "active") && (
                      <p className="text-sm text-muted-foreground">Create an active school class before assigning a course to a class.</p>
                    )}
                    <div className="grid gap-2 sm:grid-cols-2">
                      {schoolClasses.data?.filter((schoolClass) => schoolClass.status === "active").map((schoolClass) => (
                        <label key={schoolClass.id} className="flex items-center gap-2 rounded-md border p-3 text-sm">
                          <input type="checkbox" checked={classIds.includes(schoolClass.id)} onChange={() => toggleClass(schoolClass.id)} />
                          {schoolClass.name} · {schoolClass.academic_year} ({schoolClass.student_ids?.length ?? 0} students)
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </CardContent>
              </Card>
            )}

            {activePanel === "courses" && (
              <>
            {courses.isLoading && <p className="text-muted-foreground">Loading private courses…</p>}
            {courses.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(courses.error)}</p>}
            {isSchoolStaff && capabilities.data?.plan === "basic" && (
              <Card>
                <CardHeader>
                  <CardTitle>Private courses are a School Pro feature</CardTitle>
                  <CardDescription>School Basic remains available for school resources and assignments. Upgrade to Pro for complete private courses.</CardDescription>
                </CardHeader>
                {selectedSchool?.role === "school_admin" && (
                  <CardContent>
                    <Button asChild><Link href={`/schools?schoolId=${selectedSchoolId}&section=billing`}>View plans and billing</Link></Button>
                  </CardContent>
                )}
              </Card>
            )}
            {!courses.isLoading && !courses.error && !courses.data?.length && (!isSchoolStaff || isSchoolPro) && (
              <Card><CardContent className="py-8 text-center text-muted-foreground">
                <BookOpen className="mx-auto mb-3 h-8 w-8" />
                {isSchoolStaff
                  ? "No private courses are available. An active School Pro term is required to create them."
                  : "Your school has not published any private courses yet."}
              </CardContent></Card>
            )}

            {!!courses.data?.length && (
              <div className={isSchoolStaff ? "grid gap-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)]" : "space-y-5"}>
                {(!selectedCourseId || isSchoolStaff) && <Card>
                  <CardHeader>
                    <CardTitle>{isSchoolStaff ? "Private courses" : "Courses for schools"}</CardTitle>
                    {!isSchoolStaff && <CardDescription>Request access to school courses. Your school administrator reviews each request.</CardDescription>}
                  </CardHeader>
                  <CardContent className={isSchoolStaff ? "space-y-2" : "grid gap-5 sm:grid-cols-2"}>
                    {isSchoolStaff
                      ? courses.data.map((course) => (
                        <Button
                          key={course.id}
                          type="button"
                          variant={selectedCourseId === course.id ? "secondary" : "outline"}
                          className="h-auto w-full justify-start whitespace-normal py-3 text-left"
                          onClick={() => {
                            setSelectedCourseId(course.id);
                            setSelectedLessonId("");
                            setEditingCourse(false);
                            setModuleEditDraft(null);
                          }}
                        >
                          <span>
                            <span className="block font-semibold">{course.title}</span>
                            <span className="mt-1 block text-xs font-normal opacity-80">{course.description}</span>
                            {course.status === "archived" && <span className="mt-1 block text-xs font-semibold">Archived</span>}
                          </span>
                        </Button>
                      ))
                      : courses.data.map((course) => {
                        const access = course.student_access ?? "available";
                        const accessLabel = access === "assigned"
                          ? "Assigned"
                          : access === "pending"
                            ? "Request pending"
                            : access === "seat_required"
                              ? "Student seat required"
                              : "Available to request";
                        return (
                          <Card key={course.id} className="overflow-hidden border-card-border transition-all hover-elevate">
                            <div className="relative flex aspect-video items-center justify-center bg-gradient-to-br from-primary/20 to-accent/20">
                              <BookOpen className="h-12 w-12 text-primary/70" aria-hidden="true" />
                              <Badge variant={access === "assigned" ? "secondary" : "outline"} className="absolute right-3 top-3 bg-background/90">
                                {accessLabel}
                              </Badge>
                            </div>
                            <CardHeader className="pb-3">
                              <CardTitle className="text-xl">{course.title}</CardTitle>
                              <CardDescription className="line-clamp-3 text-sm leading-relaxed">{course.description}</CardDescription>
                              {course.status === "archived" && (
                                <p className="text-xs text-muted-foreground">Archived — existing course access may remain available during its grace period.</p>
                              )}
                            </CardHeader>
                            <CardFooter className="flex-col items-stretch gap-2 pt-3">
                              {access === "assigned" ? (
                                <Button
                                  type="button"
                                  className="w-full gap-2"
                                  onClick={() => {
                                    setSelectedCourseId(course.id);
                                    setSelectedLessonId("");
                                  }}
                                >
                                  <BookOpen className="h-4 w-4" />
                                  {selectedCourseId === course.id ? "Continue learning" : "Open course"}
                                </Button>
                              ) : access === "pending" ? (
                                <Button type="button" className="w-full" variant="outline" disabled>Request pending</Button>
                              ) : access === "seat_required" ? (
                                <>
                                  <Button type="button" className="w-full" variant="outline" disabled>Student seat required</Button>
                                  <p className="text-xs text-muted-foreground">Ask your school administrator to assign your school-funded student seat first.</p>
                                </>
                              ) : (
                                <Button
                                  type="button"
                                  className="w-full"
                                  variant="outline"
                                  disabled={requestCourseAccess.isPending}
                                  onClick={() => requestCourseAccess.mutate(course.id)}
                                >
                                  {requestCourseAccess.isPending ? "Sending request…" : "Request access"}
                                </Button>
                              )}
                            </CardFooter>
                          </Card>
                        );
                      })}
                  </CardContent>
                </Card>}

                {(isSchoolStaff || !!selectedCourseId) && <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                          {!isSchoolStaff && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="-ml-2 mb-2"
                              onClick={() => {
                                setSelectedCourseId("");
                                setSelectedLessonId("");
                              }}
                            >
                              <ArrowLeft className="mr-2 h-4 w-4" />Courses for schools
                            </Button>
                          )}
                        <CardTitle>{courseDetail.data?.course.title ?? "Course lessons"}</CardTitle>
                        <CardDescription>{courseDetail.data?.course.description}</CardDescription>
                        {courseDetail.data?.course.status === "archived" && (
                          <p className="mt-2 text-sm font-medium text-amber-700 dark:text-amber-400">Archived — rostered students retain read access for up to 28 days.</p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {!isSchoolStaff && courseDetail.data && courseDetail.data.course.created_by !== user?.id && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={openSchoolInstructorConversation.isPending}
                              onClick={() => openSchoolInstructorConversation.mutate()}
                            >
                              <MessageCircle className="mr-2 h-4 w-4" />
                              {openSchoolInstructorConversation.isPending ? "Opening conversation…" : "Message instructor"}
                            </Button>
                          )}
                        {isSchoolStaff && courseDetail.data && (
                        <>
                          <Button type="button" variant="outline" size="sm" onClick={() => setEditingCourse((editing) => !editing)}>
                            <Pencil className="mr-2 h-4 w-4" />Edit details
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={updateCourseStatus.isPending}
                            onClick={() => {
                              const nextStatus = courseDetail.data!.course.status === "archived" ? "published" : "archived";
                              if (nextStatus === "archived" && !window.confirm("Archive this course? Rostered students retain read access for up to 28 days.")) return;
                              updateCourseStatus.mutate(nextStatus);
                            }}
                          >
                            {courseDetail.data.course.status === "archived"
                              ? <><ArchiveRestore className="mr-2 h-4 w-4" />Restore</>
                              : <><Archive className="mr-2 h-4 w-4" />Archive</>}
                          </Button>
                        </>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {courseDetail.isLoading && <p className="text-sm text-muted-foreground">Loading course…</p>}
                    {courseDetail.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(courseDetail.error)}</p>}
                    {courseDetail.data && (
                      <div className={isSchoolStaff ? "space-y-5" : "grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]"}>
                        {!isSchoolStaff && (
                          <div className="hidden lg:block">
                            <ModuleSidebar
                              modules={sidebarModules}
                              activeModuleId={activeLesson?.id}
                              onSelect={selectSidebarModule}
                            />
                          </div>
                        )}
                        <div className="min-w-0 space-y-5">
                        {editingCourse && isSchoolStaff && (
                          <section className="space-y-3 rounded-lg border p-4">
                            <div className="flex gap-2">
                              <Button type="button" disabled={updateCourse.isPending} onClick={() => updateCourse.mutate()}>
                                {updateCourse.isPending ? "Saving…" : "Save details"}
                              </Button>
                              <Button type="button" variant="outline" onClick={() => setEditingCourse(false)}>Cancel</Button>
                            </div>
                            <label className="grid gap-2 text-sm font-medium">Course title
                              <Input value={courseEditTitle} maxLength={200} onChange={(event) => setCourseEditTitle(event.currentTarget.value)} />
                            </label>
                            <label className="grid gap-2 text-sm font-medium">Description
                              <Textarea value={courseEditDescription} maxLength={2000} onChange={(event) => setCourseEditDescription(event.currentTarget.value)} />
                            </label>
                          </section>
                        )}
                        {isSchoolStaff && (
                          <fieldset className="space-y-3 rounded-lg border p-4">
                            <legend className="px-1 text-sm font-semibold">Assigned students</legend>
                            <p className="text-sm text-muted-foreground">
                              Add existing students with active school seats. CSV import only matches existing eligible student emails; it does not create accounts or assign seats.
                            </p>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="space-y-2">
                                <Label htmlFor="course-roster-search">Find a student</Label>
                                <Input
                                  id="course-roster-search"
                                  value={rosterSearch}
                                  onChange={(event) => {
                                    setRosterSearch(event.currentTarget.value);
                                    setRosterPage(0);
                                  }}
                                  placeholder="Search by name or email"
                                />
                              </div>
                              <div className="space-y-2">
                                <Label htmlFor="course-roster-csv">Bulk add from CSV</Label>
                                <Input
                                  id="course-roster-csv"
                                  type="file"
                                  accept=".csv,text/csv"
                                  disabled={eligibleStudents.isLoading}
                                  onChange={(event) => {
                                    const selectedFile = event.currentTarget.files?.[0];
                                    if (selectedFile) {
                                      void importCourseRosterCsv(selectedFile).catch((error: unknown) => {
                                        toast({
                                          title: "Could not read roster CSV",
                                          description: getSchoolApiErrorMessage(error),
                                          variant: "destructive",
                                        });
                                      });
                                    }
                                    event.currentTarget.value = "";
                                  }}
                                />
                                <p className="text-xs text-muted-foreground">One email per row, or include an “email” column. Review matches before saving.</p>
                              </div>
                            </div>
                            {rosterCsvSummary && <p role="status" className="text-sm text-muted-foreground">{rosterCsvSummary}</p>}
                            <div className="flex flex-wrap items-center gap-3">
                              <Button type="button" disabled={updateRoster.isPending} onClick={() => updateRoster.mutate()}>
                                {updateRoster.isPending ? "Saving assignments…" : "Save student assignments"}
                              </Button>
                              <p className="text-sm text-muted-foreground">{rosterStudentIds.length} students selected</p>
                            </div>
                            {eligibleStudents.isLoading && <p className="text-sm text-muted-foreground">Loading eligible students…</p>}
                            {eligibleStudents.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(eligibleStudents.error)}</p>}
                            {!eligibleStudents.isLoading && !eligibleStudents.error && eligibleStudents.data?.total === 0 && !rosterSearch.trim() && (
                              <div className="space-y-2">
                                <p className="text-sm text-muted-foreground">No eligible students are available yet. Add students as school members and assign their school-funded student seats first.</p>
                                {selectedSchool?.role === "school_admin" && (
                                  <Button asChild size="sm" variant="outline">
                                    <Link href={`/schools?schoolId=${selectedSchoolId}&section=members`}>Manage members and seats</Link>
                                  </Button>
                                )}
                              </div>
                            )}
                            {!eligibleStudents.isLoading && !eligibleStudents.error && eligibleStudents.data?.total === 0 && !!rosterSearch.trim() && (
                              <p className="text-sm text-muted-foreground">No students match that search.</p>
                            )}
                            <div className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
                              {eligibleStudentRows.map((student) => (
                                <label key={student.userId} className="flex items-center gap-2 rounded-md border p-3 text-sm">
                                  <input
                                    type="checkbox"
                                    checked={rosterStudentIds.includes(student.userId)}
                                    disabled={!rosterStudentIds.includes(student.userId) && rosterStudentIds.length >= 500}
                                    onChange={() => toggleRosterStudent(student.userId)}
                                  />
                                  <span className="min-w-0">
                                    <span className="block truncate">{student.fullName}</span>
                                    <span className="block truncate text-xs text-muted-foreground">{student.email}</span>
                                  </span>
                                </label>
                              ))}
                            </div>
                            {!!eligibleStudents.data?.total && (
                              <div className="flex items-center justify-between gap-3">
                                <p className="text-xs text-muted-foreground">
                                  Showing {eligibleStudents.data.offset + 1}–
                                  {Math.min(eligibleStudents.data.offset + STUDENT_PICKER_PAGE_SIZE, eligibleStudents.data.total)} of {eligibleStudents.data.total}
                                </p>
                                <div className="flex gap-2">
                                  <Button type="button" size="sm" variant="outline" disabled={pickerDisplayPage === 0 || eligibleStudents.isFetching} onClick={() => setRosterPage(pickerDisplayPage - 1)}>
                                    Previous
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={(pickerDisplayPage + 1) * STUDENT_PICKER_PAGE_SIZE >= eligibleStudents.data.total || eligibleStudents.isFetching}
                                    onClick={() => setRosterPage(pickerDisplayPage + 1)}
                                  >
                                    Next
                                  </Button>
                                </div>
                              </div>
                            )}
                            <p className="text-xs text-muted-foreground">Removing a student from this roster retains read access for 28 days.</p>
                          </fieldset>
                        )}
                        {isSchoolAdmin && (
                          <section className="space-y-3 rounded-lg border p-4">
                            <div>
                              <h3 className="font-semibold">Course access requests</h3>
                              <p className="text-sm text-muted-foreground">
                                Approving adds the student to this course roster. It does not assign a school seat; the student must already have an active seat.
                              </p>
                              {courseDetail.data.course.status === "archived" && (
                                <p className="text-sm text-amber-700 dark:text-amber-400">Restore this course before approving requests. You can still decline them.</p>
                              )}
                            </div>
                            {courseAccessRequests.isLoading && <p className="text-sm text-muted-foreground">Loading requests…</p>}
                            {courseAccessRequests.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(courseAccessRequests.error)}</p>}
                            {!courseAccessRequests.isLoading && !courseAccessRequests.error && !courseAccessRequests.data?.length && (
                              <p className="text-sm text-muted-foreground">There are no pending requests for this course.</p>
                            )}
                            <div className="space-y-2">
                              {courseAccessRequests.data?.map((request) => (
                                <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                                  <div className="min-w-0">
                                    <p className="font-medium">{request.student_name}</p>
                                    <p className="truncate text-sm text-muted-foreground">{request.student_email}</p>
                                    <p className="text-xs text-muted-foreground">Requested {new Date(request.requested_at).toLocaleDateString()}</p>
                                  </div>
                                  <div className="flex gap-2">
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={reviewCourseAccessRequest.isPending || courseDetail.data?.course.status !== "published"}
                                      onClick={() => reviewCourseAccessRequest.mutate({ requestId: request.id, decision: "approve" })}
                                    >
                                      Approve
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={reviewCourseAccessRequest.isPending}
                                      onClick={() => reviewCourseAccessRequest.mutate({ requestId: request.id, decision: "deny" })}
                                    >
                                      Decline
                                    </Button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </section>
                        )}
                        {isSchoolStaff && (
                          <fieldset className="space-y-3 rounded-lg border p-4">
                            <legend className="px-1 text-sm font-semibold">Assigned classes</legend>
                            <Button type="button" disabled={updateClassTargets.isPending || schoolClasses.isLoading} onClick={() => updateClassTargets.mutate()}>
                              {updateClassTargets.isPending ? "Saving class assignments…" : "Save class assignments"}
                            </Button>
                            {schoolClasses.isLoading && <p className="text-sm text-muted-foreground">Loading classes…</p>}
                            {schoolClasses.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(schoolClasses.error)}</p>}
                            {!schoolClasses.isLoading && !schoolClasses.error && !schoolClasses.data?.length && (
                              <p className="text-sm text-muted-foreground">Create a school class before assigning courses by class.</p>
                            )}
                            <div className="grid gap-2 sm:grid-cols-2">
                              {schoolClasses.data?.map((schoolClass) => {
                                const isSelected = courseClassIds.includes(schoolClass.id);
                                return (
                                  <label key={schoolClass.id} className="flex items-center gap-2 rounded-md border p-3 text-sm">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      disabled={schoolClass.status !== "active" && !isSelected}
                                      onChange={() => toggleCourseClass(schoolClass.id)}
                                    />
                                    {schoolClass.name} · {schoolClass.academic_year}
                                    {schoolClass.status === "archived" ? " (archived)" : ""}
                                  </label>
                                );
                              })}
                            </div>
                            <p className="text-xs text-muted-foreground">Class membership grants access dynamically. Removing a class, archiving it, or removing a student from it starts a 28-day read grace period.</p>
                          </fieldset>
                        )}
                        {isSchoolStaff && (
                          <section className="space-y-3 rounded-lg border p-4">
                            <h3 className="font-semibold">Student progress</h3>
                            {courseProgress.isLoading && <p className="text-sm text-muted-foreground">Loading student progress…</p>}
                            {courseProgress.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(courseProgress.error)}</p>}
                            {!courseProgress.isLoading && !courseProgress.error && !courseProgress.data?.students.length && (
                              <p className="text-sm text-muted-foreground">No currently assigned students have progress to report.</p>
                            )}
                            <div className="space-y-3">
                              {courseProgress.data?.students.map((student) => (
                                <details key={student.studentId} className="rounded-md border p-3">
                                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                                    <span className="font-medium">{student.fullName}</span>
                                    <span className="text-sm text-muted-foreground">
                                      {student.completedLessons}/{student.totalLessons} lessons · {student.progressPercent}%
                                    </span>
                                  </summary>
                                  <div className="mt-3 space-y-2">
                                    {student.lessons.map((lesson) => (
                                      <div key={lesson.moduleId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                        <span className="flex items-center gap-2">
                                          {lesson.completedAt
                                            ? <CheckCircle2 className="h-4 w-4 text-green-600" />
                                            : <span className="h-4 w-4 rounded-full border" />}
                                          {lesson.title}
                                        </span>
                                        <span className="text-muted-foreground">
                                          {lesson.latestScore !== null && lesson.latestTotal !== null
                                            ? `Quiz ${lesson.latestScore}/${lesson.latestTotal}${lesson.latestPassed ? " · passed" : ""} · ${lesson.quizAttemptCount} attempt${lesson.quizAttemptCount === 1 ? "" : "s"}`
                                            : lesson.completedAt ? "Completed" : "Not started"}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </details>
                              ))}
                            </div>
                          </section>
                        )}
                        {isSchoolStaff && <nav aria-label="Course lessons" className="space-y-3">
                          {courseRootModules.map((module) => (
                            <div key={module.id} className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="font-semibold">{module.sort_order}. {module.title}</h3>
                                {isSchoolStaff && (
                                  <div className="flex gap-2">
                                    <Button type="button" variant="ghost" size="sm" onClick={() => editSavedModule(module)}>
                                      <Pencil className="mr-1 h-4 w-4" />Edit
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      disabled={deletePrivateModule.isPending}
                                      onClick={() => {
                                        const hasLessons = courseDetail.data!.modules.some((item) => item.parent_module_id === module.id);
                                        const warning = hasLessons ? " Its lessons will also be deleted." : "";
                                        if (window.confirm(`Delete "${module.title}"?${warning} This cannot be undone.`)) {
                                          deletePrivateModule.mutate(module.id);
                                        }
                                      }}
                                    >
                                      <Trash2 className="mr-1 h-4 w-4" />Delete
                                    </Button>
                                  </div>
                                )}
                              </div>
                              {lessonModules.filter((lesson) => lesson.parent_module_id === module.id).map((lesson) => (
                                <div key={lesson.id} className="flex items-center gap-2">
                                  <Button type="button" variant={activeLesson?.id === lesson.id ? "secondary" : "ghost"} className="flex-1 justify-start text-left" onClick={() => selectLesson(lesson.id)}>
                                    {lesson.sort_order}. {lesson.title}
                                  </Button>
                                  {isSchoolStaff && (
                                    <>
                                      <Button type="button" variant="ghost" size="icon" aria-label={`Edit ${lesson.title}`} onClick={() => editSavedModule(lesson)}>
                                        <Pencil className="h-4 w-4" />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`Delete ${lesson.title}`}
                                        disabled={deletePrivateModule.isPending}
                                        onClick={() => {
                                          const isLastLesson = courseDetail.data!.modules.filter((item) => item.parent_module_id === lesson.parent_module_id).length === 1;
                                          const warning = isLastLesson ? " This is its module's final lesson, so the empty parent module will also be deleted." : "";
                                          if (window.confirm(`Delete lesson "${lesson.title}"?${warning} This cannot be undone.`)) {
                                            deletePrivateModule.mutate(lesson.id);
                                          }
                                        }}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </>
                                  )}
                                </div>
                              ))}
                            </div>
                          ))}
                        </nav>}
                        {moduleEditDraft && isSchoolStaff && (
                          <section className="space-y-3 rounded-lg border p-4">
                            <h3 className="font-semibold">{moduleEditDraft.isLesson ? "Edit lesson" : "Edit module"}</h3>
                            <label className="grid gap-2 text-sm font-medium">Title
                              <Input value={moduleEditDraft.title} maxLength={200} onChange={(event) => setModuleEditDraft({ ...moduleEditDraft, title: event.currentTarget.value })} />
                            </label>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <label className="grid gap-2 text-sm font-medium">Order
                                <Input type="number" min={1} max={1000} value={moduleEditDraft.sortOrder} onChange={(event) => setModuleEditDraft({ ...moduleEditDraft, sortOrder: event.currentTarget.value })} />
                              </label>
                              <label className="grid gap-2 text-sm font-medium">Duration (minutes)
                                <Input type="number" min={1} max={1000} value={moduleEditDraft.durationMinutes} onChange={(event) => setModuleEditDraft({ ...moduleEditDraft, durationMinutes: event.currentTarget.value })} />
                              </label>
                            </div>
                            {moduleEditDraft.isLesson && (
                              <>
                                <QuizMarkdownEditor
                                  value={moduleEditDraft.content}
                                  maxLength={30_000}
                                  placeholder="Write the lesson explanation. Markdown formatting is supported."
                                  enableVideoInsert
                                  onChange={(content) => setModuleEditDraft({ ...moduleEditDraft, content })}
                                />
                                <LessonContentBlockEditor
                                  value={moduleEditDraft.contentBlocks}
                                  onChange={(contentBlocks) => setModuleEditDraft({ ...moduleEditDraft, contentBlocks })}
                                />
                                <label className="grid gap-2 text-sm font-medium">Additional YouTube videos (shown after the lesson)
                                  <Textarea
                                    value={moduleEditDraft.videoUrls}
                                    onChange={(event) => setModuleEditDraft({ ...moduleEditDraft, videoUrls: event.currentTarget.value })}
                                  />
                                </label>
                              </>
                            )}
                            <div className="flex gap-2">
                              <Button type="button" disabled={updatePrivateModule.isPending} onClick={() => updatePrivateModule.mutate()}>
                                {updatePrivateModule.isPending ? "Saving…" : "Save module"}
                              </Button>
                              <Button type="button" variant="outline" onClick={() => setModuleEditDraft(null)}>Cancel</Button>
                            </div>
                          </section>
                        )}
                        {activeLesson && (
                          <>
                          {!isSchoolStaff && (
                            <div className="flex items-center justify-between gap-3 lg:hidden">
                              <Sheet open={isModuleSheetOpen} onOpenChange={setModuleSheetOpen}>
                                <SheetTrigger asChild>
                                  <Button type="button" variant="outline" className="gap-2" aria-label="Open course modules">
                                    <Menu className="h-4 w-4" />Modules
                                  </Button>
                                </SheetTrigger>
                                <SheetContent side="left" className="flex w-[min(20rem,85vw)] flex-col gap-4 overflow-y-auto p-4 sm:max-w-sm">
                                  <SheetHeader className="pr-8">
                                    <SheetTitle>Course modules</SheetTitle>
                                  </SheetHeader>
                                  <div className="min-h-0 flex-1 overflow-y-auto">
                                    <ModuleSidebar
                                      modules={sidebarModules}
                                      activeModuleId={activeLesson.id}
                                      onSelect={selectSidebarModule}
                                    />
                                  </div>
                                </SheetContent>
                              </Sheet>
                              <p className="text-sm text-muted-foreground" aria-live="polite">
                                Lesson {activeLessonIndex + 1} of {lessonModules.length}
                              </p>
                            </div>
                          )}
                          <article className="lesson-content-area space-y-4 border-t pt-5">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                {activeModule && <p className="text-sm text-muted-foreground">{activeModule.title}</p>}
                                <h2 className="text-xl font-bold">{activeLesson.title}</h2>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <LessonPdfButton label="Print / save as PDF" />
                                {!isSchoolStaff && user && selectedSchoolId && selectedCourseId && (
                                  <OfflineLessonControls
                                    ownerUserId={user.id}
                                    source={{
                                      kind: "school",
                                      schoolId: selectedSchoolId,
                                      courseId: selectedCourseId,
                                      moduleId: activeLesson.id,
                                    }}
                                    offlineSheetKey={`school-${selectedSchoolId}-${selectedCourseId}-${activeLesson.id}`}
                                    content={activeLesson.content}
                                    contentBlocks={activeLesson.content_blocks}
                                  />
                                )}
                              </div>
                            </div>
                            <LessonContentMetadata
                              blocks={activeLesson.content_blocks}
                              placement="objective"
                              idPrefix={`school-lesson-${activeLesson.id}`}
                            />
                            <LessonSpeechControls
                              source={lessonContentForSpeech(activeLesson.content, activeLesson.content_blocks)}
                            />
                            <LessonContentRenderer
                              source={activeLesson.content}
                              title={activeLesson.title}
                              enableImageLightbox
                            />
                            <LessonContentBlocks blocks={activeLesson.content_blocks} />
                            <LessonContentMetadata
                              blocks={activeLesson.content_blocks}
                              placement="supplementary"
                              idPrefix={`school-lesson-${activeLesson.id}`}
                            />
                            <div className="no-print">
                              <LessonVideoList videos={activeLesson.video_urls ?? []} title={activeLesson.title} />
                            </div>
                            <LessonContentPrintSheet
                              title={activeLesson.title}
                              content={activeLesson.content}
                              blocks={activeLesson.content_blocks}
                              videos={activeLesson.video_urls ?? []}
                              offlineSheetKey={`school-${selectedSchoolId}-${selectedCourseId}-${activeLesson.id}`}
                            />
                            {isSchoolStaff ? (
                              <section className="no-print space-y-4 rounded-lg border p-4">
                                <div>
                                  <h3 className="font-semibold">Lesson quiz</h3>
                                  <p className="text-sm text-muted-foreground">
                                    Add at least 5 questions. Learners must pass to unlock the next lesson; saving changes creates a new quiz revision.
                                  </p>
                                </div>
                                {activeQuiz?.status === "archived" && (
                                  <p className="text-sm text-amber-700 dark:text-amber-400">This quiz is archived. Saving it again will publish a new revision.</p>
                                )}
                                <label className="grid gap-2 text-sm font-medium">Quiz title
                                  <Input value={quizEditor.title} maxLength={200} onChange={(event) => setQuizEditor((editor) => ({ ...editor, title: event.currentTarget.value }))} />
                                </label>
                                <label className="grid max-w-xs gap-2 text-sm font-medium">Passing score (%)
                                  <Input type="number" min={1} max={100} value={quizEditor.passScore} onChange={(event) => setQuizEditor((editor) => ({ ...editor, passScore: event.currentTarget.value }))} />
                                </label>
                                {quizEditor.questions.map((question, questionIndex) => (
                                  <fieldset key={question.id} className="space-y-3 rounded-md bg-muted/30 p-3">
                                    <div className="flex items-center justify-between gap-2">
                                      <legend className="text-sm font-semibold">Question {questionIndex + 1}</legend>
                                      {quizEditor.questions.length > 5 && (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => setQuizEditor((editor) => ({
                                            ...editor,
                                            questions: editor.questions.filter((item) => item.id !== question.id),
                                          }))}
                                        >
                                          <Trash2 className="mr-1 h-4 w-4" />Remove
                                        </Button>
                                      )}
                                    </div>
                                    <Textarea
                                      value={question.question}
                                      maxLength={10_000}
                                      placeholder="Write the question"
                                      aria-label={`Question ${questionIndex + 1}`}
                                      onChange={(event) => updateQuizQuestion(question.id, { question: event.currentTarget.value })}
                                    />
                                    <div className="grid gap-3 sm:grid-cols-2">
                                      {question.options.map((option, optionIndex) => (
                                        <label key={optionIndex} className="grid gap-2 text-sm">
                                          <span className="flex items-center gap-2">
                                            <input
                                              type="radio"
                                              name={`correct-answer-${question.id}`}
                                              checked={question.correctAnswer === optionIndex + 1}
                                              onChange={() => updateQuizQuestion(question.id, { correctAnswer: optionIndex + 1 as 1 | 2 | 3 | 4 })}
                                            />
                                            Option {optionIndex + 1} {question.correctAnswer === optionIndex + 1 ? "(correct)" : ""}
                                          </span>
                                          <Input
                                            value={option}
                                            maxLength={2000}
                                            aria-label={`Question ${questionIndex + 1}, option ${optionIndex + 1}`}
                                            onChange={(event) => updateQuizOption(question.id, optionIndex, event.currentTarget.value)}
                                          />
                                        </label>
                                      ))}
                                    </div>
                                    <label className="grid gap-2 text-sm">Explanation (optional)
                                      <Textarea
                                        value={question.explanation ?? ""}
                                        maxLength={10_000}
                                        onChange={(event) => updateQuizQuestion(question.id, { explanation: event.currentTarget.value })}
                                      />
                                    </label>
                                  </fieldset>
                                ))}
                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setQuizEditor((editor) => ({ ...editor, questions: [...editor.questions, createQuizQuestion()] }))}
                                    disabled={quizEditor.questions.length >= 50}
                                  >
                                    <Plus className="mr-2 h-4 w-4" />Add question
                                  </Button>
                                  <Button
                                    type="button"
                                    disabled={savePrivateQuiz.isPending || quizEditor.questions.length < 5}
                                    onClick={() => savePrivateQuiz.mutate()}
                                  >
                                    {savePrivateQuiz.isPending ? "Saving quiz…" : "Save quiz"}
                                  </Button>
                                  {activeQuiz?.status === "published" && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      disabled={archivePrivateQuiz.isPending}
                                      onClick={() => {
                                        if (window.confirm("Archive this quiz? Learners can then continue to later lessons without passing it.")) {
                                          archivePrivateQuiz.mutate();
                                        }
                                      }}
                                    >
                                      {archivePrivateQuiz.isPending ? "Archiving…" : "Archive quiz"}
                                    </Button>
                                  )}
                                </div>
                              </section>
                            ) : activeQuiz ? (
                              <section className="no-print space-y-4 rounded-lg border p-4">
                                <div>
                                  <h3 className="font-semibold">{activeQuiz.title}</h3>
                                  <p className="text-sm text-muted-foreground">Pass mark: {activeQuiz.pass_score}%</p>
                                  {activeLessonProgress?.latestScore !== null && activeLessonProgress?.latestScore !== undefined && (
                                    <p className="mt-1 text-sm text-muted-foreground">
                                      Latest attempt: {activeLessonProgress.latestScore}/{activeLessonProgress.latestTotal} · {activeLessonProgress.quizAttemptCount} attempt{activeLessonProgress.quizAttemptCount === 1 ? "" : "s"}
                                    </p>
                                  )}
                                </div>
                                {!courseDetail.data?.canInteract && (
                                  <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
                                    This is read-only grace access. Your school must renew or restore your assignment before you can submit quizzes.
                                  </p>
                                )}
                                {activeQuiz.questions.map((question, questionIndex) => {
                                  const review = quizResult?.review.find((item) => item.id === question.id);
                                  return (
                                    <fieldset key={question.id} className="space-y-2 rounded-md bg-muted/30 p-3">
                                      <legend className="font-medium">{questionIndex + 1}. {question.question}</legend>
                                      {question.options.map((option, optionIndex) => (
                                        <label key={optionIndex} className="flex items-center gap-2 rounded-md p-2 text-sm">
                                          <input
                                            type="radio"
                                            name={`school-quiz-answer-${question.id}`}
                                            value={optionIndex + 1}
                                            checked={quizAnswers[question.id] === optionIndex + 1}
                                            disabled={!courseDetail.data?.canInteract || !!quizResult}
                                            onChange={() => setQuizAnswers((answers) => ({ ...answers, [question.id]: optionIndex + 1 }))}
                                          />
                                          <span>{option}</span>
                                          {review?.correct_answer === optionIndex + 1 && <span className="font-medium text-green-700 dark:text-green-400">Correct answer</span>}
                                          {review?.selected_answer === optionIndex + 1 && review.correct_answer !== optionIndex + 1 && <span className="font-medium text-destructive">Your answer</span>}
                                        </label>
                                      ))}
                                      {review?.explanation && <p className="text-sm text-muted-foreground">{review.explanation}</p>}
                                    </fieldset>
                                  );
                                })}
                                {quizResult && (
                                  <p role="status" className={`font-semibold ${quizResult.passed ? "text-green-700 dark:text-green-400" : "text-destructive"}`}>
                                    {quizResult.passed ? "Passed" : "Not passed"} · {quizResult.score}/{quizResult.totalQuestions} · required {quizResult.passScore}%
                                  </p>
                                )}
                                {!activeLessonProgress?.completedAt && !quizResult?.passed && (
                                  <Button
                                    type="button"
                                    disabled={!courseDetail.data?.canInteract || submitPrivateQuiz.isPending || Object.keys(quizAnswers).length !== activeQuiz.questions.length}
                                    onClick={() => submitPrivateQuiz.mutate()}
                                  >
                                    {submitPrivateQuiz.isPending ? "Checking answers…" : "Submit answers"}
                                  </Button>
                                )}
                                {quizResult && !quizResult.passed && (
                                  <Button type="button" variant="outline" onClick={() => {
                                    setQuizAnswers({});
                                    setQuizResult(null);
                                  }}>
                                    Try again
                                  </Button>
                                )}
                                {activeLessonProgress?.completedAt && (
                                  <p className="flex items-center gap-2 text-sm font-medium text-green-700 dark:text-green-400">
                                    <CheckCircle2 className="h-4 w-4" />Lesson completed
                                  </p>
                                )}
                              </section>
                            ) : activeLessonProgress?.completedAt ? (
                              <p className="no-print flex items-center gap-2 text-sm font-medium text-green-700 dark:text-green-400">
                                <CheckCircle2 className="h-4 w-4" />Lesson completed
                              </p>
                            ) : null}
                            <nav aria-label="Lesson navigation" className="no-print flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                              <Button
                                type="button"
                                variant="outline"
                                disabled={!previousLesson}
                                onClick={() => previousLesson && selectLesson(previousLesson.id)}
                              >
                                <ArrowLeft className="mr-2 h-4 w-4" />Previous lesson
                              </Button>
                              <p className="text-sm text-muted-foreground" aria-live="polite">
                                Lesson {activeLessonIndex + 1} of {lessonModules.length}
                              </p>
                              <Button
                                type="button"
                                disabled={!nextLesson}
                                onClick={() => nextLesson && selectLesson(nextLesson.id)}
                              >
                                Next lesson<ArrowRight className="ml-2 h-4 w-4" />
                              </Button>
                            </nav>
                            {!isSchoolStaff && activeQuiz?.status === "published" && activeLessonProgress?.quizPassed !== true && (
                              <p className="no-print text-sm text-muted-foreground">
                                Pass this lesson’s quiz to unlock the next lesson.
                              </p>
                            )}
                            {!isSchoolStaff && !activeQuiz && !activeLessonProgress?.completedAt && (
                              <p className="no-print text-sm text-muted-foreground">
                                This lesson has no quiz. It remains accessible, but its completion is not tracked.
                              </p>
                            )}
                          </article>
                          </>
                        )}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>}
              </div>
            )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
