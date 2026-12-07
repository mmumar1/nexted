import { normalizeYouTubeEmbedUrl } from "@/lib/video";

export function LessonVideoEmbed({ url, title }: { url: string; title: string }) {
  const embedUrl = normalizeYouTubeEmbedUrl(url);
  if (!embedUrl) {
    return <p className="text-sm text-muted-foreground">This video link is not supported. Use a YouTube video URL.</p>;
  }

  return (
    <div className="w-full overflow-hidden rounded-lg border bg-black shadow-sm">
      <div className="aspect-video">
        <iframe
          className="h-full w-full"
          src={embedUrl}
          title={title}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    </div>
  );
}

export function LessonVideoList({ videos, title }: { videos: string[]; title: string }) {
  if (!videos.length) return null;

  return (
    <div className="mt-8 space-y-6" aria-label="Lesson videos">
      {videos.map((url, index) => (
        <section key={`${url}-${index}`} className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">Video {index + 1}</h3>
          <LessonVideoEmbed url={url} title={`${title} - Video ${index + 1}`} />
        </section>
      ))}
    </div>
  );
}
