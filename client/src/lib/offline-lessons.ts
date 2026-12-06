import {
  offlineLessonPayloadSchema,
  type OfflineLessonPayload,
  type OfflineLessonSource,
} from "@shared/offline-lessons";
import { apiRequest } from "@/lib/queryClient";

const databaseName = "learnpedia-offline-lessons";
const databaseVersion = 1;
const bundleStoreName = "bundles";
const imageCacheName = "learnpedia-offline-lesson-images-v1";
const imageLoadTimeoutMs = 15_000;

export interface OfflineLessonBundle extends OfflineLessonPayload {
  id: string;
  assetUrls: string[];
  manifest: {
    version: 1;
    downloadedAt: string;
    expiresAt: string;
    estimatedBytes: number;
    unreportedAssetCount: number;
  };
}

export interface OfflineLessonDownloadProgress {
  completedAssets: number;
  totalAssets: number;
}

let databasePromise: Promise<IDBDatabase> | undefined;

export function getOfflineLessonBundleId(ownerUserId: string, source: OfflineLessonSource) {
  return source.kind === "public"
    ? `public-${ownerUserId}-${source.courseId}-${source.moduleId}`
    : `school-${ownerUserId}-${source.schoolId}-${source.courseId}-${source.moduleId}`;
}

function openDatabase() {
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("This browser does not support offline lesson storage."));
  }
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(databaseName, databaseVersion);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(bundleStoreName)) {
        database.createObjectStore(bundleStoreName, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open offline lesson storage."));
    request.onblocked = () => reject(new Error("Offline lesson storage is busy in another tab. Close other Learnpedia tabs and try again."));
  });
  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Offline lesson storage request failed."));
  });
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Offline lesson storage transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Offline lesson storage transaction was cancelled."));
  });
}

async function writeBundleStore(action: (store: IDBObjectStore) => void) {
  const database = await openDatabase();
  const transaction = database.transaction(bundleStoreName, "readwrite");
  const completed = transactionDone(transaction);
  try {
    action(transaction.objectStore(bundleStoreName));
    await completed;
  } catch (error) {
    await completed.catch(() => undefined);
    throw error;
  }
}

export async function listOfflineLessonBundles() {
  const database = await openDatabase();
  const transaction = database.transaction(bundleStoreName, "readonly");
  const completed = transactionDone(transaction);
  try {
    const bundles = await requestResult<OfflineLessonBundle[]>(transaction.objectStore(bundleStoreName).getAll());
    await completed;
    return bundles.sort((left, right) => right.manifest.downloadedAt.localeCompare(left.manifest.downloadedAt));
  } catch (error) {
    await completed.catch(() => undefined);
    throw error;
  }
}

export async function getUnavailableOfflineLessonAssets(assetUrls: string[]) {
  if (!assetUrls.length) return [];
  try {
    const cache = await window.caches.open(imageCacheName);
    const results = await Promise.all(assetUrls.map((url) => cache.match(url, { ignoreVary: true })));
    return assetUrls.filter((_url, index) => !results[index]);
  } catch (error) {
    console.error("Could not verify offline lesson images:", error);
    return assetUrls;
  }
}

export async function getOfflineLessonBundle(id: string) {
  const database = await openDatabase();
  const transaction = database.transaction(bundleStoreName, "readonly");
  const completed = transactionDone(transaction);
  try {
    const bundle = await requestResult<OfflineLessonBundle | undefined>(
      transaction.objectStore(bundleStoreName).get(id),
    );
    await completed;
    return bundle;
  } catch (error) {
    await completed.catch(() => undefined);
    throw error;
  }
}

function getRenderedLessonAssetUrls(offlineSheetKey: string) {
  const sheet = Array.from(document.querySelectorAll<HTMLElement>("[data-offline-sheet]"))
    .find((element) => element.dataset.offlineSheet === offlineSheetKey);
  if (!sheet) throw new Error("Lesson images could not be found. Reload the lesson and try again.");

  return Array.from(sheet.querySelectorAll<HTMLImageElement>("img"))
    .map((image) => image.currentSrc || image.src)
    .filter((url) => {
      if (!url) return false;
      const protocol = new URL(url, window.location.href).protocol;
      return protocol === "https:" || protocol === "http:";
    })
    .map((url) => new URL(url, window.location.href).href)
    .filter((url, index, urls) => urls.indexOf(url) === index);
}

function waitForImage(url: string) {
  return new Promise<void>((resolve, reject) => {
    const image = new Image();
    const timeout = window.setTimeout(() => {
      image.src = "";
      reject(new Error("A lesson image did not finish loading."));
    }, imageLoadTimeoutMs);
    const finish = (error?: Error) => {
      window.clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      if (error) reject(error);
      else resolve();
    };
    image.onload = () => image.naturalWidth > 0
      ? finish()
      : finish(new Error("A lesson image could not be decoded."));
    image.onerror = () => finish(new Error("A lesson image could not be downloaded."));
    image.src = url;
    if (image.complete) {
      if (image.naturalWidth > 0) finish();
      else finish(new Error("A lesson image could not be downloaded."));
    }
  });
}

