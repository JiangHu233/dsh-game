import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan, scanFromEmpty } from '../src/shared/signals/evaluator';
import { emptyRuntimeState, type RuntimeState, type SessionView } from '../src/shared/signals/types';
import type { PlacedBuilding } from '../src/shared/bucket';
import type { Wire } from '../src/shared/definitions/wires';

const LEGACY_LEVEL = '电平：高=运行 低=停止';

function b(id: string, typeId: string, extra?: Partial<PlacedBuilding>): PlacedBuilding {
  return { id, typeId, x: 0, y: 0, ...extra };
}
function w(id: string, kind: Wire['kind'], from: string, to: string, extra?: Partial<Wire>): Wire {
  return { id, kind, from, to, ...extra };
}
function sess(running: boolean, pending = false): SessionView {
  return { id: 'x', running, pendingInteraction: pending };
}
function sessions(map: Record<string, [boolean, boolean?]>): Record<string, SessionView> {
  const out: Record<string, SessionView> = {};
  for (const [id, v] of Object.entries(map)) {
    out[id] = { id, running: v[0], pendingInteraction: Boolean(v[1]) };
  }
  return out;
}

function scan1(placed: PlacedBuilding[], wires: Wire[], inputs?: Partial<Parameters<typeof scanFromEmpty>[2]>) {
  return scanFromEmpty(placed, wires, {
    now: 1000,
    sessions: {},
    ...inputs,
  });
}

/* ---------- 会话建筑：完成沿 / 电平模式 ---------- */

test('V7.1 完成沿：源会话跑完（忙碌下降沿）→ 下游激活；开跑不激活', () => {
  const placed = [
    b('A', 'session.building', { boundSessionId: 'sA' }),
    b('B', 'session.building', { boundSessionId: undefined }),
  ];
  const wires = [w('sig', 'signal', 'A', 'B')];

  const s1 = scan1(placed, wires, { sessions: sessions({ sA: [true] }) });
  assert.equal(s1.actions.filter((a) => a.type === 'activate').length, 0, '开跑不激活');
  assert.equal(s1.pulses.length, 0);

  const s2 = scan(placed, wires, s1.state, {
    now: 2000,
    sessions: sessions({ sA: [false] }),
  });
  const acts = s2.actions.filter((a) => a.type === 'activate');
  assert.equal(acts.length, 1);
  assert.deepEqual((acts[0] as any).buildingId, 'B');
  assert.equal(s2.pulses.length, 1, '完成信号脉冲');
});

test('V7.1 决策中算忙：pendingInteraction 不产生完成沿', () => {
  const placed = [b('A', 'session.building', { boundSessionId: 'sA' }), b('B', 'session.building')];
  const wires = [w('sig', 'signal', 'A', 'B')];
  const s1 = scan1(placed, wires, { sessions: sessions({ sA: [true] }) });
  const s2 = scan(placed, wires, s1.state, {
    now: 2000,
    sessions: sessions({ sA: [false, true] }), // running=false 但陷入决策
  });
  assert.equal(s2.actions.length, 0, '决策中不算完成');
  const s3 = scan(placed, wires, s2.state, { now: 3000, sessions: sessions({ sA: [false] }) });
  assert.equal(s3.actions.filter((a) => a.type === 'activate').length, 1, '真正跑完才激活');
});

test('V7.3 扇出：一源两下游各自独立激活', () => {
  const placed = [b('A', 'session.building', { boundSessionId: 'sA' }), b('B', 'session.building'), b('C', 'session.building')];
  const wires = [w('s1', 'signal', 'A', 'B'), w('s2', 'signal', 'A', 'C')];
  const s1 = scan1(placed, wires, { sessions: sessions({ sA: [true] }) });
  const s2 = scan(placed, wires, s1.state, { now: 2000, sessions: sessions({ sA: [false] }) });
  const targets = s2.actions.filter((a) => a.type === 'activate').map((a) => (a as any).buildingId);
  assert.deepEqual(targets.sort(), ['B', 'C']);
});

