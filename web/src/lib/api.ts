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

export async function api<T = unknown>(path: string, body?: unknown, method = "POST"): Promise<T> {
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
  const res = await fetch(path, init);
  const data = (await res.json().catch(() => ({}))) as { error?: ApiError } & T;
  if (!res.ok) {
    const err = (data as { error?: ApiError }).error;
    throw new ApiRequestError(err?.code || "ERR_INTERNAL", err?.message || res.statusText);
  }
  return data as T;
}

export async function apiGet<T = unknown>(path: string): Promise<T> {
  return api<T>(path, undefined, "GET");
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
