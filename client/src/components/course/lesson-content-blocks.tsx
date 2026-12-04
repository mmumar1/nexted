import { useState } from "react";
import { ChevronDown, Lightbulb, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import type { LessonContentBlock } from "@shared/lesson-content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { QuizMarkdownContent } from "@/components/quiz/quiz-markdown";

export function printLessonAsPdf() {
  document.body.classList.add("lesson-printing");
  window.addEventListener("afterprint", () => document.body.classList.remove("lesson-printing"), { once: true });
  window.print();
}

export function LessonContentBlocks({ blocks }: { blocks?: LessonContentBlock[] | null }) {
  if (!blocks?.length) return null;

  return (
    <div className="mt-7 space-y-4" aria-label="Interactive lesson activities">
      {blocks.map((block, index) => block.type === "reveal" ? (
        <details
          key={`reveal-${index}`}
          className="group overflow-hidden rounded-xl border border-primary/20 bg-primary/[0.04] shadow-sm transition-colors open:bg-primary/[0.07]"
        >
          <summary className="flex cursor-pointer list-none items-center gap-3 p-4 font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Lightbulb className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="flex-1">{block.title}</span>
            <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="border-t border-primary/15 px-4 pb-4 pt-3 sm:pl-16">
            <QuizMarkdownContent source={block.content} />
          </div>
        </details>
      ) : (
        <Flashcard key={`flashcard-${index}`} block={block} />
      ))}
    </div>
  );
}

function Flashcard({ block }: { block: Extract<LessonContentBlock, { type: "flashcard" }> }) {
  const [showAnswer, setShowAnswer] = useState(false);

  return (
    <section className="rounded-2xl border-2 border-secondary/35 bg-gradient-to-br from-secondary/10 via-card to-primary/5 p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2 text-sm font-medium text-muted-foreground">
        <span className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-secondary" aria-hidden="true" /> Quick card</span>
        <span>{showAnswer ? "Answer" : "Question"}</span>
      </div>
      <div className="flex min-h-28 items-center justify-center rounded-xl bg-card/80 px-5 py-6 text-center text-lg font-semibold shadow-inner sm:text-xl" aria-live="polite">
        {showAnswer ? block.back : block.front}
      </div>
      <Button
        type="button"
        variant="outline"
        className="mt-4 w-full gap-2 bg-card"
        aria-pressed={showAnswer}
        onClick={() => setShowAnswer((visible) => !visible)}
      >
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
        {showAnswer ? "Show question" : "Reveal answer"}
      </Button>
    </section>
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

  return (
    <section className="space-y-3 rounded-lg border bg-muted/20 p-4" aria-label="Interactive lesson blocks">
      <div>
        <h3 className="font-semibold">Interactive activities</h3>
        <p className="text-sm text-muted-foreground">Add an optional reveal panel or flip card after the lesson explanation.</p>
      </div>
      {blocks.map((block, index) => (
        <div key={`${block.type}-${index}`} className="space-y-3 rounded-md border bg-background p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium">{block.type === "reveal" ? "Tap-to-reveal explanation" : "Flip card"}</p>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${block.type === "reveal" ? "reveal" : "flashcard"} ${index + 1}`}
              onClick={() => onChange(blocks.filter((_, blockIndex) => blockIndex !== index))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          {block.type === "reveal" ? (
            <>
              <Input
                value={block.title}
                maxLength={160}
                placeholder="Prompt shown before revealing"
                aria-label={`Reveal prompt ${index + 1}`}
                onChange={(event) => updateBlock(index, { title: event.target.value })}
              />
              <Textarea
                value={block.content}
                maxLength={10_000}
                placeholder="Explanation shown when opened"
                aria-label={`Reveal explanation ${index + 1}`}
                onChange={(event) => updateBlock(index, { content: event.target.value })}
              />
            </>
          ) : (
            <>
              <Input
                value={block.front}
                maxLength={2_000}
                placeholder="Card front"
                aria-label={`Flashcard front ${index + 1}`}
                onChange={(event) => updateBlock(index, { front: event.target.value })}
              />
              <Textarea
                value={block.back}
                maxLength={5_000}
                placeholder="Card answer"
                aria-label={`Flashcard answer ${index + 1}`}
                onChange={(event) => updateBlock(index, { back: event.target.value })}
              />
            </>
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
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
          <Sparkles className="mr-2 h-4 w-4" />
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
}: {
  title: string;
  content: string;
  blocks?: LessonContentBlock[] | null;
  videos: string[];
}) {
  return (
    <div className="lesson-print-sheet" aria-hidden="true">
      <h1>{title}</h1>
      <QuizMarkdownContent source={content} />
      {videos.length > 0 && (
        <section>
          <h2>Video links</h2>
          <ul>{videos.map((video) => <li key={video}>{video}</li>)}</ul>
        </section>
      )}
      {blocks?.map((block, index) => block.type === "reveal" ? (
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
    </div>
  );
}
