import { useCallback, useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { ArrowLeft, CloudDownload, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  LessonContentBlocks,
  LessonContentMetadata,
  LessonContentPrintSheet,
  LessonPdfButton,
} from "@/components/course/lesson-content-blocks";
import { LessonSpeechControls } from "@/components/course/lesson-speech-controls";
import { LessonContentRenderer } from "@/components/course/lesson-content-renderer";
import {
  deleteOfflineLessonBundle,
  getOfflineLessonBundle,
  getUnavailableOfflineLessonAssets,
  listOfflineLessonBundles,
  type OfflineLessonBundle,
} from "@/lib/offline-lessons";
import { lessonContentForSpeech } from "@shared/lesson-content";

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getOnlineLessonHref(bundle: OfflineLessonBundle) {
  if (bundle.source.kind === "public") {
    return `/course/${bundle.source.courseId}/module/${bundle.source.moduleId}`;
  }
  const search = new URLSearchParams({
    schoolId: bundle.source.schoolId,
    courseId: bundle.source.courseId,
    lessonId: bundle.source.moduleId,
  });
  return `/school-learning?${search.toString()}`;
}

function useOfflineBundles() {
  const [bundles, setBundles] = useState<OfflineLessonBundle[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  const reload = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage("");
    try {
      setBundles(await listOfflineLessonBundles());
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not read offline lesson storage.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { bundles, isLoading, errorMessage, reload };
}

export function OfflineLessonsPage() {
  const { bundles, isLoading, errorMessage, reload } = useOfflineBundles();
  const [localError, setLocalError] = useState("");

  const handleRemove = async (bundleId: string) => {
    if (!window.confirm("Remove this offline copy from this device? The online lesson will not be deleted.")) return;
    try {
      await deleteOfflineLessonBundle(bundleId);
      setLocalError("");
      await reload();
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Could not remove the offline copy.");
    }
  };

  return (
    <main className="mx-auto min-h-screen max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <header className="space-y-3">
        <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Learnpedia
        </Link>
        <div>
          <h1 className="text-3xl font-bold">Saved lessons</h1>
          <p className="mt-2 text-muted-foreground">
            Saved lesson text and images are stored on this device for up to 7 days after access is checked.
            Renew while online to keep them available.
          </p>
        </div>
      </header>

      {errorMessage && <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive" role="alert">{errorMessage}</p>}
      {localError && <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive" role="alert">{localError}</p>}
      {isLoading ? (
        <p role="status">Loading saved lessons…</p>
      ) : bundles.length ? (
        <ul className="space-y-3">
          {bundles.map((bundle) => {
            const expired = new Date(bundle.manifest.expiresAt).getTime() <= Date.now();
            return (
              <li key={bundle.id} className="rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <Link href={`/offline-lessons/${bundle.id}`} className="min-w-0 flex-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <p className="text-sm text-muted-foreground">{bundle.courseTitle}</p>
                    <h2 className="mt-1 text-lg font-semibold text-foreground">{bundle.lessonTitle}</h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {expired ? "Expired" : "Available offline"} until {new Date(bundle.manifest.expiresAt).toLocaleString()}
                      {" · "}Approx. {formatBytes(bundle.manifest.estimatedBytes)}
                      {bundle.manifest.unreportedAssetCount ? ` plus ${bundle.manifest.unreportedAssetCount} image(s) of unreported size` : ""}
                    </p>
                  </Link>
                  <div className="flex items-center gap-2">
                    <Badge variant={expired ? "outline" : "secondary"}>{expired ? "Renew online" : "Saved"}</Badge>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove offline copy of ${bundle.lessonTitle}`}
                      onClick={() => void handleRemove(bundle.id)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <CloudDownload className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-semibold">No saved lessons yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">Open an accessible lesson while online and choose “Download for offline”.</p>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Quizzes, progress recording, videos, and any future AI features need internet. Signing out clears saved copies. Avoid saving private school lessons on shared devices; copies cannot be remotely revoked while this device is disconnected.
      </p>
    </main>
  );
}

export function OfflineLessonPage() {
  const [, params] = useRoute("/offline-lessons/:bundleId");
  const bundleId = params?.bundleId ?? "";
  const [bundle, setBundle] = useState<OfflineLessonBundle>();
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [missingImageCount, setMissingImageCount] = useState(0);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setBundle(undefined);
    setErrorMessage("");
    setMissingImageCount(0);
    getOfflineLessonBundle(bundleId)
      .then(async (savedBundle) => {
        if (!savedBundle) throw new Error("This offline lesson is not saved on this device.");
        const missingAssets = await getUnavailableOfflineLessonAssets(savedBundle.assetUrls);
        if (active) {
          setBundle(savedBundle);
          setMissingImageCount(missingAssets.length);
        }
      })
      .catch((error: unknown) => {
        if (active) setErrorMessage(error instanceof Error ? error.message : "Could not open this offline lesson.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bundleId]);

  useEffect(() => {
    const updateOnline = () => setIsOnline(navigator.onLine);
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  const expired = !!bundle && new Date(bundle.manifest.expiresAt).getTime() <= now;
  const offlineSheetKey = `offline-${bundleId}`;

  return (
    <main className="mx-auto min-h-screen max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/offline-lessons" className="inline-flex items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All saved lessons
        </Link>
        <Badge variant={isOnline ? "outline" : "secondary"}>{isOnline ? "Network available" : "Offline"}</Badge>
      </header>

      {isLoading && <p role="status">Opening saved lesson…</p>}
      {errorMessage && (
        <section className="space-y-3 rounded-xl border border-destructive/40 p-5" role="alert">
          <h1 className="text-xl font-semibold">Could not open this offline lesson</h1>
          <p className="text-sm">{errorMessage}</p>
          <Link href="/offline-lessons" className="text-sm font-medium text-primary underline-offset-4 hover:underline">Return to saved lessons</Link>
        </section>
      )}
      {bundle && !expired && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-5">
            <div>
              <p className="text-sm text-muted-foreground">{bundle.courseTitle}</p>
              <h1 className="mt-1 text-3xl font-bold">{bundle.lessonTitle}</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Saved for offline use until {new Date(bundle.manifest.expiresAt).toLocaleString()}.
              </p>
            </div>
            <LessonPdfButton label="Print / save as PDF" />
          </div>
          <div className="rounded-lg border bg-muted/20 p-4 text-sm">
            <p>This downloaded lesson includes its text, interactive reveal/flashcard blocks, and saved images.</p>
            <p className="mt-1">Quizzes, progress recording, videos, and any future AI features are online-only. Offline copies cannot be revoked while disconnected.</p>
            {missingImageCount > 0 && (
              <p className="mt-2 text-amber-700 dark:text-amber-400" role="status">
                {missingImageCount} image{missingImageCount === 1 ? " is" : "s are"} not available in local storage. The lesson text is still available.
              </p>
            )}
          </div>
          <article className="lesson-content-area space-y-5">
            <LessonContentMetadata blocks={bundle.contentBlocks} placement="objective" idPrefix={`offline-${bundle.id}`} />
            <LessonSpeechControls source={lessonContentForSpeech(bundle.content, bundle.contentBlocks)} />
            <LessonContentRenderer
              source={bundle.content}
              mode="offline"
              title={bundle.lessonTitle}
              enableImageLightbox
            />
            <LessonContentBlocks blocks={bundle.contentBlocks} />
            <LessonContentMetadata blocks={bundle.contentBlocks} placement="supplementary" idPrefix={`offline-${bundle.id}`} />
            {bundle.imageUrl && (
              <img src={bundle.imageUrl} alt={bundle.imageAlt ?? ""} className="max-h-96 w-full rounded-md object-contain" />
            )}
          </article>
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
            Lesson quizzes and completion/progress updates are not included in this offline copy; connect to the internet to take a quiz and record progress.
          </p>
          <LessonContentPrintSheet
            title={bundle.lessonTitle}
            content={bundle.content}
            blocks={bundle.contentBlocks}
            videos={[]}
            imageUrl={bundle.imageUrl}
            imageAlt={bundle.imageAlt}
            offlineSheetKey={offlineSheetKey}
          />
        </>
      )}
      {bundle && expired && (
        <section className="space-y-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-6">
          <h1 className="text-2xl font-bold">{bundle.lessonTitle}</h1>
          <p className="text-muted-foreground">
            Offline access expired on {new Date(bundle.manifest.expiresAt).toLocaleString()}. Connect to the internet, open the lesson, and renew its offline copy after Learnpedia checks your current access.
          </p>
          {isOnline && (
            <Link
              href={getOnlineLessonHref(bundle)}
              className="inline-flex min-h-10 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Open lesson to renew
            </Link>
          )}
          {!isOnline && <p className="text-sm">Reconnect before this lesson can be renewed.</p>}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void deleteOfflineLessonBundle(bundle.id)
                .then(() => window.location.assign("/offline-lessons"))
                .catch((error: unknown) => setErrorMessage(error instanceof Error ? error.message : "Could not remove the expired copy."));
            }}
          >
            Remove expired copy
          </Button>
        </section>
      )}
    </main>
  );
}
