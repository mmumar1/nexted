import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Download, Lightbulb, Link2, ListChecks, RotateCcw, Target, Trash2 } from "lucide-react";
import { LESSON_CONTENT_TEXT_LIMITS, type LessonContentBlock } from "@shared/lesson-content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { QuizMarkdownContent } from "@/components/quiz/quiz-markdown";
import { LessonContentRenderer } from "@/components/course/lesson-content-renderer";

const printableImageTimeoutMs = 12_000;

function waitForImage(image: HTMLImageElement): Promise<boolean> {
  if (image.complete) return Promise.resolve(image.naturalWidth > 0);

  return new Promise((resolve) => {
    let finished = false;
    const timeout = window.setTimeout(() => finish(false), printableImageTimeoutMs);
    const finish = (loaded: boolean) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      image.removeEventListener("load", onLoad);
      image.removeEventListener("error", onError);
      resolve(loaded);
    };
    const onLoad = () => finish(image.naturalWidth > 0);
    const onError = () => finish(false);
    image.addEventListener("load", onLoad);
    image.addEventListener("error", onError);
    if (image.complete) finish(image.naturalWidth > 0);
  });
}

export async function printLessonAsPdf(): Promise<number> {
  const sheets = Array.from(document.querySelectorAll<HTMLElement>(".lesson-print-sheet"));
  if (!sheets.length) throw new Error("The lesson PDF content is not available.");

  document.body.classList.add("lesson-printing");
  sheets.forEach((sheet) => sheet.removeAttribute("aria-hidden"));
  let cleanupTimeout: number | undefined;
  const cleanup = () => {
    document.body.classList.remove("lesson-printing");
    sheets.forEach((sheet) => sheet.setAttribute("aria-hidden", "true"));
    window.removeEventListener("afterprint", cleanup);
    if (cleanupTimeout !== undefined) window.clearTimeout(cleanupTimeout);
  };

  try {
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    });

    const images = sheets.flatMap((sheet) => Array.from(sheet.querySelectorAll("img")));
    const imageResults = await Promise.all(images.map(waitForImage));
    const missingImageCount = imageResults.filter((loaded) => !loaded).length;

    window.addEventListener("afterprint", cleanup, { once: true });
    cleanupTimeout = window.setTimeout(cleanup, 60_000);
    window.print();
    return missingImageCount;
  } catch (error) {
    cleanup();
    throw error;
  }
}

export function LessonPdfButton({
  className = "no-print gap-2",
  label = "Save lesson as PDF",
}: {
  className?: string;
  label?: string;
}) {
  const [isPreparing, setIsPreparing] = useState(false);
  const [missingImageCount, setMissingImageCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");

  const handlePrint = async () => {
    setIsPreparing(true);
    setMissingImageCount(0);
    setErrorMessage("");
    try {
      setMissingImageCount(await printLessonAsPdf());
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "The lesson PDF could not be prepared.");
    } finally {
      setIsPreparing(false);
    }
  };

  return (
    <div className="no-print space-y-2">
      <Button type="button" variant="outline" className={className} disabled={isPreparing} onClick={() => void handlePrint()}>
        <Download className="h-4 w-4" aria-hidden="true" />
        {isPreparing ? "Preparing lesson..." : label}
      </Button>
      {isPreparing && <p className="text-sm text-muted-foreground" role="status">Preparing lesson text and images for printing.</p>}
      {missingImageCount > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-400" role="status">
          {missingImageCount} lesson image{missingImageCount === 1 ? "" : "s"} could not be loaded. Check your connection and try again.
        </p>
      )}
      {errorMessage && <p className="text-sm text-destructive" role="alert">{errorMessage}</p>}
    </div>
  );
}

