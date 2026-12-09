import type { IntlShape } from "react-intl";

export type ApiError = {
  code?: string;
  message?: string;
  params?: Record<string, unknown>;
};

export class ApiRequestError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function isAbortError(ex: unknown): boolean {
  return (
    (ex instanceof DOMException && ex.name === "AbortError") ||
    (typeof ex === "object" && ex !== null && (ex as { name?: string }).name === "AbortError")
  );
}

/**
 * One request helper for the SPA.
 *
 * timeoutMs defaults to 60s for writes; reads use apiGet's 15s.
 * The external signal lets list views abort the previous request when filters
 * or tabs change, instead of letting a stale response race the new one.
 */
export async function api<T = unknown>(
  path: string,
  body?: unknown,
  method = "POST",
  timeoutMs = 60000,
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  const timer =
    timeoutMs > 0
      ? window.setTimeout(() => controller.abort(new DOMException("timeout", "TimeoutError")), timeoutMs)
      : 0;
  const init: RequestInit = {
    method,
    credentials: "same-origin",
    headers: {
      "X-Rocky-Agent": "web",
      "X-Rocky-Surface": "web",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
  try {
    const res = await fetch(path, { ...init, signal: controller.signal });
    const data = (await res.json().catch(() => ({}))) as { error?: ApiError } & T;
    if (!res.ok) {
      const err = (data as { error?: ApiError }).error;
      throw new ApiRequestError(err?.code || "ERR_INTERNAL", err?.message || res.statusText);
    }
    return data as T;
  } finally {
    if (timer) window.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function apiGet<T = unknown>(path: string, signal?: AbortSignal): Promise<T> {
  // Reads are small; a hung request must not leave a refresh button disabled forever.
  return api<T>(path, undefined, "GET", 15000, signal);
}

/** Localized user-facing error. Raw server messages stay out of the main UI;
 * callers can show the code/message in a technical details area if needed. */
export function formatApiError(intl: IntlShape, ex: unknown): string {
  const code = ex instanceof ApiRequestError ? ex.code : "ERR_INTERNAL";
  return intl.formatMessage({
    id: `error.${code}`,
    defaultMessage: intl.formatMessage({ id: "error.generic" }),
  });
}
