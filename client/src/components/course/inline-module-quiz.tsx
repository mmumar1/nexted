import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleHelp } from "lucide-react";
import type { QuizQuestion } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { QuizMarkdownContent } from "@/components/quiz/quiz-markdown";
import { apiRequest } from "@/lib/queryClient";

interface QuizData {
  id: string;
  moduleId: string;
  title: string;
  passScore: number;
  questions: QuizQuestion[];
}

interface InlineModuleQuizProps {
  moduleId: string;
  courseId: string;
  userId: string;
  isStudentPreview: boolean;
  isModuleCompleted: boolean;
}

export function InlineModuleQuiz({
  moduleId,
  courseId,
  userId,
  isStudentPreview,
  isModuleCompleted,
}: InlineModuleQuizProps) {
  const queryClient = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{ score: number; total: number } | null>(null);
  const [completionError, setCompletionError] = useState("");
  const previewSuffix = isStudentPreview ? "?preview=student" : "";
  const quizQuery = useQuery<QuizData>({
    queryKey: [`/api/quizzes/module/${moduleId}${previewSuffix}`],
  });

  const submitQuiz = useMutation({
    mutationFn: async ({ quizId, score, totalQuestions }: {
      quizId: string;
      score: number;
      totalQuestions: number;
    }) => {
      await apiRequest("POST", "/api/quiz-attempts", {
        userId,
        quizId,
        score,
        totalQuestions,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/quiz-progress", userId, courseId] });
    },
  });

  const quiz = quizQuery.data;
  const answeredCount = Object.keys(answers).length;
  const canSubmit = !!quiz && answeredCount === quiz.questions.length;

  const handleSubmit = async () => {
    if (!quiz || !canSubmit) return;

    const score = quiz.questions.reduce(
      (total, question) => total + (answers[question.id] === question.correctAnswer ? 1 : 0),
      0,
    );
    const passed = (score / quiz.questions.length) * 100 >= quiz.passScore;

    if (!isStudentPreview) {
      try {
        await submitQuiz.mutateAsync({
          quizId: quiz.id,
          score,
          totalQuestions: quiz.questions.length,
        });
      } catch {
        return;
      }
    }

    setResult({ score, total: quiz.questions.length });
    if (passed && !isStudentPreview && !isModuleCompleted) {
      try {
        await apiRequest("POST", "/api/module-completions", { userId, moduleId });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["/api/module-completions", userId, courseId] }),
          queryClient.invalidateQueries({ queryKey: ["/api/dashboard", userId] }),
        ]);
      } catch (error) {
        setCompletionError(error instanceof Error
          ? error.message
          : "Your quiz passed, but lesson completion could not be recorded.");
      }
    }
  };

  const handleRetry = () => {
    setAnswers({});
    setResult(null);
    setCompletionError("");
    submitQuiz.reset();
  };

  return (
    <section
      className="mt-10 scroll-mt-6 rounded-2xl border bg-card p-4 shadow-sm sm:p-6"
      aria-labelledby={`inline-quiz-title-${moduleId}`}
      data-testid={`inline-quiz-${moduleId}`}
    >
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b pb-4">
        <div className="flex items-start gap-3">
          <CircleHelp className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <h3 id={`inline-quiz-title-${moduleId}`} className="text-xl font-semibold">
              {quiz?.title || "Check your understanding"}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {quiz
                ? `${quiz.questions.length} questions · ${quiz.passScore}% to pass`
                : "Answer the questions below to review what you learned."}
            </p>
          </div>
        </div>
        {quiz && (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {answeredCount} of {quiz.questions.length} answered
          </p>
        )}
      </div>

      {quizQuery.isLoading ? (
        <div className="space-y-4" aria-label="Loading quiz" role="status">
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : quizQuery.error ? (
        <p role="alert" className="text-sm text-destructive">
          {quizQuery.error instanceof Error
            ? `Quiz unavailable: ${quizQuery.error.message}`
            : "This quiz could not be loaded. Please try again later."}
        </p>
      ) : !quiz || quiz.questions.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          This lesson does not have any quiz questions yet.
        </p>
      ) : (
        <>
          <div className="space-y-7">
            {quiz.questions.map((question, questionIndex) => {
              const selectedAnswer = answers[question.id];
              const questionId = `inline-quiz-${moduleId}-question-${questionIndex + 1}`;

              return (
                <fieldset
                  key={question.id}
                  className="space-y-3 border-b pb-6 last:border-b-0 last:pb-0"
                  disabled={!!result || submitQuiz.isPending}
                >
                  <legend className="sr-only">Question {questionIndex + 1}</legend>
                  <div id={questionId} className="flex gap-3 font-medium leading-relaxed">
                    <span className="shrink-0 font-semibold text-primary" aria-hidden="true">
                      {questionIndex + 1}.
                    </span>
                    <QuizMarkdownContent source={question.question} />
                  </div>
                  {question.questionImageUrl && (
                    <img
                      src={question.questionImageUrl}
                      alt={`Illustration for question ${questionIndex + 1}`}
                      className="ml-8 max-h-72 max-w-full rounded-lg border object-contain"
                    />
                  )}
                  <RadioGroup
                    value={selectedAnswer?.toString() ?? ""}
                    onValueChange={(value) => {
                      setAnswers((current) => ({ ...current, [question.id]: Number(value) }));
                    }}
                    aria-labelledby={questionId}
                    disabled={!!result || submitQuiz.isPending}
                    className="ml-8 gap-2"
                  >
                    {question.options.map((option, optionIndex) => {
                      const optionValue = optionIndex + 1;
                      const isCorrectAnswer = result && question.correctAnswer === optionValue;
                      const isSelectedWrongAnswer = result
                        && selectedAnswer === optionValue
                        && question.correctAnswer !== optionValue;

                      return (
                        <div
                          key={optionIndex}
                          className={`flex items-start gap-3 rounded-lg border p-3 transition-colors ${
                            selectedAnswer === optionValue ? "border-primary bg-primary/5" : "bg-background"
                          } ${isCorrectAnswer ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30" : ""} ${
                            isSelectedWrongAnswer ? "border-destructive bg-destructive/5" : ""
                          }`}
                        >
                          <RadioGroupItem
                            id={`${questionId}-option-${optionValue}`}
                            value={String(optionValue)}
                            className="mt-0.5"
                          />
                          <label
                            htmlFor={`${questionId}-option-${optionValue}`}
                            className="min-w-0 flex-1 cursor-pointer text-sm leading-relaxed"
                          >
                            <span className="mr-2 inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 text-xs font-medium text-muted-foreground" aria-hidden="true">
                              {String.fromCharCode(64 + optionValue)}
                            </span>
                            {option}
                          </label>
                          {isCorrectAnswer && (
                            <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              Correct
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </RadioGroup>
                  {result && selectedAnswer !== question.correctAnswer && (
                    <p className="ml-8 text-sm font-medium text-destructive">
                      The correct answer is option {question.correctAnswer}.
                    </p>
                  )}
                  {result && question.explanation?.trim() && (
                    <div className="ml-8 rounded-md bg-muted/50 p-3 text-sm">
                      <p className="mb-1 font-semibold">Explanation</p>
                      <QuizMarkdownContent source={question.explanation} />
                    </div>
                  )}
                  {result && question.explanationImageUrl?.trim() && (
                    <img
                      src={question.explanationImageUrl}
                      alt={`Explanation for question ${questionIndex + 1}`}
                      className="ml-8 max-h-56 max-w-[calc(100%-2rem)] rounded-md border object-contain"
                    />
                  )}
                </fieldset>
              );
            })}
          </div>

          {result ? (
            <div className="mt-6 space-y-4 border-t pt-5">
              <p className="text-base font-semibold" role="status" aria-live="polite">
                {isStudentPreview
                  ? `Preview score: ${result.score} of ${result.total} (${Math.round((result.score / result.total) * 100)}%). This attempt was not saved.`
                  : `You scored ${result.score} of ${result.total} (${Math.round((result.score / result.total) * 100)}%). ${
                      result.score / result.total * 100 >= (quiz.passScore ?? 70)
                        ? "You passed."
                        : `You need ${quiz.passScore}% to pass.`
                    }`}
              </p>
              {completionError && (
                <p className="text-sm text-destructive" role="alert">
                  Your quiz attempt was saved, but lesson completion could not be updated. {completionError}
                </p>
              )}
              <Button type="button" variant="outline" onClick={handleRetry}>
                Try again
              </Button>
            </div>
          ) : (
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-5">
              <Button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!canSubmit || submitQuiz.isPending}
              >
                {submitQuiz.isPending ? "Submitting..." : "Submit quiz"}
              </Button>
              <span className="text-sm text-muted-foreground">
                {answeredCount === quiz.questions.length
                  ? `${answeredCount}/${quiz.questions.length} answered`
                  : `Answer all ${quiz.questions.length} questions to submit`}
              </span>
              {submitQuiz.error && (
                <p className="w-full text-sm text-destructive" role="alert">
                  Your attempt could not be submitted. {submitQuiz.error.message}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
