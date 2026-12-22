/**
 * GET/POST /api/colony/state（来源：index.js routes[0]，L339-377）。
 * 行为变化（🟡 计划内）：
 *  - GET 响应剥离 _runtime（运行态经 /api/colony/runtime 提供，页面只读）；
 *  - POST 剥离页面写来的 _runtime，并回填 Host 现存的运行态（运行态 Host 专用，
 *    页面永不覆盖）；补齐字段经新 schema 默认值持久化（dismissedSessionIds/camera）。
 */
import type { Domain, HostContext } from '../../types/dsh';
import { COLONY_BUCKET } from '../../storage/schema';
import { json, readBody, type RouteDef } from '../router';

export function createStateRoute(deps: {
  ctx: HostContext;
  getDomain: () => Domain | null;
  getRev: () => number;
  bumpRev: () => void;
  getRuntime: (wsKey: string) => unknown;
}): RouteDef {
  return {
    kind: 'exact',
    path: '/api/colony/state',
    async handler(req, res) {
      try {
        const domain = deps.getDomain();
        if (!domain) {
          json(res, 503, { error: 'colony domain unavailable' });
          return;
        }
        const table = domain.table('saves');
        if (req.method === 'GET') {
          const saves: Record<string, unknown> = {};
          for (const key of table.keys()) {
            const bucket = (table.get(key) || {}) as Record<string, unknown>;
            const { _runtime, ...rest } = bucket;
            saves[key] = rest;
          }
          json(res, 200, { rev: deps.getRev(), saves });
          return;
        }
        if (req.method === 'POST') {
          const body = await readBody(req);
          const parsed = JSON.parse(body || '{}') as { saves?: unknown };
          const saves = parsed && parsed.saves;
          if (!saves || typeof saves !== 'object' || Array.isArray(saves)) {
            json(res, 400, { error: 'saves object required' });
            return;
          }
          for (const wsId of Object.keys(saves as Record<string, unknown>)) {
            const incoming = (saves as Record<string, Record<string, unknown>>)[wsId] || {};
            // 页面写来的运行态剥离；回填 Host 现存运行态（Host 是运行态唯一写者）
            const { _runtime, ...configOnly } = incoming;
            void _runtime;
            const stored = (table.get(wsId) || {}) as Record<string, unknown>;
            const runtime = deps.getRuntime(wsId) ?? stored._runtime;
            const merged = runtime ? { ...configOnly, _runtime: runtime } : configOnly;
            await table.put(wsId, COLONY_BUCKET.parse(merged));
          }
          deps.bumpRev();
          json(res, 200, { rev: deps.getRev() });
          return;
        }
        json(res, 405, { error: 'method not allowed' });
      } catch (error) {
        json(res, 500, { error: String((error && (error as Error).message) || error) });
      }
    },
  };
}

export function ctxOf(deps: { ctx: HostContext }): HostContext {
  return deps.ctx;
}