test('电平模式（V7.3）：高=运行（升沿激活） 低=停止（降沿取消）；旧 portMode 映射', () => {
  const placed = [
    b('SW', 'logic.switch', { config: { on: true } }),
    b('B', 'session.building', { boundSessionId: 'sB', config: { portMode: LEGACY_LEVEL } }),
  ];
  const wires = [w('sig', 'signal', 'SW', 'B')];
  const s1 = scan1(placed, wires, { sessions: sessions({ sB: [false] }) });
  const rise = s1.actions.find((a) => a.type === 'activate') as any;
  assert.ok(rise, '上升沿激活');
  assert.equal(rise.buildingId, 'B');

  const offPlaced = [b('SW', 'logic.switch', { config: { on: false } }), placed[1]];
  const s2 = scan(offPlaced, wires, s1.state, { now: 2000, sessions: sessions({ sB: [true] }) });
  const fall = s2.actions.find((a) => a.type === 'cancel') as any;
  assert.ok(fall, '下降沿取消');
  assert.equal(fall.sessionId, 'sB');
});

test('手动开关（V7.5）：拨 OFF→ON 上升沿激活；上电即为 ON 不触发（V7.1 同）', () => {
  const placed = [b('SW', 'logic.switch', { config: { on: true } }), b('B', 'session.building')];
  const wires = [w('sig', 'signal', 'SW', 'B')];
  const s0 = scan1(placed, wires); // 上电：记录电平，不放电
  assert.equal(s0.actions.filter((a) => a.type === 'activate').length, 0, '上电周期不放脉冲');
  const offPlaced = [b('SW', 'logic.switch', { config: { on: false } }), placed[1]];
  const s1 = scan(offPlaced, wires, s0.state, { now: 1500, sessions: {} });
  assert.equal(s1.actions.length, 0);
  const onPlaced = [placed[0], placed[1]];
  const s2 = scan(onPlaced, wires, s1.state, { now: 2000, sessions: {} });
  assert.equal(s2.actions.filter((a) => a.type === 'activate').length, 1, 'OFF→ON 触发');
});

/* ---------- 转换模块 ---------- */

test('锁存器链：文件脉冲 → 置位 → 下一周期电平激活会话；复位脉冲 → 电平撤销', () => {
  const placed = [
    b('S', 'sensor.file'),
    b('L', 'logic.latch'),
    b('B', 'session.building', { boundSessionId: 'sB', config: { portMode: LEGACY_LEVEL } }),
  ];
  const wires = [
    w('w1', 'signal', 'S', 'L', { toPort: 'set' }),
    w('w2', 'signal', 'L', 'B'),
  ];
  const idle = { sessions: sessions({ sB: [false] }) };
  const s0 = scan1(placed, wires, idle); // 上电
  assert.equal(s0.actions.length, 0);

  const s1 = scan(placed, wires, s0.state, { now: 1500, ...idle, fileChanged: { S: true } });
  assert.equal(s1.actions.length, 0, '置位当周期还不激活');
  assert.equal(s1.state.latch['L'], true);

  const s2 = scan(placed, wires, s1.state, { now: 2000, ...idle });
  assert.equal(s2.actions.filter((a) => a.type === 'activate').length, 1, '锁存电平上升沿激活');

  const s3 = scan(placed, wires, s2.state, { now: 3000, sessions: sessions({ sB: [true] }) });
  assert.equal(s3.actions.length, 0, '维持高电平不再激活');

  const s4 = scan(placed, wires, s3.state, {
    now: 4000,
    sessions: sessions({ sB: [true] }),
    fileChanged: { S: true },
  });
  assert.equal(s4.state.latch['L'], true, 'set 口再次置位');
  assert.equal(s4.actions.filter((a) => a.type === 'activate').length, 0);

  // 复位口
  const wiresReset = [w('w1', 'signal', 'S', 'L', { toPort: 'reset' }), wires[1]];
  const r0 = scan1(placed, wiresReset, idle);
  const rState = { ...r0.state, latch: { L: true } };
  const r1 = scan(placed, wiresReset, rState, { now: 2000, ...idle, fileChanged: { S: true } });
  assert.equal(r1.state.latch['L'], false, '复位口清零');
  const r2 = scan(placed, wiresReset, r1.state, { now: 3000, sessions: sessions({ sB: [true] }) });
  assert.equal(r2.actions.filter((a) => a.type === 'cancel').length, 1, '电平下降沿取消会话');
});

