/**
 * 存储域 schema 与域名（ADR-0023：域名全局唯一，带前缀）。
 * D 阶段的 additive 变更（域名与 version 不动，向后兼容）：
 *  - 补 dismissedSessionIds / camera（🟡 隐患1：旧 schema 默认 strip，
 *    页面这两字段从未真正持久化，仅靠 localStorage 兜底）；
 *  - 新增 _runtime（自动化运行态，Host 专用；页面 POST 会被剥离）。
 * 注意：zod 默认 strip 未知键 —— 本 schema 是白名单，新增字段必须在这里声明。
 */
import { z } from 'zod';
import { DOMAIN_NAME, DOMAIN_VERSION, SAVES_TABLE } from '../../shared/contract';
import type { ColonyBucket } from '../../shared/bucket';

/** 存档桶 schema（Host 落盘校验）。 */
export const COLONY_BUCKET = z.object({
  placed: z.array(z.any()).default([]),
  overrides: z.record(z.string(), z.any()).default({}),
  wires: z.array(z.any()).default([]),
  sessionConfigs: z.record(z.string(), z.any()).default({}),
  dismissedSessionIds: z.array(z.string()).default([]),
  camera: z.object({ x: z.number(), y: z.number(), zoom: z.number() }).default({ x: 3, y: 2, zoom: 28 }),
  /** 自动化运行态（signals/types.ts RuntimeState），Host 专用；页面写值被剥离。 */
  _runtime: z.any().optional(),
});

export type ColonyBucketValue = z.infer<typeof COLONY_BUCKET>;

/** 落盘桶形状：页面配置面 + Host 运行态面。 */
export interface StoredBucket extends ColonyBucket {
  _runtime?: unknown;
}

export const COLONY_DOMAIN = {
  name: DOMAIN_NAME,
  version: DOMAIN_VERSION,
  tables: {
    [SAVES_TABLE]: { valueSchema: COLONY_BUCKET },
  },
};

/** 运行态键（写入 bucket._runtime）。 */
export const RUNTIME_KEY = '_runtime';

/** 判定对象是否带运行态键。 */
export function hasRuntime(bucket: unknown): boolean {
  return Boolean(bucket && typeof bucket === 'object' && RUNTIME_KEY in (bucket as object));
}
