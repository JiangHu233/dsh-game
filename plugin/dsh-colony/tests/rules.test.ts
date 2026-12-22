import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assignSlotClaims,
  type ChildSummary,
} from '../src/shared/claims';
import { planDemoSeed, buildDemoBucketV2 } from '../src/shared/seed';
import { EMPTY_BUCKET, normalizeBucket, normalizeSaves, workspaceKey } from '../src/shared/bucket';
import {
  sessionRowsOf,
  refineSessionRows,
  isBusy,
  pendingKindLabel,
  statusColor,
  sessionsInColony,
  resolveObservedSessionId,
} from '../src/shared/status';
import {
  aggregateTokenStats,
  formatTokenCount,
  stepTokenRate,
  tokenRateDisplay,
} from '../src/shared/stats';

/* ---------- 槽位认领 ---------- */

function child(id: string, running = true): ChildSummary {
  return { sessionId: id, running, updatedAt: 1 };
}

test('认领：新子代理分配给父会话接入的空闲槽', () => {
  const r = assignSlotClaims({
    childrenIdx: { parent1: [child('kid1')] },
    placed: [
      { id: 'b1', typeId: 'session.building', x: 0, y: 0, boundSessionId: 'parent1' },
      { id: 'slot1', typeId: 'container.subagentSlot', x: 0, y: 0, config: {} },
    ],
    wires: [{ id: 'w1', kind: 'subagentSlot', from: 'slot1', to: 'b1' }],
  });
  assert.deepEqual(r.changes, [{ slotId: 'slot1', childId: 'kid1' }]);
});

test('认领修复：同父双空闲槽不认领同一个子代理', () => {
  const r = assignSlotClaims({
    childrenIdx: { parent1: [child('kid1'), child('kid2')] },
    placed: [
      { id: 'b1', typeId: 'session.building', x: 0, y: 0, boundSessionId: 'parent1' },
      { id: 'slot1', typeId: 'container.subagentSlot', x: 0, y: 0, config: {} },
      { id: 'slot2', typeId: 'container.subagentSlot', x: 1, y: 0, config: {} },
    ],
    wires: [
      { id: 'w1', kind: 'subagentSlot', from: 'slot1', to: 'b1' },
      { id: 'w2', kind: 'subagentSlot', from: 'slot2', to: 'b1' },
    ],
  });
  const ids = r.changes.filter((c) => c.childId).map((c) => c.childId);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1], '两个槽不得认领同一个子代理');
});

test('认领：消失的子代理释放槽位', () => {
  const r = assignSlotClaims({
    childrenIdx: {},
    placed: [
      { id: 'slot1', typeId: 'container.subagentSlot', x: 0, y: 0, config: { childId: 'ghost' } },
    ],
    wires: [],
  });
  assert.deepEqual(r.changes, [{ slotId: 'slot1' }]);
});

test('认领：已认领槽不重复分配；未被连线接入的子代理不抢槽', () => {
  const r = assignSlotClaims({
    childrenIdx: { parent1: [child('kid1')] },
    placed: [
      { id: 'b1', typeId: 'session.building', x: 0, y: 0, boundSessionId: 'parent1' },
      { id: 'slot1', typeId: 'container.subagentSlot', x: 0, y: 0, config: { childId: 'kid1' } },
    ],
    wires: [{ id: 'w1', kind: 'subagentSlot', from: 'slot1', to: 'b1' }],
  });
  assert.deepEqual(r.changes, []);
});

/* ---------- 种子守卫 ---------- */

test('种子：完成过则跳过；无工作区跳过', () => {
  assert.equal(planDemoSeed({ demoDone: '1', workspaces: [{ id: 'a' }], saves: {} }).kind, 'skip-done');
  assert.equal(planDemoSeed({ demoDone: null, workspaces: [], saves: {} }).kind, 'skip-no-workspace');
});

test('种子：真实建筑绝不触碰（非靶场）', () => {
  const saves = normalizeSaves({ real: { placed: [{ id: 'mine', typeId: 'session.building', x: 0, y: 0 }] } });
  const d = planDemoSeed({
    demoDone: null,
    workspaces: [{ id: 'real', path: 'G:\\proj' }],
    saves,
  });
  assert.deepEqual(d, { kind: 'skip-real', key: 'real' });
});