test('边沿检测器：电平翻转→脉冲，模式可选（上电不触发）', () => {
  const mk = (mode: string, on: boolean) => [
    b('SW', 'logic.switch', { config: { on } }),
    b('E', 'logic.edge', { config: { mode } }),
    b('B', 'session.building'),
  ];
  const wires = [w('w1', 'signal', 'SW', 'E'), w('w2', 'signal', 'E', 'B')];

  // 上升沿模式：上电 ON 不触发 → OFF 不触发 → ON 触发
  const s0 = scan1(mk('上升沿', true), wires);
  assert.equal(s0.actions.filter((a) => a.type === 'activate').length, 0, '上电不触发');
  const s1 = scan(mk('上升沿', false), wires, s0.state, { now: 1500, sessions: {} });
  assert.equal(s1.actions.filter((a) => a.type === 'activate').length, 0, '上升沿模式下降不触发');
  const s2 = scan(mk('上升沿', true), wires, s1.state, { now: 2000, sessions: {} });
  assert.equal(s2.actions.filter((a) => a.type === 'activate').length, 1, '上升沿触发');

  // 双沿模式：降沿也触发
  const b0 = scan1(mk('双沿', true), wires);
  assert.equal(b0.actions.filter((a) => a.type === 'activate').length, 0);
  const b1 = scan(mk('双沿', false), wires, b0.state, { now: 1500, sessions: {} });
  assert.equal(b1.actions.filter((a) => a.type === 'activate').length, 1, '双沿：降沿触发');
  const b2 = scan(mk('双沿', true), wires, b1.state, { now: 2000, sessions: {} });
  assert.equal(b2.actions.filter((a) => a.type === 'activate').length, 1, '双沿：升沿触发');
});

/* ---------- 逻辑门（双缓冲） ---------- */

test('与门：双缓冲——同周期开两开关不激活，下一周期才激活', () => {
  const placed = [
    b('S1', 'logic.switch', { config: { on: true } }),
    b('S2', 'logic.switch', { config: { on: true } }),
    b('G', 'logic.and'),
    b('B', 'session.building'),
  ];
  const wires = [w('w1', 'signal', 'S1', 'G'), w('w2', 'signal', 'S2', 'G'), w('w3', 'signal', 'G', 'B')];
  const s1 = scan1(placed, wires);
  assert.equal(s1.actions.filter((a) => a.type === 'activate').length, 0, '第一周期门读上一周期（全低）');
  const s2 = scan(placed, wires, s1.state, { now: 2000, sessions: {} });
  assert.equal(s2.actions.filter((a) => a.type === 'activate').length, 1, '第二周期门输出高，上升沿激活');
});

test('或门/非门', () => {
  const orPlaced = [b('S1', 'logic.switch', { config: { on: false } }), b('S2', 'logic.switch', { config: { on: true } }), b('G', 'logic.or'), b('B', 'session.building')];
  const wires = [w('w1', 'signal', 'S1', 'G'), w('w2', 'signal', 'S2', 'G'), w('w3', 'signal', 'G', 'B')];
  const o1 = scan1(orPlaced, wires);
  const o2 = scan(orPlaced, wires, o1.state, { now: 2000, sessions: {} });
  assert.equal(o2.actions.filter((a) => a.type === 'activate').length, 1, '或门一高即高');

  // 非门：双缓冲有一拍延迟——记录"输入高→输出低"，断开输入后第二拍放电
  const notPlaced = [b('S1', 'logic.switch', { config: { on: true } }), b('G', 'logic.not'), b('B', 'session.building')];
  const nw = [w('w1', 'signal', 'S1', 'G'), w('w2', 'signal', 'G', 'B')];
  const n1 = scan1(notPlaced, nw);
  assert.equal(n1.actions.length, 0, '上电不放电');
  const offNot = [b('S1', 'logic.switch', { config: { on: false } }), notPlaced[1], notPlaced[2]];
  const n2 = scan(offNot, nw, n1.state, { now: 2000, sessions: {} });
  assert.equal(n2.actions.length, 0, '门输出滞后一拍');
  const n3 = scan(offNot, nw, n2.state, { now: 3000, sessions: {} });
  assert.equal(n3.actions.filter((a) => a.type === 'activate').length, 1, '输入低 → 非门高放电');
});

