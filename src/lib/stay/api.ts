/** Small JSON client for the guest app's own API (same-origin, cookie session). */
export interface StayApiResult<T = any> {
  ok: boolean;
  status: number;
  json: T & { success?: boolean; error?: string; code?: string };
}

export async function stayApi<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<StayApiResult<T>> {
  try {
    const res = await fetch(path, {
      method: init.method || 'GET',
      headers: init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok && json?.success !== false, status: res.status, json };
  } catch {
    return { ok: false, status: 0, json: { success: false, code: 'OFFLINE' } as never };
  }
}
