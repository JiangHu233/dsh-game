import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS } from '../src/shared/definitions/buildings';
import { effectivePorts } from '../src/shared/definitions/ports';
import { canConnect, type ConnectRejection } from '../src/shared/definitions/connect';
import type { Wire } from '../src/shared/definitions/wires';

const LEGACY_LEVEL = '电平：高=运行 低=停止';

function ports(typeId: string, config?: Record<string, unknown>) {
  return effectivePorts(typeId, BUILDINGS[typeId]?.ports, config);
}

/** 校验一条候选连线：src typeId + dst typeId + 现有线 + 端口定位。 */
function check(
  srcType: string,
  dstType: string,
  kind: Parameters<typeof canConnect>[0]['attempt']['kind'],
  from: string,
  to: string,
  opts?: {
    wires?: Wire[];
    srcConfig?: Record<string, unknown>;
    dstConfig?: Record<string, unknown>;
    fromPort?: string;
    toPort?: string;
  },
): ConnectRejection {
  return canConnect({
    srcPorts: ports(srcType, opts?.srcConfig),
    dstPorts: ports(dstType, opts?.dstConfig),
    wires: opts?.wires || [],
    attempt: { kind, from, to, fromPort: opts?.fromPort, toPort: opts?.toPort },
  });
}

test('脉冲 → 边沿口 ✓', () => {
  assert.equal(check('sensor.file', 'session.building', 'signal', 's1', 'b1'), 'ok');
});

test('电平 → 边沿口 ✓（翻转产生上升沿）', () => {
  assert.equal(check('logic.switch', 'session.building', 'signal', 'sw1', 'b1'), 'ok');
});

test('电平 → 电平口 ✓（触发口切电平模式）', () => {
  const r = check('logic.switch', 'session.building', 'signal', 'sw1', 'b1', {
    dstConfig: { portMode: LEGACY_LEVEL },
  });
  assert.equal(r, 'ok');
});

test('脉冲 → 电平口 ✗（拦截并提示经锁存器）', () => {
  const r = check('sensor.file', 'session.building', 'signal', 's1', 'b1', {
    dstConfig: { portMode: LEGACY_LEVEL },
  });
  assert.equal(r, 'pulse-to-level');
});

test('锁存器全链：脉冲置位 → 输出电平 → 驱动电平口', () => {
  assert.equal(check('sensor.file', 'logic.latch', 'signal', 's1', 'l1', { toPort: 'set' }), 'ok');
  assert.equal(check('session.building', 'logic.latch', 'signal', 'b1', 'l1', { toPort: 'reset' }), 'ok');
  assert.equal(
    check('logic.latch', 'session.building', 'signal', 'l1', 'b1', {
      dstConfig: { portMode: LEGACY_LEVEL },
    }),
    'ok',
  );
});

test('代理出口：运行电平可入电平口，完成脉冲只能入边沿口', () => {
  assert.equal(
    check('sensor.session', 'session.building', 'signal', 'p1', 'b1', {
      srcConfig: {},
      dstConfig: { portMode: LEGACY_LEVEL },
      fromPort: 'runLevel',
    }),
    'ok',
  );
  assert.equal(
    check('sensor.session', 'session.building', 'signal', 'p1', 'b1', {
      dstConfig: { portMode: LEGACY_LEVEL },
      fromPort: 'done',
    }),
    'pulse-to-level',
  );
});

test('隐藏端口拒绝连线', () => {
  const r = check('sensor.session', 'session.building', 'signal', 'p1', 'b1', {
    srcConfig: { ports: { runLevel: { visible: false } } },
    fromPort: 'runLevel',
  });
  assert.equal(r, 'port-hidden');
});

test('旧 trigger 映射隐藏的出口也拒绝连线', () => {
  const r = check('sensor.session', 'session.building', 'signal', 'p1', 'b1', {
    srcConfig: { trigger: '待决策' },
    fromPort: 'done',
  });
  assert.equal(r, 'port-hidden');
});

