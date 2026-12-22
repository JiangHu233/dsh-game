/**
 * HTTP 桥封装：全部服务端访问收口于此（替换 6 处裸 fetch）。
 * 失败不再静默（🟡）：调用方通过返回值区分成败并提示。
 */

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(path);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export interface StateResponse {
  rev: number;
  saves: Record<string, unknown>;
}

export function apiGetState(): Promise<StateResponse | null> {
  return getJson<StateResponse>('/api/colony/state');
}

export async function apiPostState(saves: unknown): Promise<{ rev: number } | null> {
  try {
    const r = await fetch('/api/colony/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ saves }),
    });
    return r.ok ? ((await r.json()) as { rev: number }) : null;
  } catch {
    return null;
  }
}

export interface PresetItem {
  id?: string;
  name?: string;
  description?: string;
  broken?: unknown;
}

export function apiGetPresets(): Promise<{ presets: PresetItem[] } | null> {
  return getJson<{ presets: PresetItem[] }>('/api/colony/presets');
}

export interface RuntimeSnapshot {
  runtime: Record<string, unknown>;
  hints: string[];
}

export function apiGetRuntime(): Promise<RuntimeSnapshot | null> {
  return getJson<RuntimeSnapshot>('/api/colony/runtime');
}

export interface PurgeResult {
  purged: boolean;
  already?: boolean;
  path?: string;
  reason?: string;
}

export async function apiPostPurge(sessionId: string): Promise<PurgeResult | null> {
  try {
    const r = await fetch('/api/colony/purge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return (await r.json()) as PurgeResult;
  } catch (err) {
    return { purged: false, reason: String((err && (err as Error).message) || err) };
  }
}

/** 手动操作（activate/probe/reset）→ Host 执行器。 */
export async function apiManual(
  action: 'activate' | 'probe' | 'reset',
  wsKey: string,
  buildingId: string,
): Promise<{ ok: boolean; hint?: string } | null> {
  try {
    const r = await fetch('/api/colony/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wsKey, buildingId }),
    });
    if (!r.ok) return { ok: false, hint: 'HTTP ' + r.status };
    return (await r.json()) as { ok: boolean; hint?: string };
  } catch (err) {
    return { ok: false, hint: String((err && (err as Error).message) || err) };
  }
}
