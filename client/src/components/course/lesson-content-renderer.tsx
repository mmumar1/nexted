import { splitInlineLessonContent } from "@shared/lesson-content";
import { normalizeYouTubeEmbedUrl } from "@/lib/video";
import { QuizMarkdownContent } from "@/components/quiz/quiz-markdown";
import { LessonVideoEmbed } from "@/components/course/lesson-video";

export function LessonContentRenderer({
  source,
  mode = "online",
  title = "Lesson video",
  enableImageLightbox = false,
  size = "sm",
}: {
  source: string;
  mode?: "online" | "offline" | "print";
  title?: string;
  enableImageLightbox?: boolean;
  size?: "sm" | "base";
}) {
  const segments = splitInlineLessonContent(source);

  return (
    <>
      {segments.map((segment, index) => {
        if (segment.type === "text") {
          return segment.content.trim() ? (
            <QuizMarkdownContent
              key={`text-${index}`}
              source={segment.content}
              enableImageLightbox={enableImageLightbox}
              size={size}
            />
          ) : null;
        }

        const embedUrl = normalizeYouTubeEmbedUrl(segment.url);
        if (!embedUrl) {
          return (
            <p key={`invalid-video-${index}`} className="my-4 text-sm text-muted-foreground">
              This video link is not supported. Use a YouTube video URL.
            </p>
          );
        }
        if (mode === "offline") {
          return (
            <p key={`offline-video-${index}`} className="my-4 text-sm text-muted-foreground">
              Video playback requires an internet connection and is not included in saved lessons.
            </p>
          );
        }
        if (mode === "print") {
          return (
            <p key={`print-video-${index}`} className="my-4 break-all text-sm">
              Video: <a href={embedUrl}>{segment.url}</a>
            </p>
          );
        }

        return (
          <div key={`video-${index}`} className="my-6">
            <LessonVideoEmbed url={segment.url} title={`${title} - inline video ${index + 1}`} />
          </div>
        );
      })}
    </>
  );
}