/* ---------- 延时 / 计数 ---------- */

test('延时器：脉冲延后 N 秒放电', () => {
  const placed = [b('S', 'sensor.file'), b('D', 'logic.delay', { config: { seconds: 1 } }), b('B', 'session.building')];
  const wires = [w('w1', 'signal', 'S', 'D'), w('w2', 'signal', 'D', 'B')];
  const s1 = scan1(placed, wires, { fileChanged: { S: true } });
  assert.equal(s1.actions.length, 0);
  assert.equal(s1.state.delayUntil['D'], 2000, 'now(1000)+1s');

  const s2 = scan(placed, wires, s1.state, { now: 1500, sessions: {} });
  assert.equal(s2.actions.length, 0, '未到期');

  const s3 = scan(placed, wires, s2.state, { now: 2001, sessions: {} });
  assert.equal(s3.actions.filter((a) => a.type === 'activate').length, 1, '到期放电');
  assert.equal(s3.state.delayUntil['D'], undefined);
});

test('计数器：计满目标放电一次并清零', () => {
  const mkSwitch = (on: boolean) => [b('SW', 'logic.switch', { config: { on } }), b('C', 'logic.counter', { config: { target: 2 } }), b('B', 'session.building')];
  const wires = [w('w1', 'signal', 'SW', 'C'), w('w2', 'signal', 'C', 'B')];
  const s0 = scan1(mkSwitch(false), wires); // 上电（输入低）
  const p1 = mkSwitch(true);
  const s1 = scan(p1, wires, s0.state, { now: 1500, sessions: {} });
  assert.equal(s1.state.counters['C'], 1, '第一脉冲计数 1');
  const p2 = mkSwitch(false);
  const s2 = scan(p2, wires, s1.state, { now: 2000, sessions: {} });
  const p3 = mkSwitch(true);
  const s3 = scan(p3, wires, s2.state, { now: 3000, sessions: {} });
  assert.equal(s3.state.counters['C'], 0, '达标清零');
  assert.equal(s3.actions.filter((a) => a.type === 'activate').length, 1, '计满 2 放电');
});

/* ---------- 探测 + 条件切换器（示例链） ---------- */

test('探测：入口脉冲 → probe 动作；结果回填 → 按触发条件放电', () => {
  const placed = [
    b('S', 'sensor.file'),
    b('P', 'probe.model', { config: { trigger: '可用时', ports: { pulse: { visible: true }, level: { visible: false } } } }),
    b('B', 'session.building'),
  ];
  const wires = [w('w1', 'signal', 'S', 'P'), w('w2', 'signal', 'P', 'B', { fromPort: 'pulse' })];
  const s1 = scan1(placed, wires, { fileChanged: { S: true } });
  assert.deepEqual(s1.actions, [{ type: 'probe', buildingId: 'P', source: 'S' }]);

  const s2 = scan(placed, wires, s1.state, {
    now: 2000,
    sessions: {},
    probeResults: { P: { result: '可用', at: 1 } },
  });
  assert.equal(s2.actions.filter((a) => a.type === 'activate').length, 1, '可用时+可用 → 放电');

  const s3 = scan(placed, wires, s2.state, {
    now: 3000,
    sessions: {},
    probeResults: { P: { result: '不可用', at: 2 } },
  });
  assert.equal(s3.actions.length, 0, '可用时+不可用 → 不放电');
  assert.equal(s3.state.probe['P'].result, '不可用');
});