test('重复连线拒绝（同端同口）', () => {
  const wires: Wire[] = [
    { id: 'w1', kind: 'signal', from: 's1', to: 'b1' },
  ];
  const r = canConnect({
    srcPorts: ports('sensor.file'),
    dstPorts: ports('session.building'),
    wires,
    attempt: { kind: 'signal', from: 's1', to: 'b1' },
  });
  assert.equal(r, 'duplicate');
});

test('不同出口定位的并行线允许（代理 done 与 failed 各接不同目标）', () => {
  const wires: Wire[] = [
    { id: 'w1', kind: 'signal', from: 'p1', to: 'b1', fromPort: 'done' },
  ];
  const r = canConnect({
    srcPorts: ports('sensor.session', { ports: { failed: { visible: true } } }),
    dstPorts: ports('session.building'),
    wires,
    attempt: { kind: 'signal', from: 'p1', to: 'b2', fromPort: 'failed' },
  });
  assert.equal(r, 'ok');
});

test('同一单入口的第二条线拒绝（不同出口也不行）', () => {
  const wires: Wire[] = [
    { id: 'w1', kind: 'signal', from: 'p1', to: 'b1', fromPort: 'done' },
  ];
  const r = canConnect({
    srcPorts: ports('sensor.session', { ports: { failed: { visible: true } } }),
    dstPorts: ports('session.building'),
    wires,
    attempt: { kind: 'signal', from: 'p1', to: 'b1', fromPort: 'failed' },
  });
  assert.equal(r, 'input-occupied');
});

test('单入口占用：第二条 model 线被拒', () => {
  const wires: Wire[] = [
    { id: 'w1', kind: 'model', from: 'm1', to: 'b1' },
  ];
  const r = canConnect({
    srcPorts: ports('resource.model'),
    dstPorts: ports('session.building'),
    wires,
    attempt: { kind: 'model', from: 'm2', to: 'b1' },
  });
  assert.equal(r, 'input-occupied');
});

test('multiIn 入口允许多线：提示词多路接入', () => {
  const wires: Wire[] = [
    { id: 'w1', kind: 'prompt', from: 'p1', to: 'b1' },
  ];
  const r = canConnect({
    srcPorts: ports('resource.prompt'),
    dstPorts: ports('session.building'),
    wires,
    attempt: { kind: 'prompt', from: 'p2', to: 'b1' },
  });
  assert.equal(r, 'ok');
});

test('any 口恒为多线：切换器两路内容', () => {
  const wires: Wire[] = [
    { id: 'w1', kind: 'prompt', from: 'p1', to: 'sw', toPort: 'content1' },
  ];
  const r = canConnect({
    srcPorts: ports('resource.prompt'),
    dstPorts: ports('logic.switch2'),
    wires,
    attempt: { kind: 'prompt', from: 'p2', to: 'sw', toPort: 'content1' },
  });
  assert.equal(r, 'ok');
});

test('自环拒绝', () => {
  assert.equal(
    check('resource.prompt', 'resource.prompt', 'prompt', 'p1', 'p1'),
    'self-loop',
  );
});

test('端口定位不存在', () => {
  assert.equal(
    check('sensor.file', 'session.building', 'signal', 's1', 'b1', { fromPort: 'nope' }),
    'no-source-port',
  );
  assert.equal(
    check('sensor.file', 'session.building', 'signal', 's1', 'b1', { toPort: 'nope' }),
    'no-target-port',
  );
});

test('类型不匹配：源头无该类出口报 no-source-port，目标无该类入口报 no-target-port', () => {
  // resource.skill 只有 skill 出口：按 model 连线时源头先不匹配
  assert.equal(
    check('resource.skill', 'session.building', 'model', 'sk1', 'b1'),
    'no-source-port',
  );
  // resource.skill 没有任何入口：model 线在目标侧找不到入口
  assert.equal(
    check('resource.model', 'resource.skill', 'model', 'm1', 'sk1'),
    'no-target-port',
  );
});

test('内容线不受信号承载规则约束', () => {
  assert.equal(
    check('resource.prompt', 'processor.promptList', 'prompt', 'p1', 'proc1'),
    'ok',
  );
});
