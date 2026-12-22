import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSaves } from '../src/shared/bucket';
import {
  collectBuildingOwner,
  derivePeers,
  deriveSlots,
  dedupePeerLines,
  awarenessSessionIds,
  AWARENESS_MAX_SESSIONS,
} from '../src/shared/wiring';
import { renderTemplate, DEFAULT_PEER_TEMPLATE } from '../src/shared/template';
import { extractMessageText } from '../src/shared/messages';

function placed(id: string, typeId: string, extra?: Record<string, unknown>) {
  return { id, typeId, x: 0, y: 0, ...extra };
}

test('collectBuildingOwner：只认会话建筑的绑定', () => {
  const saves = normalizeSaves({
    ws1: {
      placed: [
        placed('b1', 'session.building', { boundSessionId: 's1' }),
        placed('p1', 'probe.model', { boundSessionId: 'sX' }), // 非会话建筑不认
        placed('b2', 'session.building'), // 未绑定
      ],
    },
  });
  assert.deepEqual(collectBuildingOwner(saves), { b1: 's1' });
});

test('derivePeers：单向——箭头指向方感知来源', () => {
  const saves = normalizeSaves({
    ws1: {
      placed: [
        placed('a', 'session.building', { boundSessionId: 'sA' }),
        placed('b', 'session.building', { boundSessionId: 'sB' }),
      ],
      wires: [{ id: 'w1', kind: 'sessionRef', from: 'a', to: 'b', template: '自定义:{sessionId}' }],
    },
  });
  const owner = collectBuildingOwner(saves);
  const wiring = derivePeers(saves, owner);
  // 目标是 b（sB 收到），来源是 a
  assert.deepEqual(wiring.map, { sB: [{ peer: 'sA', template: '自定义:{sessionId}' }] });
  assert.deepEqual(wiring.off, {});
});

test('derivePeers：自环与未绑定被忽略；awareness=false 进 off', () => {
  const saves = normalizeSaves({
    ws1: {
      placed: [
        placed('a', 'session.building', { boundSessionId: 'sA' }),
        placed('b', 'session.building', { boundSessionId: 'sB', config: { awareness: false } }),
        placed('c', 'session.building', { boundSessionId: 'sC' }),
      ],
      wires: [
        { id: 'w1', kind: 'sessionRef', from: 'a', to: 'a' }, // 自环
        { id: 'w2', kind: 'sessionRef', from: 'ghost', to: 'c' }, // 来源未绑定
        { id: 'w3', kind: 'sessionRef', from: 'c', to: 'a' },
      ],
    },
  });
  const wiring = derivePeers(saves, collectBuildingOwner(saves));
  assert.deepEqual(wiring.map, { sA: [{ peer: 'sC', template: null }] });
  assert.deepEqual(wiring.off, { sB: true });
});

test('dedupePeerLines：按 (peer, template) 组合键去重（修复双数组漏判）', () => {
  const lines = [
    { peer: 'sA', template: null },
    { peer: 'sA', template: null }, // 完全重复 → 去掉
    { peer: 'sA', template: 'T1' }, // 同 peer 不同模板 → 保留
    { peer: 'sB', template: 'T1' }, // 同模板不同 peer → 保留
    { peer: 'sA', template: 'T1' }, // 重复 → 去掉
  ];
  assert.deepEqual(dedupePeerLines(lines), [
    { peer: 'sA', template: null },
    { peer: 'sA', template: 'T1' },
    { peer: 'sB', template: 'T1' },
  ]);
});

test('deriveSlots：线覆盖优先于槽位配置；文案格式保持', () => {
  const saves = normalizeSaves({
    ws1: {
      placed: [
        placed('b1', 'session.building', { boundSessionId: 's1' }),
        placed('slot1', 'container.subagentSlot', { config: { model: 'own/model', prompt: '槽配置指令' } }),
        placed('pm', 'resource.prompt', { config: { text: '线上的指令' } }),
        placed('mo', 'resource.model', { config: { model: 'line/model' } }),
      ],
      wires: [
        { id: 'w1', kind: 'prompt', from: 'pm', to: 'slot1' },
        { id: 'w2', kind: 'subagentSlot', from: 'slot1', to: 'b1' },
      ],
    },
  });
  const slots = deriveSlots(saves, collectBuildingOwner(saves));
  assert.deepEqual(slots, { s1: ['槽 1: 模型=own/model · 附加指令: 线上的指令'] });
  // prompt 线未接时槽配置生效；model 线接入时覆盖槽配置
  const saves2 = normalizeSaves({
    ws1: {
      placed: [
        placed('b1', 'session.building', { boundSessionId: 's1' }),
        placed('slot1', 'container.subagentSlot', { config: { model: 'own/model' } }),
        placed('mo', 'resource.model', { config: { model: 'line/model' } }),
      ],
      wires: [
        { id: 'w2', kind: 'model', from: 'mo', to: 'slot1' },
        { id: 'w3', kind: 'subagentSlot', from: 'slot1', to: 'b1' },
      ],
    },
  });
  const slots2 = deriveSlots(saves2, collectBuildingOwner(saves2));
  assert.deepEqual(slots2, { s1: ['槽 1: 模型=line/model'] });
});

test('awarenessSessionIds：有线或有槽且未关闭', () => {
  const wiring = {
    map: { s1: [{ peer: 's0', template: null }], s2: [], s3: [{ peer: 's0', template: null }] },
    off: { s3: true as const },
  };
  assert.deepEqual(awarenessSessionIds(wiring, { s2: ['槽 1: x'] }), ['s1', 's2']);
  assert.equal(AWARENESS_MAX_SESSIONS, 12);
});

test('renderTemplate：占位替换与缺省模板', () => {
  assert.equal(
    renderTemplate(null, { sessionId: 's9', status: '运行中', intent: '修复', files: 'a.ts' }),
    '存在一个并行会话:s9(运行中),意图:修复,最近改动:a.ts',
  );
  assert.equal(DEFAULT_PEER_TEMPLATE.indexOf('{sessionId}') > 0, true);
  assert.equal(renderTemplate('hi {name}', { name: 'X' }), 'hi X');
  assert.equal(renderTemplate('hi {missing}', {}), 'hi {missing}');
});

test('extractMessageText：text 直出与 blocks 折叠', () => {
  assert.equal(extractMessageText({ text: 'abc' }), 'abc');
  assert.equal(
    extractMessageText({ content: [{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }] }),
    'ab',
  );
  assert.equal(extractMessageText({ blocks: [{ type: 'text', text: 'x' }] }), 'x');
  assert.equal(extractMessageText(null), '');
  assert.equal(extractMessageText({ content: 'not-array' }), '');
});