test('条件切换器（V7.6 示例链）：判定电平高=上口(modelA) 低=下口(modelB)，翻转才下发', () => {
  const placed = [
    b('MA', 'resource.model', { config: { model: 'p/model-a' } }),
    b('MB', 'resource.model', { config: { model: 'p/model-b' } }),
    b('P', 'probe.model'),
    b('SW', 'logic.switch2', { config: { mode: '条件电平' } }),
    b('B', 'session.building', { boundSessionId: 'sB' }),
  ];
  const wires = [
    w('wc1', 'model', 'MA', 'SW'),
    w('wc2', 'model', 'MB', 'SW'),
    w('wcond', 'signal', 'P', 'SW', { toPort: 'cond' }),
    w('wout', 'model', 'SW', 'B'),
  ];
  // 首次评估只记录
  const s1 = scan1(placed, wires, { sessions: sessions({ sB: [false] }) });
  assert.equal(s1.actions.length, 0, '首评不下发');
  assert.equal(s1.state.switchPass['SW'].pass, 1, '无判定电平 → 下口');

  // 判定可用 → 电平高 → 选上口 → selectModel(model-a)
  const s2 = scan(placed, wires, s1.state, {
    now: 2000,
    sessions: sessions({ sB: [false] }),
    probeResults: { P: { result: '可用', at: 1 } },
  });
  const sel = s2.actions.find((a) => a.type === 'selectModel') as any;
  assert.ok(sel, '翻转到上口');
  assert.equal(sel.model, 'model-a');

  // 维持可用：不下发
  const s3 = scan(placed, wires, s2.state, { now: 3000, sessions: sessions({ sB: [false] }) });
  assert.equal(s3.actions.length, 0, '电平未翻转不下发');

  // 判定不可用 → 电平低 → 下口 model-b
  const s4 = scan(placed, wires, s3.state, {
    now: 4000,
    sessions: sessions({ sB: [false] }),
    probeResults: { P: { result: '不可用', at: 2 } },
  });
  const sel4 = s4.actions.find((a) => a.type === 'selectModel') as any;
  assert.ok(sel4);
  assert.equal(sel4.model, 'model-b');
});

test('顺序切换器：触发脉冲按线序选路，交叉可选', () => {
  const mk = (cross?: string) => [
    b('PA', 'resource.prompt', { config: { text: '上口文本' } }),
    b('PB', 'resource.prompt', { config: { text: '下口文本' } }),
    b('SW', 'logic.switch2', { config: Object.assign({ ports: { trigger: { visible: true }, cond: { visible: false } } }, cross ? { pass: cross } : {}) }),
    b('B', 'session.building', { boundSessionId: 'sB' }),
  ];
  const wires = (swId: string) => [
    w('wc1', 'prompt', 'PA', swId),
    w('wc2', 'prompt', 'PB', swId),
    w('wt1', 'signal', 'S1', swId, { toPort: 'trigger' }),
    w('wt2', 'signal', 'S2', swId, { toPort: 'trigger' }),
    w('wout', 'prompt', swId, 'B'),
  ];
  const placed = mk();
  const allWires = [...wires('SW'), w('sA', 'signal', 'S1x', 'SW'), w('sBx', 'signal', 'S2x', 'SW')];
  // 用两个传感器做两根触发线
  const full = [
    b('S1', 'sensor.file'),
    b('S2', 'sensor.file'),
    placed[0],
    placed[1],
    placed[2],
    placed[3],
  ];
  const fullWires = [
    w('wc1', 'prompt', 'PA', 'SW'),
    w('wc2', 'prompt', 'PB', 'SW'),
    w('wt1', 'signal', 'S1', 'SW', { toPort: 'trigger' }),
    w('wt2', 'signal', 'S2', 'SW', { toPort: 'trigger' }),
    w('wout', 'prompt', 'SW', 'B'),
  ];
  const s1 = scan1(full, fullWires, { fileChanged: { S1: true } });
  const p1 = s1.actions.find((a) => a.type === 'prompt') as any;
  assert.ok(p1, '第一根触发线');
  assert.equal(p1.text, '上口文本');

  const s2 = scan(full, fullWires, s1.state, { now: 2000, sessions: sessions({ sB: [false] }), fileChanged: { S2: true } });
  const p2 = s2.actions.find((a) => a.type === 'prompt') as any;
  assert.ok(p2, '第二根触发线');
  assert.equal(p2.text, '下口文本');

  // 交叉：pass='交叉' 时第一根线放下口
  const crossed = mk('交叉');
  const cw = [
    w('wc1', 'prompt', 'PA', 'SW'),
    w('wc2', 'prompt', 'PB', 'SW'),
    w('wt1', 'signal', 'S1', 'SW', { toPort: 'trigger' }),
    w('wout', 'prompt', 'SW', 'B'),
  ];
  const cfull = [b('S1', 'sensor.file'), crossed[0], crossed[1], crossed[2], crossed[3]];
  const c1 = scan1(cfull, cw, { fileChanged: { S1: true } });
  const cp = c1.actions.find((a) => a.type === 'prompt') as any;
  assert.ok(cp);
  assert.equal(cp.text, '下口文本', '交叉翻转选路');
  void allWires;
});

