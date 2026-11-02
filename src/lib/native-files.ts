/**
 * Share / save / print that also work inside the Android app.
 *
 * The Android WebView silently ignores window.print(), <a download> on blob: URLs and
 * navigator.share({ files }). Inside the app we call the native "ChillsFiles" plugin
 * (android/app/src/main/java/com/chills/erp/ChillsFilesPlugin.java) instead.
 */

type CapacitorBridge = {
  isNativePlatform?: () => boolean;
  PluginHeaders?: { name: string }[];
  nativePromise?: (plugin: string, method: string, options?: Record<string, unknown>) => Promise<unknown>;
};

function capacitor(): CapacitorBridge | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { Capacitor?: CapacitorBridge }).Capacitor ?? null);
}

/** True when running inside the Android / iOS app shell. */
export function isNativeApp() {
  return Boolean(capacitor()?.isNativePlatform?.());
}

/** True when the installed app already contains the native share/save/print code. */
export function hasNativeFiles() {
  const cap = capacitor();
  return Boolean(cap?.isNativePlatform?.() && cap.nativePromise && cap.PluginHeaders?.some((plugin) => plugin.name === "ChillsFiles"));
}

function callNative(method: "share" | "save" | "print", options: Record<string, unknown>) {
  const cap = capacitor();
  if (!cap?.nativePromise) return Promise.reject(new Error("Native bridge not available"));
  return cap.nativePromise("ChillsFiles", method, options);
}

export class OldAppError extends Error {
  constructor() {
    super("This needs the latest app. Please install the new APK, or open the ERP in Chrome.");
  }
}

async function blobToBase64(blob: Blob) {
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < buffer.length; index += chunk) {
    binary += String.fromCharCode(...buffer.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/** Opens the share sheet with the file (WhatsApp etc.). Falls back to a download where sharing files is not supported. */
export async function shareFile(blob: Blob, fileName: string, title: string): Promise<"shared" | "downloaded" | "cancelled"> {
  if (isNativeApp()) {
    if (!hasNativeFiles()) throw new OldAppError();
    await callNative("share", { data: await blobToBase64(blob), fileName, mimeType: blob.type || "application/pdf", title });
    return "shared";
  }

  const file = new File([blob], fileName, { type: blob.type || "application/pdf" });
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (error) {
      if ((error as Error)?.name === "AbortError") return "cancelled";
      // Some browsers refuse files at the last moment; download instead.
    }
  }
  await saveFile(blob, fileName);
  return "downloaded";
}

/** Saves the file: Downloads folder in the app, normal download in a browser. */
export async function saveFile(blob: Blob, fileName: string) {
  if (isNativeApp()) {
    if (!hasNativeFiles()) throw new OldAppError();
    await callNative("save", { data: await blobToBase64(blob), fileName, mimeType: blob.type || "application/pdf" });
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // iOS Safari ignores the download attribute; open the file so it can be saved or printed from there.
  if (/iPad|iPhone|iPod/.test(navigator.userAgent)) window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Prints what is on screen (print CSS hides menus and buttons). */
export async function printScreen(jobName: string) {
  if (isNativeApp()) {
    if (!hasNativeFiles()) throw new OldAppError();
    await callNative("print", { jobName });
    return;
  }
  window.print();
}
