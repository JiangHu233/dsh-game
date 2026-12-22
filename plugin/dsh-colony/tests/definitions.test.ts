import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDINGS,
  BUILDING_IDS,
  CATEGORIES,
  defOf,
  categoryOf,
} from '../src/shared/definitions/buildings';
import { WIRE_KINDS, WIRE_KIND_IDS } from '../src/shared/definitions/wires';

/** V7.1 注册表的 24 个旧类型，一个都不能少（零迁移红线）。 */
const LEGACY_IDS = [
  'session.building',
  'processor.promptList',
  'processor.direct',
  'processor.template',
  'processor.section',
  'resource.prompt',
  'resource.skill',
  'resource.model',
  'resource.preset',
  'logic.and',
  'logic.or',
  'logic.not',
  'logic.delay',
  'logic.counter',
  'logic.switch',
  'logic.switch2',
  'probe.model',
  'sensor.file',
  'sensor.test',
  'sensor.session',
  'container.subagentSlot',
  'container.config',
  'container.reader',
  'container.globalSkill',
];

test('旧 24 型全部保留', () => {
  for (const id of LEGACY_IDS) {
    assert.ok(BUILDINGS[id], `缺少旧类型 ${id}`);
  }
  assert.equal(LEGACY_IDS.length, 24);
});

test('新器件已登记：边沿检测器 / 锁存器', () => {
  assert.ok(BUILDINGS['logic.edge'], '缺少 logic.edge');
  assert.ok(BUILDINGS['logic.latch'], '缺少 logic.latch');
  assert.equal(BUILDINGS['logic.edge'].ports!.in[0].carrier, 'level');
  assert.equal(BUILDINGS['logic.edge'].ports!.out[0].carrier, 'pulse');
  assert.equal(BUILDINGS['logic.latch'].ports!.in[0].carrier, 'pulse');
  assert.equal(BUILDINGS['logic.latch'].ports!.out[0].carrier, 'level');
});

test('全部建筑定义结构有效（装载期校验已跑，这里覆盖分类与端口坐标）', () => {
  assert.ok(BUILDING_IDS.length >= 26, `应 ≥26 型，实际 ${BUILDING_IDS.length}`);
  for (const typeId of BUILDING_IDS) {
    const def = BUILDINGS[typeId];
    assert.ok(CATEGORIES.some((c) => c.id === def.category), `${typeId} 分类无效`);
    assert.ok(def.label && def.desc && def.emoji, `${typeId} 文案不全`);
    (['in', 'out'] as const).forEach((side) => {
      for (const p of def.ports![side]) {
        assert.equal(typeof p.x, 'number', `${typeId}.${p.id} x 未归一化`);
        assert.equal(typeof p.y, 'number', `${typeId}.${p.id} y 未归一化`);
        assert.ok(p.y > 0 && p.y < 1, `${typeId}.${p.id} y 越界`);
        if (p.multiIn) assert.equal(side, 'in', `${typeId}.${p.id} 出口不可 multiIn`);
      }
    });
  }
});

test('会话建筑保留原有信号入出（V7.1 原行为零迁移）', () => {
  const def = BUILDINGS['session.building'];
  const trigger = def.ports!.in.find((p) => p.kind === 'signal')!;
  assert.equal(trigger.id, 'trigger');
  assert.equal(trigger.carrier, 'pulse');
  assert.deepEqual(trigger.configurable?.mode, { default: 'edge' });
  const outSignals = def.ports!.out.filter((p) => p.kind === 'signal');
  assert.equal(outSignals.length, 1, '会话建筑只有一个信号出口');
  assert.equal(outSignals[0].id, 'done');
  assert.equal(outSignals[0].carrier, 'pulse');
});

test('会话状态代理：四出口与承载类型', () => {
  const out = BUILDINGS['sensor.session'].ports!.out;
  assert.deepEqual(out.map((p) => p.id), ['runLevel', 'done', 'failed', 'pending']);
  assert.equal(out[0].carrier, 'level');
  assert.equal(out[0].configurable?.visible?.default, true);
  assert.equal(out[1].carrier, 'pulse');
  assert.equal(out[1].configurable?.visible?.default, true);
  assert.equal(out[2].carrier, 'pulse');
  assert.equal(out[2].configurable?.visible?.default, false);
  assert.equal(out[3].carrier, 'pulse');
  assert.equal(out[3].configurable?.visible?.default, false);
});

test('切换器：触发脉冲口 + 条件电平口，内容口为 any', () => {
  const ins = BUILDINGS['logic.switch2'].ports!.in;
  assert.equal(ins.find((p) => p.id === 'trigger')!.carrier, 'pulse');
  assert.equal(ins.find((p) => p.id === 'cond')!.carrier, 'level');
  assert.equal(ins.find((p) => p.id === 'content1')!.kind, 'any');
  assert.equal(ins.find((p) => p.id === 'content2')!.kind, 'any');
});

test('portsIn/portsOut 别名存在且与 ports 同一数组（切刻画布契约）', () => {
  for (const typeId of BUILDING_IDS) {
    const def = BUILDINGS[typeId];
    assert.ok(Array.isArray(def.portsIn), `${typeId} 缺 portsIn 别名`);
    assert.ok(Array.isArray(def.portsOut), `${typeId} 缺 portsOut 别名`);
    assert.equal(def.portsIn, def.ports.in, `${typeId} portsIn 应与 ports.in 同引用`);
    assert.equal(def.portsOut, def.ports.out, `${typeId} portsOut 应与 ports.out 同引用`);
  }
});

test('线材全集与展示参数', () => {
  assert.deepEqual(
    [...WIRE_KIND_IDS].sort(),
    ['model', 'preset', 'prompt', 'sessionRef', 'signal', 'skill', 'subagentSlot'].sort(),
  );
  for (const kind of WIRE_KIND_IDS) {
    const decl = WIRE_KINDS[kind];
    assert.ok(decl.label && decl.color.startsWith('#'), `${kind} 展示参数不全`);
  }
});

test('defOf / categoryOf 查询', () => {
  assert.equal(defOf(null), null);
  assert.equal(defOf('不存在的类型'), null);
  assert.equal(defOf('session.building')!.label, '会话建筑');
  assert.equal(categoryOf('logic.and')!.label, '逻辑');
  assert.equal(categoryOf('不存在'), null);
});
