import { useEffect, useState } from "react";
import { Link } from "wouter";
import { CloudDownload, Trash2 } from "lucide-react";
import type { LessonContentBlock } from "@shared/lesson-content";
import type { OfflineLessonSource } from "@shared/offline-lessons";
import { Button } from "@/components/ui/button";
import {
  deleteOfflineLessonBundle,
  downloadOfflineLesson,
  estimateOfflineLessonTextBytes,
  getOfflineLessonBundle,
  getOfflineLessonBundleId,
  type OfflineLessonBundle,
} from "@/lib/offline-lessons";

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function OfflineLessonControls({
  ownerUserId,
  source,
  offlineSheetKey,
  content,
  contentBlocks,
  disabled = false,
}: {
  ownerUserId: string;
  source: OfflineLessonSource;
  offlineSheetKey: string;
  content: string;
  contentBlocks?: LessonContentBlock[] | null;
  disabled?: boolean;
}) {
  const bundleId = getOfflineLessonBundleId(ownerUserId, source);
  const [bundle, setBundle] = useState<OfflineLessonBundle>();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [progressMessage, setProgressMessage] = useState("");
  const [imageCount, setImageCount] = useState(0);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage("");
    getOfflineLessonBundle(bundleId)
      .then((savedBundle) => {
        if (active) setBundle(savedBundle);
      })
      .catch((error: unknown) => {
        if (active) setErrorMessage(error instanceof Error ? error.message : "Could not read offline lesson storage.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bundleId]);

  useEffect(() => {
    const sheet = Array.from(document.querySelectorAll<HTMLElement>("[data-offline-sheet]"))
      .find((element) => element.dataset.offlineSheet === offlineSheetKey);
    const imageUrls = Array.from(sheet?.querySelectorAll<HTMLImageElement>("img") ?? [])
      .map((image) => image.currentSrc || image.src)
      .filter(Boolean);
    setImageCount(new Set(imageUrls).size);
  }, [offlineSheetKey]);

  const isExpired = !!bundle && new Date(bundle.manifest.expiresAt).getTime() <= Date.now();
  const estimatedTextSize = estimateOfflineLessonTextBytes({
    content,
    contentBlocks: contentBlocks ?? null,
  });

  const handleDownload = async () => {
    setIsSaving(true);
    setErrorMessage("");
    setStatusMessage("");
    setProgressMessage("Checking your lesson access…");
    try {
      const savedBundle = await downloadOfflineLesson(source, offlineSheetKey, ({ completedAssets, totalAssets }) => {
        setProgressMessage(totalAssets
          ? `Saving lesson image ${completedAssets} of ${totalAssets}…`
          : "Saving lesson text…");
      });
      setBundle(savedBundle);
      setStatusMessage("Lesson text and images are saved on this device.");
      setProgressMessage("");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save this lesson for offline use.");
      setProgressMessage("");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!window.confirm("Remove this offline copy from this device? The online lesson will not be deleted.")) return;
    setErrorMessage("");
    setStatusMessage("");
    try {
      await deleteOfflineLessonBundle(bundleId);
      setBundle(undefined);
      setStatusMessage("Offline copy removed from this device.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not remove the offline copy.");
    }
  };

  return (
    <section className="no-print space-y-2 rounded-lg border bg-muted/20 p-3" aria-label="Offline lesson download">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="gap-2"
          disabled={disabled || isLoading || isSaving}
          onClick={() => void handleDownload()}
        >
          <CloudDownload className="h-4 w-4" aria-hidden="true" />
          {isSaving
            ? "Saving offline copy…"
            : bundle
              ? isExpired ? "Renew offline access" : "Update offline copy"
              : "Download for offline"}
        </Button>
        {bundle && (
          <Button type="button" variant="ghost" className="gap-2" disabled={isSaving} onClick={() => void handleRemove()}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Remove
          </Button>
        )}
        {bundle && (
          <Link href="/offline-lessons" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            Manage offline lessons
          </Link>
        )}
      </div>
      {bundle ? (
        <p className="text-sm text-muted-foreground" role="status">
          {isExpired
            ? "Offline access has expired. Connect to the internet and renew access to open this lesson."
            : `Available offline until ${new Date(bundle.manifest.expiresAt).toLocaleString()}. Approximate size: ${formatBytes(bundle.manifest.estimatedBytes)}${bundle.manifest.unreportedAssetCount ? ` plus ${bundle.manifest.unreportedAssetCount} image(s) of unreported size` : ""}.`}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          About {formatBytes(estimatedTextSize)} of lesson text, plus {imageCount} image{imageCount === 1 ? "" : "s"}. Offline access lasts 7 days after Learnpedia checks your access.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Quizzes, progress recording, videos, and any future AI features require internet. This device stores offline copies; signing out clears them. Avoid saving private school lessons on shared devices. Copies cannot be revoked while disconnected.
      </p>
      {progressMessage && <p className="text-sm text-muted-foreground" role="status">{progressMessage}</p>}
      {statusMessage && <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">{statusMessage}</p>}
      {errorMessage && <p className="text-sm text-destructive" role="alert">{errorMessage}</p>}
    </section>
  );
}
