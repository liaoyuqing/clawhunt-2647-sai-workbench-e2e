// 前端 API 访问层：统一处理 JSON 请求、错误结构与状态码。
export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T;
}

export async function apiJson<T = unknown>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { ...(init?.headers as Record<string, string> | undefined) };
  if (init?.body && !(init.body instanceof FormData)) headers['content-type'] = 'application/json';
  const response = await fetch(path, { ...init, headers });
  let data: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) data = await response.json();
  return { ok: response.ok, status: response.status, data: data as T };
}

export function errorText(result: ApiResult<unknown>): string {
  const payload = result.data as { error?: { code?: string; message?: string } } | null;
  const code = payload?.error?.code ?? `E_HTTP_${result.status}`;
  const message = payload?.error?.message ?? '请求失败';
  return `${code}：${message}`;
}
