import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS } from '../src/shared/definitions/buildings';
import { effectivePorts, resolvePortsConfig } from '../src/shared/definitions/ports';

const LEGACY_LEVEL = '电平：高=运行 低=停止';

function portsOf(typeId: string, config?: Record<string, unknown>) {
  return effectivePorts(typeId, BUILDINGS[typeId]?.ports, config);
}

function findPort(ports: ReturnType<typeof portsOf>, side: 'in' | 'out', id: string) {
  const p = ports[side].find((x) => x.id === id);
  assert.ok(p, `端口 ${side}.${id} 不存在`);
  return p;
}

test('会话建筑触发口默认边沿模式', () => {
  const t = findPort(portsOf('session.building'), 'in', 'trigger');
  assert.equal(t.visible, true);
  assert.equal(t.mode, 'edge');
  assert.equal(t.carrier, 'pulse');
});

test('旧 portMode 电平模式映射：触发口解析为电平', () => {
  const t = findPort(portsOf('session.building', { portMode: LEGACY_LEVEL }), 'in', 'trigger');
  assert.equal(t.mode, 'level');
  assert.equal(t.carrier, 'level');
});

test('新 config.ports 优先于旧字段映射', () => {
  const t = findPort(
    portsOf('session.building', {
      portMode: LEGACY_LEVEL,
      ports: { trigger: { mode: 'edge' } },
    }),
    'in',
    'trigger',
  );
  assert.equal(t.mode, 'edge');
  assert.equal(t.carrier, 'pulse');
});

test('config.ports 可隐藏端口', () => {
  const t = findPort(
    portsOf('sensor.session', { ports: { done: { visible: false } } }),
    'out',
    'done',
  );
  assert.equal(t.visible, false);
});

test('不可配置端口的 visible 覆盖无效（恒可见）', () => {
  const t = findPort(
    portsOf('session.building', { ports: { trigger: { visible: false } } }),
    'in',
    'trigger',
  );
  // trigger 只声明了 mode 可配置，没有声明 visible 可配置
  assert.equal(t.visible, true);
});

test('代理默认出口：运行电平 + 完成可见，失败/待决策隐藏', () => {
  const p = portsOf('sensor.session');
  assert.equal(findPort(p, 'out', 'runLevel').visible, true);
  assert.equal(findPort(p, 'out', 'done').visible, true);
  assert.equal(findPort(p, 'out', 'failed').visible, false);
  assert.equal(findPort(p, 'out', 'pending').visible, false);
});

test('代理旧 trigger 映射：待决策 → 只保留待决策出口', () => {
  const p = portsOf('sensor.session', { trigger: '待决策' });
  assert.equal(findPort(p, 'out', 'runLevel').visible, false);
  assert.equal(findPort(p, 'out', 'done').visible, false);
  assert.equal(findPort(p, 'out', 'failed').visible, false);
  assert.equal(findPort(p, 'out', 'pending').visible, true);
});

test('代理旧 trigger 映射：失败 → 只保留失败出口', () => {
  const p = portsOf('sensor.session', { trigger: '失败' });
  assert.equal(findPort(p, 'out', 'failed').visible, true);
  assert.equal(findPort(p, 'out', 'done').visible, false);
});

test('代理无旧 trigger 字段：走新默认（不误伤新建代理）', () => {
  const cfg = resolvePortsConfig('sensor.session', {});
  assert.equal(cfg, undefined);
  const p = portsOf('sensor.session', {});
  assert.equal(findPort(p, 'out', 'runLevel').visible, true);
});

test('config.ports 非法值被忽略', () => {
  const cfg = resolvePortsConfig('any', {
    ports: { a: { visible: 'yes', mode: 'diagonal' }, b: 'junk', c: null },
  });
  assert.deepEqual(cfg, { a: {} });
});

test('解析后的端口带 side 与坐标（切换器：内容口上下两端、中间条件/触发）', () => {
  const p = portsOf('logic.switch2');
  const cond = findPort(p, 'in', 'cond');
  assert.equal(cond.side, 'in');
  assert.equal(cond.x, 0);
  assert.equal(cond.y, 0.4);
  assert.equal(cond.multiIn, false);
  const content1 = findPort(p, 'in', 'content1');
  assert.equal(content1.y, 0.2, '上口');
  assert.equal(content1.multiIn, true, "any 口恒为多线");
  assert.equal(findPort(p, 'in', 'content2').y, 0.8, '下口');
  assert.equal(findPort(p, 'in', 'trigger').y, 0.6);
});

test('互斥组（探测器输出模式）：默认电平可见；显式选脉冲后恰一个可见', () => {
  const dft = portsOf('probe.model');
  assert.equal(findPort(dft, 'out', 'level').visible, true, '默认电平');
  assert.equal(findPort(dft, 'out', 'pulse').visible, false, '默认脉冲隐藏');
  const pulse = portsOf('probe.model', { ports: { pulse: { visible: true } } });
  assert.equal(findPort(pulse, 'out', 'pulse').visible, true, '显式选脉冲');
  assert.equal(findPort(pulse, 'out', 'level').visible, false, '组内电平自动隐藏');
});

test('互斥组（切换器模式口）：默认条件电平；显式选触发脉冲后互斥', () => {
  const dft = portsOf('logic.switch2');
  assert.equal(findPort(dft, 'in', 'cond').visible, true);
  assert.equal(findPort(dft, 'in', 'trigger').visible, false);
  const trig = portsOf('logic.switch2', { ports: { trigger: { visible: true } } });
  assert.equal(findPort(trig, 'in', 'trigger').visible, true);
  assert.equal(findPort(trig, 'in', 'cond').visible, false);
  // 内容口不受组影响
  assert.equal(findPort(trig, 'in', 'content1').visible, true);
});