test('种子：靶场（default-workspace）可覆盖', () => {
  const saves = normalizeSaves({ ws: { placed: [{ id: 'mine', typeId: 'session.building', x: 0, y: 0 }] } });
  const d = planDemoSeed({
    demoDone: null,
    workspaces: [{ id: 'ws', path: 'G:\\default-workspace' }],
    saves,
  });
  assert.equal(d.kind, 'seed');
  if (d.kind === 'seed') assert.equal(d.playground, true);
});

test('种子：优先选 default-workspace 靶场', () => {
  const d = planDemoSeed({
    demoDone: null,
    workspaces: [{ id: 'a' }, { id: 'demo', path: '/x/default-workspace' }],
    saves: {},
  });
  assert.equal(d.kind, 'seed');
  if (d.kind === 'seed') assert.equal(d.key, 'demo');
});

test('种子：空桶或纯演示桶可写', () => {
  const empty = planDemoSeed({ demoDone: null, workspaces: [{ id: 'w' }], saves: {} });
  assert.equal(empty.kind, 'seed');
  const demoOnly = normalizeSaves({ w: { placed: [{ id: 'demo-x', typeId: 'resource.model', x: 0, y: 0 }] } });
  const d2 = planDemoSeed({ demoDone: null, workspaces: [{ id: 'w' }], saves: demoOnly });
  assert.equal(d2.kind, 'seed');
});

test('演示桶形状：切换器示例链完整', () => {
  const b = buildDemoBucketV2();
  const ids = b.placed.map((p) => p.id);
  assert.ok(ids.includes('demo-model-a') && ids.includes('demo-switch2') && ids.includes('demo-session-main'));
  assert.equal(b.wires.length, 8);
});

/* ---------- bucket / workspaceKey ---------- */

test('bucket 归一化：缺省回默认、坏字段丢弃', () => {
  const b = normalizeBucket({ placed: 'junk', camera: { x: 1 }, extra: true });
  assert.deepEqual(b.placed, []);
  assert.deepEqual(b.camera, EMPTY_BUCKET.camera);
  assert.deepEqual(b.dismissedSessionIds, []);
  const full = normalizeBucket({ placed: [{ id: 'x', typeId: 't', x: 1, y: 2 }], camera: { x: 9, y: 9, zoom: 40 } });
  assert.equal(full.camera.zoom, 40);
  assert.equal(full.placed.length, 1);
});

test('normalizeSaves：整表归一化', () => {
  const all = normalizeSaves({ a: null, b: { placed: [] } });
  assert.deepEqual(all.a, EMPTY_BUCKET);
  assert.deepEqual(all.b, EMPTY_BUCKET);
  assert.deepEqual(normalizeSaves('junk'), {});
});

test('workspaceKey：id / workspaceId / 索引回退', () => {
  assert.equal(workspaceKey({ id: 'x' }, 3), 'x');
  assert.equal(workspaceKey({ workspaceId: 'y' }, 3), 'y');
  assert.equal(workspaceKey(null, 3), 'ws-3');
  assert.equal(workspaceKey({}, undefined), 'ws-x');
});

/* ---------- 会话状态口径 ---------- */

test('sessionRowsOf：过滤 blank/归档/子代理并按时间降序', () => {
  const rows = sessionRowsOf({
    byId: {
      a: { id: 'a', updatedAt: 1 },
      b: { id: 'b', updatedAt: 3, blank: true },
      c: { id: 'c', updatedAt: 5, archived: true },
      d: { id: 'd', updatedAt: 7, origin: 'subagent' },
      e: { id: 'e', updatedAt: 9 },
    },
  });
  assert.deepEqual(rows.map((r) => r.id), ['e', 'a']);
});

test('状态口径红线：completed = 完成未读；忙碌含决策中', () => {
  const rows = refineSessionRows(
    [{ id: 'x', running: true }],
    null,
    { get: () => ({ running: false, completionUnread: true, completionFailed: false, pendingInteraction: { kind: 'approval' } }) },
  );
  const row = rows[0];
  assert.equal(row.completed, true, 'completed 必须是完成未读');
  assert.equal(row.pendingInteraction, true);
  assert.equal(row.pendingKind, 'approval');
  assert.equal(row.running, false);
  assert.equal(isBusy(row), true, '决策中算忙');
});

test('refineSessionRows：statusMap 缺席时保持旧行为并补子代理数', () => {
  const rows = refineSessionRows(
    [{ id: 'x', running: true }],
    {
      byId: { kid: { id: 'kid', running: true } },
      projectionsBySession: { x: { values: { subagentCatalog: [{ id: 'kid' }, { id: 'ext', mode: 'external' }] } } },
    },
    null,
  );
  assert.equal(rows[0].running, true);
  assert.equal(rows[0].runningSubagentCount, 1, 'external 子代理不计入');
});

