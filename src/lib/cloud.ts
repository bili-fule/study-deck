import type {
  AdminStatsResponse,
  ApiErrorBody,
  AuthResponse,
  LoginRequest,
  PublicUser,
  RegisterRequest,
  SyncEvent,
  SyncPullResponse,
  SyncPushResponse,
} from "@/shared/api";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.PROD ? "https://stapi.xmfu.cn" : "")
).replace(/\/+$/, "");

export class CloudError extends Error {
  status: number;
  body: ApiErrorBody | null;

  constructor(message: string, status: number, body: ApiErrorBody | null) {
    super(message);
    this.name = "CloudError";
    this.status = status;
    this.body = body;
  }
}

const ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: "用户名或密码不正确。",
  username_taken: "该用户名已被注册。",
  invalid_username: "用户名格式不正确，请使用 3–32 位字母、数字或 _ . -。",
  invalid_password: "密码长度不符合要求，请至少输入 10 位。",
  unauthorized: "登录状态已失效，请重新登录。",
  unauthenticated: "登录状态已失效，请重新登录。",
  session_expired: "登录状态已失效，请重新登录。",
  forbidden: "当前账号没有执行该操作的权限。",
  not_found: "请求的资源不存在。",
  rate_limited: "操作过于频繁，请稍后再试。",
  too_many_requests: "操作过于频繁，请稍后再试。",
  payload_too_large: "单次同步的数据量过大，请稍后重试。",
  bad_request: "请求参数有误，请刷新页面后重试。",
  invalid_request: "请求参数有误，请刷新页面后重试。",
  invalid_json: "请求数据格式有误，请刷新页面后重试。",
  internal_error: "云端服务暂时开小差，请稍后再试。",
  server_error: "云端服务暂时开小差，请稍后再试。",
};

function formatErrorMessage(errorBody: ApiErrorBody | null, status: number): string {
  const code = errorBody?.error;
  if (code === "invalid_event") {
    return `同步记录格式无效${errorBody?.detail ? `：${errorBody.detail}` : ""}。`;
  }
  if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  if (status === 401) return "登录状态已失效，请重新登录。";
  if (status === 403) return "当前账号没有执行该操作的权限。";
  if (status === 404) return "请求的资源不存在。";
  if (status === 429) return "操作过于频繁，请稍后再试。";
  if (status >= 500) return "云端服务暂时不可用，请稍后再试。";
  return code || `云端请求失败（${status}）`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api${path}`, {
      credentials: "include",
      headers: init?.body ? { "Content-Type": "application/json", ...init.headers } : init?.headers,
      ...init,
    });
  } catch (error) {
    if (init?.signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
      throw error;
    }
    throw new CloudError("无法连接云端服务，请检查网络或稍后重试。", 0, null);
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    const errorBody = (body && typeof body === "object" ? body : null) as ApiErrorBody | null;
    throw new CloudError(formatErrorMessage(errorBody, response.status), response.status, errorBody);
  }
  return body as T;
}

export function me(): Promise<AuthResponse> {
  return request<AuthResponse>("/auth/me");
}

export function login(payload: LoginRequest): Promise<AuthResponse> {
  return request<AuthResponse>("/auth/login", { method: "POST", body: JSON.stringify(payload) });
}

export function register(payload: RegisterRequest): Promise<AuthResponse> {
  return request<AuthResponse>("/auth/register", { method: "POST", body: JSON.stringify(payload) });
}

export function logout(): Promise<void> {
  return request<void>("/auth/logout", { method: "POST" });
}

export function pushEvents(events: SyncEvent[], signal?: AbortSignal): Promise<SyncPushResponse> {
  return request<SyncPushResponse>("/sync/push", {
    method: "POST",
    body: JSON.stringify({ events }),
    signal,
  });
}

export function recordAnonymousEvents(events: SyncEvent[], signal?: AbortSignal): Promise<SyncPushResponse> {
  return request<SyncPushResponse>("/telemetry", {
    method: "POST",
    body: JSON.stringify({ events }),
    signal,
  });
}

export function pullEvents(cursor: number, limit = 500, signal?: AbortSignal): Promise<SyncPullResponse> {
  return request<SyncPullResponse>(`/sync/pull?cursor=${cursor}&limit=${limit}`, { signal });
}

export function adminStats(
  params: {
    minSamples: number;
    bankId?: string;
    chapterId?: string;
  },
  signal?: AbortSignal,
): Promise<AdminStatsResponse> {
  const search = new URLSearchParams({ minSamples: String(params.minSamples) });
  if (params.bankId) search.set("bankId", params.bankId);
  if (params.chapterId) search.set("chapterId", params.chapterId);
  return request<AdminStatsResponse>(`/admin/stats?${search.toString()}`, { signal });
}

export function isAdmin(user: PublicUser | null): boolean {
  return user?.role === "admin";
}
