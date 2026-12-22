/**
 * 演示种子（示例链路）判定与数据。
 * 来源：client.js buildDemoBucketV2(L63-86) 与种子 effect 的守卫(L2908-2948)。
 * 守卫是纯业务规则，抽出来供测试钉住：
 *  - 只跑一次（localStorage DEMO_KEY）；
 *  - 靶场 = default-workspace（可覆盖旧演示/手搭链）；
 *  - 其余工作区“真实建筑绝不触碰”。
 */
import { EMPTY_BUCKET, normalizeBucket, workspaceKey, type ColonyBucket } from './bucket';

/** 工作区条目（只取种子判定用到的字段）。 */
export interface WorkspaceLike {
  id?: string;
  workspaceId?: string;
  path?: string;
  title?: string;
  name?: string;
}

export interface SeedInput {
  /** localStorage 的 DEMO_KEY 值（null = 从未写过） */
  demoDone: string | null;
  workspaces: WorkspaceLike[];
  saves: Record<string, ColonyBucket>;
}

export type SeedDecision =
  | { kind: 'skip-done' }
  | { kind: 'skip-no-workspace' }
  | { kind: 'skip-real'; key: string }
  | { kind: 'foreign-guard'; key: string }
  | { kind: 'seed'; key: string; bucket: ColonyBucket; playground: boolean };

function isDemoPlayground(ws: WorkspaceLike): boolean {
  return Boolean(ws.path && String(ws.path).indexOf('default-workspace') !== -1);
}

/** 种子判定：返回要执行的写档动作或跳过原因。 */
export function planDemoSeed(input: SeedInput): SeedDecision {
  if (input.demoDone) return { kind: 'skip-done' };
  const items = input.workspaces || [];
  if (!items.length) return { kind: 'skip-no-workspace' };
  let target: WorkspaceLike | null = null;
  for (const w of items) {
    if (!target && w.path && String(w.path).indexOf('default-workspace') !== -1) target = w;
  }
  if (!target) target = items[0];

  const key = workspaceKey(target, 0);
  const playground = isDemoPlayground(target);
  const bucket0 = input.saves[key];
  const placedIds =
    bucket0 && Array.isArray(bucket0.placed) ? bucket0.placed.map((p) => String(p.id)) : [];
  const hasDemoState = placedIds.some(
    (id) => id.indexOf('seed-') === 0 || id.indexOf('demo-') === 0,
  );
  // 真实建筑绝不触碰（靶场例外）
  if (placedIds.length && !hasDemoState && !playground) {
    return { kind: 'skip-real', key };
  }
  // 二层守卫（对应原 setSaves updater）：混有非演示建筑且非靶场 → 不写
  const foreign = placedIds.some(
    (id) => id.indexOf('seed-') !== 0 && id.indexOf('demo-') !== 0,
  );
  if (placedIds.length && foreign && !playground) {
    return { kind: 'foreign-guard', key };
  }
  return { kind: 'seed', key, bucket: buildDemoBucketV2(), playground };
}

/** 🌱 实战示例 v3（条件电平 if/else）：客户端权威写入的演示桶。 */
export function buildDemoBucketV2(): ColonyBucket {
  return normalizeBucket({
    ...EMPTY_BUCKET,
    placed: [
      { id: 'demo-model-a', typeId: 'resource.model', x: 1, y: 0, w: 1, h: 1, config: { model: 'deepseek/deepseek-chat' } },
      { id: 'demo-model-b', typeId: 'resource.model', x: 1, y: 6, w: 1, h: 1, config: { model: 'deepseek/deepseek-reasoner' } },
      { id: 'demo-switch-manual', typeId: 'logic.switch', x: 1, y: 3, w: 1, h: 1, config: {} },
      { id: 'demo-probe', typeId: 'probe.model', x: 4, y: 2, w: 1, h: 1, config: { trigger: '不可用时' } },
      { id: 'demo-switch2', typeId: 'logic.switch2', x: 7, y: 2, w: 2, h: 2, config: { mode: '条件电平' } },
      { id: 'demo-session-main', typeId: 'session.building', x: 12, y: 2, w: 2, h: 2, config: { prompt: '请用一句话报告你当前使用的模型。', model: 'deepseek/deepseek-chat' } },
    ],
    overrides: {},
    wires: [
      { id: 'demo-w01', kind: 'signal', from: 'demo-switch-manual', to: 'demo-probe' },
      { id: 'demo-w02', kind: 'signal', from: 'demo-session-main', to: 'demo-probe' },
      { id: 'demo-w03', kind: 'model', from: 'demo-model-a', to: 'demo-probe' },
      { id: 'demo-w04', kind: 'signal', from: 'demo-probe', to: 'demo-switch2' },
      { id: 'demo-w05', kind: 'model', from: 'demo-model-a', to: 'demo-switch2' },
      { id: 'demo-w06', kind: 'model', from: 'demo-model-b', to: 'demo-switch2' },
      { id: 'demo-w07', kind: 'model', from: 'demo-switch2', to: 'demo-session-main' },
      { id: 'demo-w08', kind: 'model', from: 'demo-model-a', to: 'demo-session-main' },
    ],
    sessionConfigs: {},
  });
}