export function LessonContentBlocks({ blocks }: { blocks?: LessonContentBlock[] | null }) {
  const interactiveBlocks = blocks?.filter((block) => block.type === "reveal" || block.type === "flashcard") ?? [];
  if (!interactiveBlocks.length) return null;

  return (
    <section
      className="lesson-activities-grid mt-7"
      data-count={interactiveBlocks.length}
      aria-label="Interactive lesson activities"
    >
      {interactiveBlocks.map((block, index) => block.type === "reveal" ? (
        <LessonFlipCard
          key={`reveal-${index}`}
          kind="reveal"
          front={block.title}
          back={<QuizMarkdownContent source={block.content} />}
        />
      ) : (
        <LessonFlipCard
          key={`flashcard-${index}`}
          kind="flashcard"
          front={block.front}
          back={<p className="whitespace-pre-wrap">{block.back}</p>}
        />
      ))}
    </section>
  );
}

export function LessonContentMetadata({
  blocks,
  placement,
  idPrefix,
}: {
  blocks?: LessonContentBlock[] | null;
  placement: "objective" | "supplementary";
  idPrefix: string;
}) {
  const objective = blocks?.find((block) => block.type === "objective");
  const takeaways = blocks?.filter((block) => block.type === "takeaway") ?? [];
  const sources = blocks?.filter((block) => block.type === "source") ?? [];

  if (placement === "objective") {
    if (!objective || objective.type !== "objective") return null;
    return (
      <section className="mb-6 rounded-xl border-l-4 border-primary bg-primary/5 px-4 py-4 sm:px-5" aria-labelledby={`${idPrefix}-objective-heading`}>
        <h3 id={`${idPrefix}-objective-heading`} className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">
          Learning objective
        </h3>
        <QuizMarkdownContent source={objective.content} size="base" />
      </section>
    );
  }

  if (!takeaways.length && !sources.length) return null;
  return (
    <div className="mt-8 space-y-7">
      {!!takeaways.length && (
        <section aria-labelledby={`${idPrefix}-takeaways-heading`}>
          <h3 id={`${idPrefix}-takeaways-heading`} className="mb-3 border-b pb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Key takeaways
          </h3>
          <ul className="space-y-2">
            {takeaways.map((block, index) => block.type === "takeaway" && (
              <li key={`takeaway-${index}`} className="rounded-lg border bg-card px-4 py-3">
                <QuizMarkdownContent source={block.content} size="base" />
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!sources.length && (
        <section aria-labelledby={`${idPrefix}-sources-heading`}>
          <h3 id={`${idPrefix}-sources-heading`} className="mb-3 border-b pb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Sources
          </h3>
          <ul className="space-y-2">
            {sources.map((block, index) => block.type === "source" && (
              <li key={`source-${index}`} className="text-sm text-muted-foreground">
                <QuizMarkdownContent source={block.content} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function LessonFlipCard({
  kind,
  front,
  back,
}: {
  kind: "reveal" | "flashcard";
  front: string;
  back: ReactNode;
}) {
  const [isFlipped, setIsFlipped] = useState(false);
  const frontFaceRef = useRef<HTMLDivElement>(null);
  const backFaceRef = useRef<HTMLDivElement>(null);
  const frontButtonRef = useRef<HTMLButtonElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const shouldMoveFocus = useRef(false);
  const label = kind === "reveal" ? "Explanation card" : "Flashcard";

  useLayoutEffect(() => {
    if (frontFaceRef.current) frontFaceRef.current.inert = isFlipped;
    if (backFaceRef.current) backFaceRef.current.inert = !isFlipped;
    if (shouldMoveFocus.current) {
      (isFlipped ? backButtonRef : frontButtonRef).current?.focus({ preventScroll: true });
      shouldMoveFocus.current = false;
    }
  }, [isFlipped]);

  const flipTo = (flipped: boolean) => {
    shouldMoveFocus.current = true;
    setIsFlipped(flipped);
  };

  return (
    <div className="lesson-flip-card" role="group" aria-label={label}>
      <div className={`lesson-flip-card-inner${isFlipped ? " is-flipped" : ""}`}>
        <div
          ref={frontFaceRef}
          className="lesson-flip-card-face flex items-center justify-center overflow-hidden rounded-2xl border-2 border-primary/25 bg-card"
          aria-hidden={isFlipped}
        >
          <button
            ref={frontButtonRef}
            type="button"
            className="flex h-full w-full flex-col items-center justify-center gap-5 overflow-hidden rounded-2xl p-6 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-label={`${label}: ${front}. Tap to open the other side.`}
            onClick={() => flipTo(true)}
          >
            <span className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-primary">
              {kind === "reveal" && <Lightbulb className="h-5 w-5" aria-hidden="true" />}
              {kind === "reveal" ? "Reveal" : "Flashcard"}
            </span>
            <span className="max-w-full whitespace-pre-wrap break-words text-xl font-semibold sm:text-2xl">{front}</span>
            <span className="text-sm text-muted-foreground">Tap to open</span>
          </button>
        </div>
        <div
          ref={backFaceRef}
          className="lesson-flip-card-face lesson-flip-card-back flex flex-col gap-4 overflow-hidden rounded-2xl border-2 border-secondary/35 bg-card p-5"
          aria-hidden={!isFlipped}
        >
          <div className="flex items-center justify-between gap-2 text-sm font-semibold text-muted-foreground">
            <span>{kind === "reveal" ? "Explanation" : "Answer"}</span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden break-words text-base leading-relaxed" aria-live="polite">
            {back}
          </div>
          <Button
            ref={backButtonRef}
            type="button"
            variant="outline"
            className="w-full shrink-0 gap-2 bg-card"
            aria-label={`Flip ${label.toLowerCase()} to the front`}
            onClick={() => flipTo(false)}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Flip to front
          </Button>
        </div>
      </div>
    </div>
  );
}

export function LessonContentBlockEditor({
  value,
  onChange,
}: {
  value: LessonContentBlock[] | null | undefined;
  onChange: (blocks: LessonContentBlock[]) => void;
}) {
  const blocks = value ?? [];

  const updateBlock = (index: number, patch: Partial<LessonContentBlock>) => {
    onChange(blocks.map((block, blockIndex) => blockIndex === index
      ? { ...block, ...patch } as LessonContentBlock
      : block));
  };
  const objectiveCount = blocks.filter((block) => block.type === "objective").length;
  const takeawayCount = blocks.filter((block) => block.type === "takeaway").length;
  const sourceCount = blocks.filter((block) => block.type === "source").length;
  const blockLabel = (block: LessonContentBlock) => {
    if (block.type === "reveal") return "Tap-to-reveal explanation";
    if (block.type === "flashcard") return "Flashcard";
    if (block.type === "objective") return "Learning objective";
    if (block.type === "takeaway") return "Key takeaway";
    return "Source";
  };

  return (
    <section className="space-y-3 rounded-lg border bg-muted/20 p-4" aria-label="Lesson structure and activities">
      <div>
        <h3 className="font-semibold">Lesson structure and activities</h3>
        <p className="text-sm text-muted-foreground">
          Add learning metadata, sources, or optional interactive activities. Keep card text concise to fit without scrolling; reveal prompts and flashcard fronts allow {LESSON_CONTENT_TEXT_LIMITS.revealPrompt} characters, and explanations and answers allow {LESSON_CONTENT_TEXT_LIMITS.revealExplanation}.
        </p>
      </div>
      {blocks.map((block, index) => (
        <div key={`${block.type}-${index}`} className="space-y-3 rounded-md border bg-background p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium">{blockLabel(block)}</p>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${blockLabel(block).toLowerCase()} ${index + 1}`}
              onClick={() => onChange(blocks.filter((_, blockIndex) => blockIndex !== index))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          {block.type === "reveal" ? (
            <>
              <Input
                value={block.title}
                maxLength={LESSON_CONTENT_TEXT_LIMITS.revealPrompt}
                placeholder="Prompt shown before revealing"
                aria-label={`Reveal prompt ${index + 1}`}
                onChange={(event) => updateBlock(index, { title: event.target.value })}
              />
              <Textarea
                value={block.content}
                maxLength={LESSON_CONTENT_TEXT_LIMITS.revealExplanation}
                placeholder="Explanation shown when opened"
                aria-label={`Reveal explanation ${index + 1}`}
                onChange={(event) => updateBlock(index, { content: event.target.value })}
              />
            </>
          ) : block.type === "flashcard" ? (
            <>
              <Input
                value={block.front}
                maxLength={LESSON_CONTENT_TEXT_LIMITS.flashcardFront}
                placeholder="Card front"
                aria-label={`Flashcard front ${index + 1}`}
                onChange={(event) => updateBlock(index, { front: event.target.value })}
              />
              <Textarea
                value={block.back}
                maxLength={LESSON_CONTENT_TEXT_LIMITS.flashcardBack}
                placeholder="Card answer"
                aria-label={`Flashcard answer ${index + 1}`}
                onChange={(event) => updateBlock(index, { back: event.target.value })}
              />
            </>
          ) : (
            <Textarea
              value={block.content}
              maxLength={block.type === "objective" ? 1_200 : block.type === "takeaway" ? 1_000 : 1_500}
              rows={block.type === "objective" ? 3 : 2}
              placeholder={
                block.type === "objective"
                  ? "By the end of this lesson, learners will be able to..."
                  : block.type === "takeaway"
                    ? "A key idea learners should remember"
                    : "Source name or Markdown link, for example [NIST report](https://example.com)"
              }
              aria-label={`${blockLabel(block)} ${index + 1}`}
              onChange={(event) => updateBlock(index, { content: event.target.value })}
            />
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocks.length >= 100 || objectiveCount > 0}
          onClick={() => onChange([...blocks, { type: "objective", content: "" }])}
        >
          <Target className="mr-2 h-4 w-4" />
          Add objective
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocks.length >= 100 || takeawayCount >= 10}
          onClick={() => onChange([...blocks, { type: "takeaway", content: "" }])}
        >
          <ListChecks className="mr-2 h-4 w-4" />
          Add takeaway
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocks.length >= 100 || sourceCount >= 20}
          onClick={() => onChange([...blocks, { type: "source", content: "" }])}
        >
          <Link2 className="mr-2 h-4 w-4" />
          Add source
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocks.length >= 100}
          onClick={() => onChange([...blocks, { type: "reveal", title: "", content: "" }])}
        >
          <Lightbulb className="mr-2 h-4 w-4" />
          Add reveal
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocks.length >= 100}
          onClick={() => onChange([...blocks, { type: "flashcard", front: "", back: "" }])}
        >
          Add flashcard
        </Button>
      </div>
    </section>
  );
}

export function LessonContentPrintSheet({
  title,
  content,
  blocks,
  videos,
  imageUrl,
  imageAlt,
  offlineSheetKey,
}: {
  title: string;
  content: string;
  blocks?: LessonContentBlock[] | null;
  videos: string[];
  imageUrl?: string | null;
  imageAlt?: string | null;
  offlineSheetKey?: string;
}) {
  const interactiveBlocks = blocks?.filter((block) => block.type === "reveal" || block.type === "flashcard") ?? [];

  return createPortal(
    <div className="lesson-print-sheet" aria-hidden="true" data-offline-sheet={offlineSheetKey}>
      <h1>{title}</h1>
      <LessonContentMetadata blocks={blocks} placement="objective" idPrefix="lesson-print" />
      <LessonContentRenderer source={content} mode="print" title={title} />
      {imageUrl && (
        <figure className="lesson-print-image">
          <img src={imageUrl} alt={imageAlt ?? ""} />
          {imageAlt?.trim() && <figcaption>{imageAlt}</figcaption>}
        </figure>
      )}
      <LessonContentMetadata blocks={blocks} placement="supplementary" idPrefix="lesson-print" />
      {videos.length > 0 && (
        <section>
          <h2>Video links</h2>
          <ul>{videos.map((video) => <li key={video}>{video}</li>)}</ul>
        </section>
      )}
      {interactiveBlocks.map((block, index) => block.type === "reveal" ? (
        <section className="lesson-print-block" key={`print-reveal-${index}`}>
          <h2>{block.title}</h2>
          <QuizMarkdownContent source={block.content} />
        </section>
      ) : (
        <section className="lesson-print-block lesson-print-card" key={`print-card-${index}`}>
          <h2>Flashcard {index + 1}</h2>
          <p><strong>Front:</strong> {block.front}</p>
          <p><strong>Answer:</strong> {block.back}</p>
        </section>
      ))}
    </div>,
    document.body,
  );
}
