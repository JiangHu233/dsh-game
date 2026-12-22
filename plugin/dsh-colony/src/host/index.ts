/**
 * DSH殖民地 Host 半：存档域（colony_colony）+ HTTP 桥 + 并行会话感知 +
 * 自动化常驻运行时。本文件只做装配；行为分别在 storage/http/awareness/runtime。
 *
 * 安全规则（ADR-0023 修订）：storageDomain.open 冲突（already-open）会以
 * fatal load failure 崩掉插件服务进程 —— open 失败绝不逃逸（storage/boot.ts）。
 */
import type { Domain, HostContext } from './types/dsh';
import { Lifecycle } from './lifecycle';
import { normalizeSaves } from '../shared/bucket';
import { COLONY_BUCKET, type StoredBucket } from './storage/schema';
import { bootStorage } from './storage/boot';
import { loadSavesRaw } from './storage/fallback-files';
import { createRouteRegistrar } from './http/router';
import { createStateRoute } from './http/routes/state';
import { createPurgeRoute } from './http/routes/purge';
import { createPresetsRoute } from './http/routes/presets';
import { createRuntimeRoutes } from './runtime/routes';
import { AutomationRuntime } from './runtime/driver';
import { createAwarenessCache, refreshAwareness } from './awareness';
import { registerPeerAwarenessSection } from './prompt/sections/peer-awareness';

export const inject = [
  'storageDomain',
  'webServer',
  'agentPresets',
  'sessionPersistence',
  'systemPrompt',
  'sessionController',
  'workspaceChanges',
  'sessionProjections',
  'llm',
  'workspaceFiles',
  'sessions',
];

export function apply(ctx: HostContext) {
  const lifecycle = new Lifecycle();
  let domain: Domain | null = null;
  let rev = 0;

  /* ---------- 存档读写（domain 优先，降级直读落盘） ---------- */

  const loadAllBuckets = async (): Promise<Record<string, StoredBucket>> => {
    const d = domain;
    if (d) {
      const table = d.table('saves');
      const out: Record<string, StoredBucket> = {};
      for (const key of table.keys()) {
        out[key] = (table.get(key) || {}) as StoredBucket;
      }
      return out;
    }
    // 降级：热重载残留时直读落盘 JSON（感知/扫描只读可用）
    const raw = await loadSavesRaw();
    return normalizeSaves(raw) as Record<string, StoredBucket>;
  };

  const patchBucket = async (
    wsKey: string,
    patch: (bucket: StoredBucket) => StoredBucket,
  ): Promise<void> => {
    const d = domain;
    if (!d) throw new Error('colony domain unavailable');
    const table = d.table('saves');
    const stored = COLONY_BUCKET.parse((table.get(wsKey) || {}) as unknown) as StoredBucket;
    await table.put(wsKey, COLONY_BUCKET.parse(patch(stored) as unknown));
  };

  /* ---------- 自动化运行时 ---------- */

  const driver = new AutomationRuntime({
    ctx,
    lifecycle,
    getDomain: () => domain,
    loadAllBuckets,
    patchBucket,
  });

  /* ---------- HTTP 桥 ---------- */

  const routes = [
    createStateRoute({
      ctx,
      getDomain: () => domain,
      getRev: () => rev,
      bumpRev: () => { rev += 1; },
      getRuntime: (wsKey) => driver.getRuntime(wsKey),
    }),
    createPurgeRoute(ctx),
    createPresetsRoute(ctx),
    ...createRuntimeRoutes(ctx, driver),
  ];
  const registerRoutes = createRouteRegistrar(ctx, (d) => lifecycle.add(d));

  bootStorage(lifecycle, ctx, routes, registerRoutes, (d) => {
    domain = d;
    // 域就绪后启动常驻运行时（降级时 runtime 仍以内存态运行，落盘跳过）
    void driver.start();
  });

  /* ---------- 并行会话感知（ADR-0043） ---------- */

  const awarenessCache = createAwarenessCache();
  registerPeerAwarenessSection(ctx, awarenessCache, (d) => lifecycle.add(d));
  lifecycle.setInterval(() => {
    void refreshAwareness(ctx, awarenessCache, loadAllBuckets, () => lifecycle.isDisposed);
  }, 10000);
  lifecycle.setTimeout(() => {
    void refreshAwareness(ctx, awarenessCache, loadAllBuckets, () => lifecycle.isDisposed);
  }, 2500);

  /* ---------- 退场清理 ---------- */

  return function () {
    lifecycle.dispose();
    if (domain) {
      try { domain.close(); } catch { /* ignore */ }
      domain = null;
    }
  };
}
