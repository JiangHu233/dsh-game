/**
 * POST /api/colony/purge（来源：index.js routes[1]，L378-407）。
 * 🟡 守卫（计划 E 前置到这里）：只删除与会话 id 匹配的会话文件路径；
 * stat 返回的 location.path 不含 sessionId 时拒绝（防误删任意路径）。
 */
import { rm } from 'node:fs/promises';
import type { HostContext } from '../../types/dsh';
import { json, readBody, type RouteDef } from '../router';

export function createPurgeRoute(ctx: HostContext): RouteDef {
  return {
    kind: 'exact',
    path: '/api/colony/purge',
    async handler(req, res) {
      try {
        const body = await readBody(req);
        const parsed = JSON.parse(body || '{}') as { sessionId?: string };
        if (!parsed.sessionId) {
          json(res, 400, { error: 'sessionId required' });
          return;
        }
        const sessionId = String(parsed.sessionId);
        const snapshot = await ctx.sessionPersistence!.stat(sessionId, undefined);
        if (!snapshot) {
          json(res, 200, { purged: true, already: true });
          return;
        }
        const location = snapshot.location;
        if (!location || !location.path) {
          json(res, 200, { purged: false, reason: 'storage backend exposes no file path' });
          return;
        }
        const target = String(location.path);
        // 守卫：路径必须与 sessionId 关联（否则拒绝，网格与文件状态保持一致由页面重试）
        if (!target.includes(sessionId)) {
          json(res, 200, {
            purged: false,
            reason: 'session file path does not match sessionId; refusing to delete',
          });
          return;
        }
        await rm(target, { force: true, recursive: true });
        json(res, 200, { purged: true, path: target });
      } catch (error) {
        json(res, 500, { error: String((error && (error as Error).message) || error) });
      }
    },
  };
}
