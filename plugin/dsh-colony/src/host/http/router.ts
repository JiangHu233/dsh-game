/**
 * HTTP 路由注册（来源：index.js json(L29-32) + registerRoutes(L47-59)）。
 * 注册失败不逃逸（逐条 try/catch + 日志），路径去重防重复注册。
 */
import type { HostContext, HostRequest, HostResponse, RouteDef } from '../types/dsh';
import { logError, logInfo } from '../log';

export function json(res: HostResponse, code: number, payload: unknown): void {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

export async function readBody(req: HostRequest): Promise<string> {
  let body = '';
  for await (const chunk of req) body += String(chunk);
  return body;
}

export function createRouteRegistrar(ctx: HostContext, addDisposer: (d: () => void) => void): (routes: readonly RouteDef[]) => void {
  const registeredPaths: Record<string, true> = {};
  return (routes) => {
    for (const route of routes) {
      if (registeredPaths[route.path]) continue;
      try {
        addDisposer(ctx.webServer!.register(route));
        registeredPaths[route.path] = true;
        logInfo('route registered: ' + route.path);
      } catch (error) {
        logError('route register failed: ' + route.path);
      }
    }
  };
}

export type { HostRequest, HostResponse, RouteDef };
