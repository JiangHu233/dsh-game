/**
 * /api/colony/runtime（GET，页面只读运行态与提示）+ 手动操作路由
 * /api/colony/{activate,probe,reset}（页面按钮 → Host 执行器，单一执行方）。
 */
import type { HostContext } from '../types/dsh';
import { ROUTE_ACTIVATE, ROUTE_PROBE, ROUTE_RESET, ROUTE_RUNTIME } from '../../shared/contract';
import type { AutomationRuntime } from './driver';
import { json, readBody, type RouteDef } from '../http/router';

export function createRuntimeRoutes(ctx: HostContext, runtime: AutomationRuntime): RouteDef[] {
  const runtimeRoute: RouteDef = {
    kind: 'exact',
    path: ROUTE_RUNTIME,
    async handler(_req, res) {
      try {
        const snap = runtime.snapshot();
        json(res, 200, { runtime: snap.runtime, hints: snap.hints });
      } catch (error) {
        json(res, 500, { error: String((error && (error as Error).message) || error) });
      }
    },
  };

  const manual = (path: string, run: (wsKey: string, buildingId: string) => Promise<{ ok: boolean; hint?: string }>): RouteDef => ({
    kind: 'exact',
    path,
    async handler(req, res) {
      try {
        const body = await readBody(req);
        const parsed = JSON.parse(body || '{}') as { wsKey?: string; buildingId?: string };
        if (!parsed.wsKey || !parsed.buildingId) {
          json(res, 400, { error: 'wsKey and buildingId required' });
          return;
        }
        const result = await run(String(parsed.wsKey), String(parsed.buildingId));
        json(res, 200, result);
      } catch (error) {
        json(res, 500, { error: String((error && (error as Error).message) || error) });
      }
    },
  });

  void ctx;
  return [
    runtimeRoute,
    manual(ROUTE_ACTIVATE, (k, b) => runtime.manualActivate(k, b)),
    manual(ROUTE_PROBE, (k, b) => runtime.manualProbe(k, b)),
    manual(ROUTE_RESET, (k, b) => runtime.manualReset(k, b)),
  ];
}
