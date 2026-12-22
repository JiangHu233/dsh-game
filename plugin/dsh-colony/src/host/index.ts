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

/**
 * 必需服务注入（cordis 语义：激活期解析，缺失即 fatal load failure —— 见 04 §四）。
 * 只列已验证存在于宿主 cordis 容器的服务（V7.1 同款 7 个）。
 * 其余能力（投影 / 模型判活 / 文件指纹 / live 会话句柄）为可选增强：
 * 经 ctx.get 运行时探测（不存在返回 null，不致命），拿不到自动降级。
 */
export const inject = [
  'storageDomain',
  'webServer',
  'agentPresets',
  'sessionPersistence',
  'systemPrompt',
  'sessionController',
  'workspaceChanges',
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

  // 可选增强服务：cordis ctx.get 是安全解析（不存在/未激活返回 null，不抛错、不 fatal）。
  // 这四个不进 inject —— 第三方 profile 不保证它们作为 cordis 服务存在（本次 fatal 的教训）。
  const optionalService = (name: string): unknown => {
    try {
      const getter = (ctx as unknown as { get?: (n: string) => unknown }).get;
      return typeof getter === 'function' ? getter.call(ctx, name) : null;
    } catch {
      return null;
    }
  };
  const optional = {
    sessionProjections: optionalService('sessionProjections') as import('./types/dsh').SessionProjectionsService | null,
    llm: optionalService('llm') as import('./types/dsh').LlmService | null,
    workspaceFiles: optionalService('workspaceFiles') as import('./types/dsh').WorkspaceFilesService | null,
    sessions: optionalService('sessions') as import('./types/dsh').SessionsService | null,
  };

  const driver = new AutomationRuntime({
    ctx,
    lifecycle,
    getDomain: () => domain,
    loadAllBuckets,
    patchBucket,
    optional,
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
