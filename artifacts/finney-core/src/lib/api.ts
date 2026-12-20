const BASE_PATH = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
const API_BASE_URL = `${BASE_PATH}/api`;

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

function buildApiUrl(endpoint: string): string {
  if (endpoint.startsWith("/api/")) {
    return `${BASE_PATH}${endpoint}`;
  }
  return `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
}

function buildHeaders(options: RequestInit): Headers {
  const headers = new Headers(options.headers);
  headers.set("X-Finney-Client", "web");
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (!isFormData && !headers.has("Content-Type") && options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

/**
 * Low-level authenticated fetch wrapper (sends HttpOnly session cookie + CSRF header).
 * Use for streaming responses or binary blobs where JSON parsing is not desired.
 */
export async function apiRawFetch(
  endpoint: string,
  options: RequestInit = {},
): Promise<Response> {
  const response = await fetch(buildApiUrl(endpoint), {
    ...options,
    credentials: "include",
    headers: buildHeaders(options),
  });

  if (response.status === 401) {
    const isAuthCheck = endpoint === "/auth/me" || endpoint.startsWith("/auth/login") || endpoint.startsWith("/auth/register");
    if (!isAuthCheck && window.location.pathname !== `${BASE_PATH}/login` && window.location.pathname !== "/login") {
      window.location.href = `${BASE_PATH}/login`;
    }
  }

  return response;
}

export async function apiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await apiRawFetch(endpoint, options);

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new ApiError(
      errorData.error || `Request failed: ${response.statusText || response.status}`,
      response.status,
      errorData,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text);
  } catch {
    return text as T;
  }
}
