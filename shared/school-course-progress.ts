export interface OrderedSchoolLesson {
  id: string;
}

export interface SchoolLessonQuizStatus {
  module_id: string;
  status: string;
}

export interface SchoolLessonQuizProgress {
  quizPassed?: boolean;
  latestPassed?: boolean | null;
}

export function getLockedSchoolLessonIds(
  orderedLessons: OrderedSchoolLesson[],
  quizzes: SchoolLessonQuizStatus[],
  lessonProgress: Record<string, SchoolLessonQuizProgress | undefined>,
) {
  const publishedQuizLessonIds = new Set(
    quizzes.filter((quiz) => quiz.status === "published").map((quiz) => quiz.module_id),
  );
  const lockedLessonIds = new Set<string>();
  let blockedByPreviousQuiz = false;

  for (const lesson of orderedLessons) {
    if (blockedByPreviousQuiz) lockedLessonIds.add(lesson.id);
    const progress = lessonProgress[lesson.id];
    if (
      publishedQuizLessonIds.has(lesson.id)
      && (progress?.quizPassed ?? progress?.latestPassed) !== true
    ) {
      blockedByPreviousQuiz = true;
    }
  }

  return lockedLessonIds;
}