test('pendingKindLabel / statusColor', () => {
  assert.equal(pendingKindLabel('approval'), '待审批');
  assert.equal(pendingKindLabel('plan-review'), '待审计划');
  assert.equal(pendingKindLabel('question'), '待回答');
  assert.equal(pendingKindLabel(undefined), '待决策');
  assert.equal(statusColor(null), '#8a93a5');
  assert.equal(statusColor({ pendingInteraction: true } as never), '#e0a63c');
  assert.equal(statusColor({ running: true } as never), '#4f9cf0');
});

test('sessionsInColony：cwd 前缀匹配', () => {
  assert.equal(sessionsInColony({ cwd: 'G:\\a\\b' }, 'G:\\a'), true);
  assert.equal(sessionsInColony({ cwd: 'G:\\ab' }, 'G:\\a'), false);
  assert.equal(sessionsInColony({ cwd: '/x/y' }, '/x'), true);
  assert.equal(sessionsInColony({ cwd: '/x' }, undefined), false);
});

test('resolveObservedSessionId：绑定优先，其次 sessionRef 来源建筑', () => {
  const placedById = {
    b1: { id: 'b1', typeId: 'session.building', x: 0, y: 0, boundSessionId: 's1' },
    sensor: { id: 'sensor', typeId: 'sensor.file', x: 0, y: 0 },
    sensor2: { id: 'sensor2', typeId: 'sensor.session', x: 0, y: 0, boundSessionId: 'sDirect' },
  };
  const wires = [{ kind: 'sessionRef', to: 'sensor', from: 'b1' }];
  assert.equal(resolveObservedSessionId(placedById['sensor2'], wires, placedById), 'sDirect');
  assert.equal(resolveObservedSessionId(placedById['sensor'], wires, placedById), 's1');
  assert.equal(resolveObservedSessionId(placedById['sensor'], [], placedById), null);
});

/* ---------- token 统计 ---------- */

test('formatTokenCount：紧凑单位（≥100k 取整，与 V7.1 行为一致）', () => {
  assert.equal(formatTokenCount(942), '942');
  assert.equal(formatTokenCount(57830), '57.8k');
  assert.equal(formatTokenCount(578300), '578k');
  assert.equal(formatTokenCount(191000000), '191M');
});

test('aggregateTokenStats：聚合与逐会话', () => {
  const stats = aggregateTokenStats([
    {
      id: 'a',
      values: {
        sessionStats: { turns: 2, steps: 6, decodeMs: 1000, decodeTokens: 500 },
        tokenUsage: { uncachedInputTokens: 100, outputTokens: 50, cacheReadTokens: 100, cacheWriteTokens: 0 },
        contextPressure: { projectedTokens: 50000, contextWindow: 100000 },
      },
    },
  ]);
  assert.equal(stats.turns, 2);
  assert.equal(stats.tokPerSec, 500);
  assert.equal(stats.cacheHit, 50);
  assert.equal(stats.contextPct, 50);
  assert.equal(stats.contextBySession['a'], 50);
  assert.equal(stats.sum, 250);
});

test('stepTokenRate：EMA 平滑与初始化', () => {
  const init = { lastSum: null, lastTs: 0, rate: null };
  const s1 = stepTokenRate(init, 100, 60000);
  assert.equal(s1.rate, null, '首样只记录');
  const s2 = stepTokenRate(s1, 700, 120000);
  assert.equal(s2.rate, 600, '(700-100)/1min');
  const s3 = stepTokenRate(s2, 1900, 180000);
  assert.equal(s3.rate, 900, 'EMA 0.5：600*0.5 + 1200*0.5');
  assert.deepEqual(stepTokenRate(s3, null, 240000), s3, 'null 原样返回');
});

test('tokenRateDisplay：趋势箭头', () => {
  assert.deepEqual(tokenRateDisplay(null), { rate: null, tri: '' });
  assert.deepEqual(tokenRateDisplay(-5), { rate: 0, tri: '' });
  assert.deepEqual(tokenRateDisplay(499), { rate: 499, tri: '▼' });
  assert.deepEqual(tokenRateDisplay(2000), { rate: 2000, tri: '▼▼▼' });
});
