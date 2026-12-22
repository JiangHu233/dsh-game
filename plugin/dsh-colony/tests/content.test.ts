import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseModelSpec,
  computePreview,
  collectPromptTexts,
  placedPromptText,
  connectedModelSpec,
  wireContentOf,
} from '../src/shared/content';
import type { PlacedBuilding } from '../src/shared/bucket';
import type { Wire } from '../src/shared/definitions/wires';

function ctx(placed: PlacedBuilding[], wires: Wire[]) {
  const placedById: Record<string, PlacedBuilding> = {};
  placed.forEach((p) => (placedById[p.id] = p));
  return { wires, placedById };
}

function b(id: string, typeId: string, config?: Record<string, unknown>): PlacedBuilding {
  return { id, typeId, x: 0, y: 0, config };
}

test('parseModelSpec：provider/model 拆分', () => {
  assert.deepEqual(parseModelSpec('deepseek/deepseek-chat'), { provider: 'deepseek', model: 'deepseek-chat' });
  assert.deepEqual(parseModelSpec('a/b/c'), { provider: 'a', model: 'b/c' });
  assert.equal(parseModelSpec('noprovider'), null);
  assert.equal(parseModelSpec(undefined), null);
});

test('computePreview：四种处理器格式', () => {
  assert.equal(computePreview('processor.promptList', {}, ['a', 'b']), '1. a\n2. b');
  assert.equal(computePreview('processor.promptList', { format: '① ② ③' }, ['a', 'b']), '① a\n② b');
  assert.equal(computePreview('processor.promptList', { format: 'A. B. C.' }, ['a', 'b']), 'A. a\nB. b');
  assert.equal(computePreview('processor.direct', {}, ['a', 'b']), 'a\nb');
  assert.equal(computePreview('processor.direct', { sep: '-' }, ['a', 'b']), 'a-b');
  assert.equal(computePreview('processor.template', { template: '{2} 在 {1} 前' }, ['一', '二']), '二 在 一 前');
  assert.equal(computePreview('processor.section', { sections: '标题\n\n第二' }, ['a', 'b']), '【标题】a\n【第二】b');
  assert.equal(computePreview('other', {}, ['a']), 'a');
});

test('collectPromptTexts：线覆盖 > 资源配置 > 处理器链折叠', () => {
  const c = ctx(
    [
      b('sess', 'session.building'),
      b('p1', 'resource.prompt', { text: '第一段' }),
      b('p2', 'resource.prompt', { text: '第二段' }),
      b('proc', 'processor.promptList', { format: 'A. B. C.' }),
      b('p3', 'resource.prompt', { text: '第三段' }),
    ],
    [
      { id: 'w1', kind: 'prompt', from: 'p1', to: 'sess' },
      { id: 'w2', kind: 'prompt', from: 'p2', to: 'sess', text: '线上覆盖' },
      { id: 'w3', kind: 'prompt', from: 'p3', to: 'proc' },
      { id: 'w4', kind: 'prompt', from: 'proc', to: 'sess' },
    ],
  );
  const sess = c.placedById['sess'];
  // 顺序：w1（资源文本）→ w2（线覆盖）→ w4（处理器折叠出 A. 第三段）
  assert.deepEqual(collectPromptTexts(c, sess, 0), ['第一段', '线上覆盖', 'A. 第三段']);
  assert.equal(placedPromptText(c, sess), '第一段\n线上覆盖\nA. 第三段');
});

test('collectPromptTexts：处理器链深度上限 2（限制处理器再嵌套；叶子资源不受限）', () => {
  const c = ctx(
    [
      b('outer', 'processor.direct'),
      b('inner', 'processor.direct'),
      b('leaf', 'resource.prompt', { text: 'L' }),
      b('sess', 'session.building'),
    ],
    [
      { id: 'w1', kind: 'prompt', from: 'leaf', to: 'inner' },
      { id: 'w2', kind: 'prompt', from: 'inner', to: 'outer' },
      { id: 'w3', kind: 'prompt', from: 'outer', to: 'sess' },
      // 环：outer 自指
      { id: 'w4', kind: 'prompt', from: 'outer', to: 'inner' },
    ],
  );
  // sess(0) → outer(1) → inner(2)：inner 的处理器输入不再折叠（w2），但叶子资源 w1 仍直接产出
  const texts = collectPromptTexts(c, c.placedById['sess'], 0);
  assert.deepEqual(texts, ['L']);
});

test('placedPromptText：无连线时回退自身 config.prompt', () => {
  const c = ctx([b('sess', 'session.building', { prompt: '自带提示词' })], []);
  assert.equal(placedPromptText(c, c.placedById['sess']), '自带提示词');
});

test('connectedModelSpec：第一条可解析的模型线', () => {
  const c = ctx(
    [b('m1', 'resource.model', { model: 'bad' }), b('m2', 'resource.model', { model: 'p/q' })],
    [
      { id: 'w1', kind: 'model', from: 'm1', to: 'sess' },
      { id: 'w2', kind: 'model', from: 'm2', to: 'sess' },
    ],
  );
  assert.deepEqual(connectedModelSpec(c, 'sess'), { provider: 'p', model: 'q' });
  assert.equal(connectedModelSpec(ctx([], []), 'none'), null);
});

test('wireContentOf：各线材的内容预览', () => {
  const sess: PlacedBuilding = { id: 'sess', typeId: 'session.building', x: 0, y: 0, boundSessionId: 's1' };
  const c = ctx(
    [
      b('p1', 'resource.prompt', { text: '正文' }),
      b('m1', 'resource.model', { model: 'p/q' }),
      b('slot', 'container.subagentSlot', { model: 'p/q', prompt: '指令' }),
      sess,
    ],
    [
      { id: 'w1', kind: 'prompt', from: 'p1', to: 'sess', text: '' },
      { id: 'w2', kind: 'model', from: 'm1', to: 'sess' },
      { id: 'w3', kind: 'subagentSlot', from: 'slot', to: 'sess' },
      { id: 'w4', kind: 'sessionRef', from: 'sess', to: 'sess2' },
      { id: 'w5', kind: 'signal', from: 'sess', to: 'x' },
    ],
  );
  assert.equal(wireContentOf(c, c.wires[0]), '正文');
  assert.equal(wireContentOf(c, c.wires[1]), 'p/q');
  assert.equal(wireContentOf(c, c.wires[2]), '模型=p/q · 附加指令=指令');
  assert.equal(wireContentOf(c, c.wires[3]), '存在一个并行会话:{sessionId}({status}),意图:{intent},最近改动:{files}');
  assert.equal(wireContentOf(c, c.wires[4], (id) => ({ running: id === 's1' })), '高电平（源运行中）');
  assert.equal(wireContentOf(c, null), '');
});

test('wireContentOf：线覆盖文本优先于源配置', () => {
  const c = ctx(
    [b('p1', 'resource.prompt', { text: '旧' })],
    [{ id: 'w1', kind: 'prompt', from: 'p1', to: 'sess', text: '新' }],
  );
  assert.equal(wireContentOf(c, c.wires[0]), '新');
});