/* ---------- 子代理槽 / 传感器 ---------- */

test('子代理槽：派生脉冲 → 向父会话请求派生（一个脉冲一次）', () => {
  const placed = [
    b('S', 'sensor.file'),
    b('SL', 'container.subagentSlot'),
    b('A', 'session.building', { boundSessionId: 'sA' }),
  ];
  const wires = [
    w('w1', 'signal', 'S', 'SL'),
    w('w2', 'subagentSlot', 'SL', 'A'),
  ];
  const s1 = scan1(placed, wires, { fileChanged: { S: true } });
  assert.deepEqual(s1.actions, [
    { type: 'requestSpawn', slotId: 'SL', parentSessionId: 'sA', source: 'S' },
  ]);
});

test('会话状态代理：done/failed/pending 各出口按沿放电，runLevel 电平', () => {
  const placed = [
    b('A', 'session.building', { boundSessionId: 'sA' }),
    b('PR', 'sensor.session'),
    b('B', 'session.building'),
  ];
  const wires = [
    w('wref', 'sessionRef', 'A', 'PR'),
    w('wrun', 'signal', 'PR', 'B', { fromPort: 'done' }),
  ];
  const s1 = scan1(placed, wires, { sessions: sessions({ sA: [true] }) });
  assert.equal(s1.actions.length, 0);
  const s2 = scan(placed, wires, s1.state, { now: 2000, sessions: sessions({ sA: [false] }) });
  assert.equal(s2.actions.filter((a) => a.type === 'activate').length, 1, 'done 出口完成沿激活');

  // failed 出口
  const wires2 = [wires[0], w('wfail', 'signal', 'PR', 'B', { fromPort: 'failed' })];
  const cfg = { ports: { failed: { visible: true } } };
  const placed2 = [placed[0], b('PR', 'sensor.session', { config: cfg }), placed[2]];
  const f1 = scan1(placed2, wires2, { sessions: sessions({ sA: [true] }) });
  const f2 = scan(placed2, wires2, f1.state, { now: 2000, sessions: sessions({ sA: [true, true] }) });
  // 失败状态: failed=true 但 running+pending … sessions helper 只有 running/pending；
  // 用原始对象表达 failed
  const f2b = scan(placed2, wires2, f1.state, {
    now: 2000,
    sessions: { sA: { id: 'sA', running: false, pendingInteraction: false, failed: true } as never },
  });
  assert.equal(f2b.actions.filter((a) => a.type === 'activate').length, 1, '失败沿激活');
  void f2;
});

/* ---------- 一次性 / 解锁 / 死线 ---------- */

test('一次性：自动化激活一次后耗尽，不再激活', () => {
  const placed = [b('S', 'sensor.file'), b('B', 'session.building', { config: { runMode: '一次性' } })];
  const wires = [w('w1', 'signal', 'S', 'B')];
  const s1 = scan1(placed, wires, { fileChanged: { S: true } });
  assert.equal(s1.actions.filter((a) => a.type === 'activate').length, 1);
  assert.ok(s1.state.exhausted['B'], '已标记耗尽');

  const s2 = scan(placed, wires, s1.state, { now: 2000, sessions: {}, fileChanged: { S: true } });
  assert.equal(s2.actions.filter((a) => a.type === 'activate').length, 0, '耗尽后不再激活');
  assert.ok(s2.hints.some((h) => h.indexOf('耗尽') !== -1));
});

test('trigger=解锁：信号不激活只提示', () => {
  const placed = [b('S', 'sensor.file'), b('B', 'session.building', { config: { trigger: '解锁' } })];
  const wires = [w('w1', 'signal', 'S', 'B')];
  const s1 = scan1(placed, wires, { fileChanged: { S: true } });
  assert.equal(s1.actions.length, 0);
  assert.ok(s1.hints.some((h) => h.indexOf('人工启动') !== -1));
});

