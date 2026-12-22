/**
 * 存储域 boot：open 重试 + disposed 旗标 + 降级（ADR-0023 铁律，
 * 逐行继承 V7.1 index.js boot(L425-460) 的防护语义）。
 *
 * - open 失败绝不逃逸：重试（500ms × 60 次），超限降级存活；
 * - `already open`（热重载残留）：旧实例仍在服务全部路由——重复注册会被
 *   宿主拒绝并由 router 识别为「已在服务」（幂等），这里只做可见性记录；
 * - open 飞行中 disposed：立即 close 打开的域。
 */
import type { Domain, HostContext } from '../types/dsh';
import { Lifecycle } from '../lifecycle';
import { logError, logInfo } from '../log';
import { COLONY_DOMAIN } from './schema';

export const OPEN_RETRY_LIMIT = 60;
export const OPEN_RETRY_MS = 500;

export interface BootResult {
  domain: Domain | null;
  /** 降级存活时为 true（already-open 等永久失败） */
  degraded: boolean;
}

export function bootStorage<R extends { path: string }>(
  lifecycle: Lifecycle,
  ctx: HostContext,
  routes: readonly R[],
  registerRoutes: (routes: readonly R[]) => void,
  onDomain: (domain: Domain) => void,
): void {
  let openAttempt = 0;
  const boot = (): void => {
    if (lifecycle.isDisposed) return;
    openAttempt += 1;
    let opened: Domain | null = null;
    Promise.resolve()
      .then(() => (ctx.storageDomain as NonNullable<HostContext['storageDomain']>).open(COLONY_DOMAIN))
      .then((d) => {
        if (lifecycle.isDisposed) {
          try { d.close(); } catch { /* ignore */ }
          return;
        }
        opened = d;
        onDomain(d);
        registerRoutes(routes);
      })
      .catch((error: unknown) => {
        try { if (opened) opened.close(); } catch { /* ignore */ }
        opened = null;
        if (lifecycle.isDisposed) return;
        // 可观测性：boot 失败绝不能静默（ADR-0023 铁律 1 的补充）
        const msg = String((error && (error as Error).message) || error);
        logError(`storageDomain.open failed (${openAttempt}/${OPEN_RETRY_LIMIT}): ${msg}`);
        // 热重载残留：旧实例仍持有 domain 时，purge 与手动路由不依赖 domain，立即单独注册；
        // state/presets 由旧实例继续服务直到进程重启。
        if (msg.indexOf('already open') !== -1) {
          // 旧实例仍在服务：state/presets/purge 均由旧实例继续；重复注册会被
          // 宿主拒绝并被 router 识别为「已在服务」（幂等）。这里只做可见性记录。
          logInfo('previous instance still holds the domain; purge/state stay served by it');
        }
        if (openAttempt <= OPEN_RETRY_LIMIT) {
          lifecycle.setTimeout(boot, OPEN_RETRY_MS);
        }
        // 超过上限：降级存活（无域无路由），绝不抛出
      });
  };
  boot();
}

/** 全部域依赖路由的路径清单（boot 成功才注册）。 */
export const DOMAIN_ROUTES = [ROUTE_STATE, ROUTE_PURGE, ROUTE_PRESETS, ROUTE_RUNTIME, ROUTE_ACTIVATE, ROUTE_PROBE, ROUTE_RESET];