async function fetchImageResponse(url: string) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), imageLoadTimeoutMs);
  try {
    try {
      const corsResponse = await fetch(url, {
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!corsResponse.ok) throw new Error(`An image server returned status ${corsResponse.status}.`);
      return corsResponse;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Image server returned")) throw error;
      if (controller.signal.aborted) throw new Error("A lesson image download timed out.");
      const opaqueResponse = await fetch(url, {
        mode: "no-cors",
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
      });
      if (opaqueResponse.type !== "opaque") {
        if (!opaqueResponse.ok) throw new Error(`An image server returned status ${opaqueResponse.status}.`);
      }
      return opaqueResponse;
    }
  } catch (error) {
    if (controller.signal.aborted) throw new Error("A lesson image download timed out.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function saveImageToCache(url: string) {
  const cache = await window.caches.open(imageCacheName);
  const response = await fetchImageResponse(url);
  await cache.put(url, response.clone());
  if (response.type === "opaque") return 0;
  return (await response.blob()).size;
}

async function cleanUnreferencedImages() {
  const cache = await window.caches.open(imageCacheName);
  const bundles = await listOfflineLessonBundles();
  const referencedUrls = new Set(bundles.flatMap((bundle) => bundle.assetUrls));
  const requests = await cache.keys();
  await Promise.all(requests.map(async (request) => {
    if (!referencedUrls.has(request.url)) await cache.delete(request);
  }));
}

function estimatePayloadBytes(payload: OfflineLessonPayload) {
  return new Blob([JSON.stringify(payload)]).size;
}

export function estimateOfflineLessonTextBytes(payload: Pick<OfflineLessonPayload, "content" | "contentBlocks">) {
  return new Blob([payload.content, JSON.stringify(payload.contentBlocks ?? [])]).size;
}

export async function ensureOfflineServiceWorker() {
  if (!window.isSecureContext && window.location.hostname !== "localhost") {
    throw new Error("Offline lessons require a secure HTTPS connection.");
  }
  if (!("serviceWorker" in navigator) || !("caches" in window)) {
    throw new Error("This browser does not support offline lesson downloads.");
  }

  await navigator.serviceWorker.register("/service-worker.js", { scope: "/" });
  await new Promise<ServiceWorkerRegistration>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("Offline support could not start. Reload this page and try again.")), 10_000);
    navigator.serviceWorker.ready.then((registration) => {
      window.clearTimeout(timeout);
      resolve(registration);
    }).catch((error: unknown) => {
      window.clearTimeout(timeout);
      reject(error);
    });
  });
  if (navigator.serviceWorker.controller) return;

  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      reject(new Error("Offline support is still starting. Reload this page and try again."));
    }, 8_000);
    const onControllerChange = () => {
      window.clearTimeout(timeout);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      resolve();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
  });
}

export async function downloadOfflineLesson(
  source: OfflineLessonSource,
  offlineSheetKey: string,
  onProgress?: (progress: OfflineLessonDownloadProgress) => void,
) {
  if (!navigator.onLine) throw new Error("Connect to the internet to download or renew this lesson.");
  await ensureOfflineServiceWorker();

  const payload = offlineLessonPayloadSchema.parse(
    await apiRequest("POST", "/api/offline-lessons", source),
  );
  const assetUrls = getRenderedLessonAssetUrls(offlineSheetKey);
  if (payload.imageUrl) {
    const imageUrl = new URL(payload.imageUrl, window.location.href).href;
    if (!assetUrls.includes(imageUrl)) assetUrls.push(imageUrl);
  }

  const imageBytes: number[] = [];
  let beforeUsage: StorageEstimate | undefined;
  try {
    beforeUsage = await navigator.storage?.estimate?.();
    for (let index = 0; index < assetUrls.length; index += 1) {
      const url = assetUrls[index];
      await waitForImage(url);
      imageBytes.push(await saveImageToCache(url));
      onProgress?.({ completedAssets: index + 1, totalAssets: assetUrls.length });
    }
  } catch (error) {
    try {
      await cleanUnreferencedImages();
    } catch (cleanupError) {
      console.error("Could not clean up incomplete offline lesson images:", cleanupError);
    }
    throw error;
  }

  const downloadedAt = new Date().toISOString();
  const expiresAt = new Date(
    new Date(payload.validatedAt).getTime() + payload.validForSeconds * 1000,
  ).toISOString();
  const textBytes = estimatePayloadBytes(payload);
  const afterUsage = await navigator.storage?.estimate?.();
  const usageDelta = beforeUsage?.usage !== undefined && afterUsage?.usage !== undefined
    ? Math.max(0, afterUsage.usage - beforeUsage.usage)
    : 0;
  const knownBytes = textBytes + imageBytes.reduce((total, size) => total + size, 0);
  const bundle: OfflineLessonBundle = {
    ...payload,
    id: getOfflineLessonBundleId(payload.ownerUserId, payload.source),
    assetUrls,
    manifest: {
      version: 1,
      downloadedAt,
      expiresAt,
      estimatedBytes: Math.max(knownBytes, usageDelta),
      unreportedAssetCount: imageBytes.filter((size) => size === 0).length,
    },
  };

  try {
    await writeBundleStore((store) => {
      store.put(bundle);
    });
  } catch (error) {
    try {
      await cleanUnreferencedImages();
    } catch (cleanupError) {
      console.error("Could not clean up an incomplete offline lesson:", cleanupError);
    }
    throw error;
  }
  try {
    await cleanUnreferencedImages();
  } catch (error) {
    console.error("Could not remove replaced offline lesson images:", error);
  }
  return bundle;
}

export async function deleteOfflineLessonBundle(id: string) {
  await writeBundleStore((store) => {
    store.delete(id);
  });
  await cleanUnreferencedImages();
}

export async function clearOfflineLessonBundles() {
  try {
    await writeBundleStore((store) => {
      store.clear();
    });
  } finally {
    await window.caches.delete(imageCacheName);
  }
}