test('脉冲直驱电平口的旧线判死线跳过（不崩溃不激活）', () => {
  const placed = [
    b('S', 'sensor.file'),
    b('B', 'session.building', { config: { portMode: LEGACY_LEVEL } }),
  ];
  const wires = [w('w1', 'signal', 'S', 'B')];
  const s1 = scan1(placed, wires, { fileChanged: { S: true } });
  assert.equal(s1.actions.length, 0);
});

test('旧线 implicitBusy：会话建筑信号线接条件口（V7.1 条件电平链兼容）', () => {
  const placed = [
    b('A', 'session.building', { boundSessionId: 'sA' }),
    b('PA', 'resource.prompt', { config: { text: '忙碌文案' } }),
    b('PB', 'resource.prompt', { config: { text: '空闲文案' } }),
    b('SW', 'logic.switch2', { config: { mode: '条件电平' } }),
    b('B', 'session.building', { boundSessionId: 'sB' }),
  ];
  const wires = [
    w('wc1', 'prompt', 'PA', 'SW'),
    w('wc2', 'prompt', 'PB', 'SW'),
    w('wcond', 'signal', 'A', 'SW'), // 旧线：无端口，落 cond（mode 条件电平），implicitBusy
    w('wout', 'prompt', 'SW', 'B'),
  ];
  const s1 = scan1(placed, wires, { sessions: sessions({ sA: [true], sB: [false] }) });
  assert.equal(s1.actions.length, 0, '首评只记录');
  assert.equal(s1.state.switchPass['SW'].pass, 0, '忙碌 → 上口');

  const s2 = scan(placed, wires, s1.state, { now: 2000, sessions: sessions({ sA: [false], sB: [false] }) });
  const p = s2.actions.find((a) => a.type === 'prompt') as any;
  assert.ok(p, '转空闲翻转下发');
  assert.equal(p.text, '空闲文案');
});

test('运行态可序列化往返（JSON）', () => {
  const placed = [b('S', 'sensor.file'), b('L', 'logic.latch')];
  const wires = [w('w1', 'signal', 'S', 'L', { toPort: 'set' })];
  const s1 = scan1(placed, wires, { fileChanged: { S: true } });
  const round = JSON.parse(JSON.stringify(s1.state)) as RuntimeState;
  assert.deepEqual(round, s1.state);
  assert.deepEqual(emptyRuntimeState().levels, {});
});

test('互斥组模式切换（求值层）：隐藏口判死线，可见口工作', () => {
  const mk = (mode: string) => [
    b('P', 'probe.model', { config: { trigger: '可用时', ports: { level: { visible: mode === 'level' }, pulse: { visible: mode === 'pulse' } } } }),
    b('B', 'session.building'),
  ];
  // level 线（默认模式）：
  const wiresLv = [w('w1', 'signal', 'P', 'B', { fromPort: 'level' })];
  const s0 = scanFromEmpty(mk('level'), wiresLv, {
    now: 1000,
    sessions: {},
    probeResults: { P: { result: '可用', at: 1 } },
  });
  assert.equal(s0.actions.filter((a) => a.type === 'activate').length, 0, '电平出口只保持电平不放脉冲');

  // 切到脉冲模式后：level 线判死（隐藏口），pulse 线正常放电
  const wiresPulse = [w('w2', 'signal', 'P', 'B', { fromPort: 'pulse' })];
  const p0 = scanFromEmpty(mk('pulse'), wiresPulse, {
    now: 1000,
    sessions: {},
    probeResults: { P: { result: '可用', at: 1 } },
  });
  assert.equal(p0.actions.filter((a) => a.type === 'activate').length, 1, '脉冲模式放电激活');

  // level 线在脉冲模式下：死线（无动作）
  const s1 = scanFromEmpty(mk('pulse'), wiresLv, {
    now: 1000,
    sessions: {},
    probeResults: { P: { result: '可用', at: 1 } },
  });
  assert.equal(s1.actions.length, 0, '隐藏口线不收发');
});
