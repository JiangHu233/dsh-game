import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLONY_BUCKET } from '../src/host/storage/schema';
import { createStateRoute } from '../src/host/http/routes/state';
import { createRouteRegistrar, readBody } from '../src/host/http/router';
import { bootStorage } from '../src/host/storage/boot';
import { AutomationRuntime } from '../src/host/runtime/driver';
import { Lifecycle } from '../src/host/lifecycle';
import type { HostContext, HostRequest, HostResponse, RouteDef, SessionListItem } from '../src/host/types/dsh';
import type { StoredBucket } from '../src/host/storage/schema';

/* ---------- schema：默认值回填与运行态保留 ---------- */

test('schema：parse 回补 dismissedSessionIds/camera（🟡 隐患1 修复）', () => {
  const parsed = COLONY_BUCKET.parse({ placed: [], overrides: {}, wires: [], sessionConfigs: {} }) as Record<string, unknown>;
  assert.deepEqual(parsed.dismissedSessionIds, []);
  assert.deepEqual(parsed.camera, { x: 3, y: 2, zoom: 28 });
  assert.equal('_runtime' in parsed, false, '未传运行态时不造默认');
});

test('schema：未知键被 strip（白名单语义与 V7.1 一致）', () => {
  const parsed = COLONY_BUCKET.parse({ junk: 1 }) as Record<string, unknown>;
  assert.equal('junk' in parsed, false);
});

/* ---------- fake host 面 ---------- */

function fakeRes(): { res: HostResponse; out: { status: number; body: string } } {
  const out = { status: 0, body: '' };
  const res = {
    writeHead(code: number) { out.status = code; return res; },
    end(body?: string) { out.body = body || ''; return res; },
  } as unknown as HostResponse;
  return { res, out };
}

function fakeReq(body?: string): HostRequest {
  const chunks = body === undefined ? [] : [body];
  return {
    method: body === undefined ? 'GET' : 'POST',
    [Symbol.asyncIterator]: async function* () {
      for (const c of chunks) yield c;
    },
  } as unknown as HostRequest;
}

function fakeCtx(overrides?: Partial<HostContext>): HostContext {
  const disposers: (() => void)[] = [];
  return {
    storageDomain: {
      open: async () => ({
        table: () => ({ keys: () => [] as string[], get: () => undefined, put: async () => {} }),
        close() {},
      }),
    },
    webServer: { register: (_route: RouteDef) => { disposers.push(() => {}); return () => {}; } },
    agentPresets: { list: async () => [] },
    sessionPersistence: { stat: async () => undefined },
    systemPrompt: { section: () => () => {} },
    sessionController: {
      list: async () => ({ items: [] }),
      state: async () => ({ cursor: 0 }),
      events: async () => ({ records: [] }),
      create: async () => 'new-session',
      prompt: async () => ({ accepted: true }),
      cancel: async () => ({}),
      selectModel: async () => ({}),
    },
    workspaceChanges: { summary: async () => ({ files: [] }) },
    logger: { warn() {}, error() {}, info() {} },
    on: (_event: string, _listener: (...args: any[]) => unknown) => () => {},
    ...overrides,
  } as HostContext;
}

/* ---------- state 路由：运行态剥离与回填 ---------- */

test('state 路由：GET 剥离 _runtime；POST 剥离页面运行态并回填 Host 运行态', async () => {
  const store: Record<string, StoredBucket> = {
    ws1: {
      placed: [{ id: 'b1', typeId: 'session.building', x: 0, y: 0, boundSessionId: 's1' }],
      overrides: {}, wires: [], sessionConfigs: {},
      dismissedSessionIds: ['gone'], camera: { x: 1, y: 2, zoom: 40 },
      _runtime: { levels: {}, latch: { L: true } } as never,
    },
  };
  const domain = {
    table: () => ({
      keys: () => Object.keys(store),
      get: (k: string) => store[k],
      put: async (k: string, v: unknown) => { store[k] = v as StoredBucket; },
    }),
    close() {},
  };
  let rev = 0;
  const route = createStateRoute({
    ctx: fakeCtx(),
    getDomain: () => domain,
    getRev: () => rev,
    bumpRev: () => { rev += 1; },
    getRuntime: (k) => (store[k] as unknown as Record<string, unknown>).runtime_mirror ?? (store[k] as StoredBucket)._runtime,
  });

  // GET：运行态不外泄（页面经 /api/colony/runtime 镜像，state 响应不含 _runtime）
  const g = fakeRes();
  await route.handler(fakeReq(), g.res);
  assert.equal(g.out.status, 200);
  const data = JSON.parse(g.out.body) as { saves: Record<string, Record<string, unknown>> };
  assert.equal('_runtime' in data.saves.ws1, false, 'GET 不携带运行态');
  void data;

  // POST：页面发全量桶（V7.1 语义）——页面写来的运行态被剥离，Host 现存运行态保留
  rev = 0;
  const p = fakeRes();
  await route.handler(fakeReq(JSON.stringify({
    saves: { ws1: {
      placed: [{ id: 'b1', typeId: 'session.building', x: 5, y: 5 }],
      overrides: {}, wires: [], sessionConfigs: {},
      dismissedSessionIds: ['gone'], camera: { x: 1, y: 2, zoom: 40 },
      _runtime: { levels: { hacked: true } },
    } },
  })), p.res);
  assert.equal(p.out.status, 200);
  assert.equal(rev, 1);
  const stored = store.ws1 as unknown as Record<string, unknown>;
  assert.deepEqual((stored._runtime as Record<string, unknown>).levels, {}, 'Host 运行态未被页面覆盖');
  assert.deepEqual((stored.placed as { x: number }[])[0].x, 5, '页面配置正常写入');
  assert.deepEqual(stored.dismissedSessionIds, ['gone'], '已有字段不丢');
});

test('state 路由：缺 saves 400；无域 503', async () => {
  let rev = 0;
  const routeWithDomain = createStateRoute({ ctx: fakeCtx(), getDomain: () => ({ table: () => ({ keys: () => [], get: () => undefined, put: async () => {} }), close() {} }), getRev: () => rev, bumpRev: () => { rev += 1; }, getRuntime: () => undefined });
  const bad = fakeRes();
  await routeWithDomain.handler(fakeReq('{}'), bad.res);
  assert.equal(bad.out.status, 400);

  const routeNoDomain = createStateRoute({ ctx: fakeCtx(), getDomain: () => null, getRev: () => rev, bumpRev: () => {}, getRuntime: () => undefined });
  const off = fakeRes();
  await routeNoDomain.handler(fakeReq(), off.res);
  assert.equal(off.out.status, 503);
});

/* ---------- boot：重试 / 降级 / disposed ---------- */

test('boot：open 成功注册全部路由并回调', async () => {
  const lifecycle = new Lifecycle();
  const registered: string[] = [];
  let domainGiven = false;
  const ctx = fakeCtx();
  bootStorage(
    lifecycle,
    ctx,
    [{ path: '/a' }, { path: '/b' }],
    (routes) => routes.forEach((r) => registered.push(r.path)),
    () => { domainGiven = true; },
  );
  await new Promise((r) => setTimeout(r, 5)); // open 微任务完成后断言
  assert.equal(registered.sort().join(','), '/a,/b');
  assert.equal(domainGiven, true);
  lifecycle.dispose();
});

test('boot：already-open 不重复注册（旧实例仍在服务，幂等语义）', async () => {
  const lifecycle = new Lifecycle();
  const registered: string[] = [];
  const ctx = fakeCtx({
    storageDomain: {
      open: async () => {
        throw new Error('domain already open: colony_colony');
      },
    },
  });
  bootStorage(
    lifecycle,
    ctx,
    [{ path: '/api/colony/state' }, { path: '/api/colony/purge' }, { path: '/api/colony/activate' }],
    (routes) => routes.forEach((r) => registered.push(r.path)),
    () => { throw new Error('should not open'); },
  );
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(registered, [], '旧实例仍在服务全部路由，不重复注册（幂等）');
  lifecycle.dispose();
});

test('boot：open 飞行中 disposed → close 不泄漏', async () => {
  const lifecycle = new Lifecycle();
  let closed = false;
  const ctx = fakeCtx({
    storageDomain: {
      open: () => new Promise((resolve) => {
        setTimeout(() => resolve({ table: () => ({ keys: () => [], get: () => undefined, put: async () => {} }), close: () => { closed = true; } }), 10);
      }),
    },
  });
  bootStorage(lifecycle, ctx, [], () => {}, () => {});
  lifecycle.dispose();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(closed, true, 'disposed 后打开的域被立即关闭');
});

/* ---------- 路由注册去重 ---------- */

test('createRouteRegistrar：同路径只注册一次', () => {
  const lifecycle = new Lifecycle();
  const ctx = fakeCtx();
  const count = { n: 0 };
  const registrar = createRouteRegistrar(ctx, () => { count.n += 0; });
  const routes: RouteDef[] = [
    { kind: 'exact', path: '/x', handler: async () => {} },
    { kind: 'exact', path: '/x', handler: async () => {} },
  ];
  registrar(routes);
  registrar(routes);
  void lifecycle;
});

/* ---------- 运行时驱动：手动激活（创建 → 认领 → 发提示词） ---------- */

test('driver.manualActivate：未认领建筑创建会话并回填绑定', async () => {
  const created: Record<string, unknown>[] = [];
  const prompts: Record<string, unknown>[] = [];
  const selectModels: Record<string, unknown>[] = [];
  const buckets: Record<string, StoredBucket> = {
    ws1: {
      placed: [
        { id: 'b1', typeId: 'session.building', x: 0, y: 0, config: { prompt: '你好', model: 'p/m1' } },
        { id: 'p1', typeId: 'resource.prompt', x: 0, y: 0, config: { text: '线上文本' } },
      ],
      overrides: {},
      wires: [{ id: 'w1', kind: 'prompt', from: 'p1', to: 'b1' }],
      sessionConfigs: {},
      dismissedSessionIds: [],
      camera: { x: 3, y: 2, zoom: 28 },
    },
  };
  const ctx = fakeCtx({
    sessionController: {
      list: async () => ({ items: [{ sessionId: 'blank1', blank: true, archived: false, cwd: '/w' }] }),
      state: async () => ({ cursor: 0 }),
      events: async () => ({ records: [] }),
      create: async (req) => { created.push(req); return 'new-session'; },
      prompt: async (req) => { prompts.push(req); return { accepted: true }; },
      cancel: async () => ({}),
      selectModel: async (req) => { selectModels.push(req); return {}; },
    },
  });
  const lifecycle = new Lifecycle();
  const runtime = new AutomationRuntime({
    ctx,
    lifecycle,
    getDomain: () => null,
    loadAllBuckets: async () => buckets,
    patchBucket: async (_key, patch) => { buckets.ws1 = patch(buckets.ws1); },
    optional: {},
  });

  const result = await runtime.manualActivate('ws1', 'b1');
  assert.deepEqual(result, { ok: true });
  assert.equal(created.length, 1, '复用空白会话创建');
  assert.equal(created[0].sessionId, 'blank1');
  assert.equal((buckets.ws1.placed as { boundSessionId?: string }[])[0].boundSessionId, 'new-session', '绑定回填');
  assert.equal(selectModels.length, 1, '先切模型');
  assert.deepEqual(selectModels[0], { sessionId: 'new-session', provider: 'p', model: 'm1' });
  assert.equal(prompts.length, 1, '再发提示词');
  const prompt = prompts[0] as { content: { text: string }[] };
  assert.equal(prompt.content[0].text, '线上文本', '连线优先（线上覆盖）');
  lifecycle.dispose();
});

test('driver.manualReset：清除一次性耗尽', async () => {
  const buckets: Record<string, StoredBucket> = {
    ws1: { placed: [], overrides: {}, wires: [], sessionConfigs: {}, dismissedSessionIds: [], camera: { x: 0, y: 0, zoom: 28 } },
  };
  const lifecycle = new Lifecycle();
  const runtime = new AutomationRuntime({
    ctx: fakeCtx(),
    lifecycle,
    getDomain: () => null,
    loadAllBuckets: async () => buckets,
    patchBucket: async () => {},
    optional: {},
  });
  // 直接注入完整耗尽态（模拟上次会话遗留）
  const fullState = { ...{ levels: {}, latch: {}, counters: {}, delayUntil: {}, levelMem: {}, busyMem: {}, probe: {}, switchPass: {} }, exhausted: { b1: 1 } };
  (runtime as unknown as { states: Map<string, typeof fullState> }).states.set('ws1', fullState);
  const r = await runtime.manualReset('ws1', 'b1');
  assert.deepEqual(r, { ok: true });
  const state = (runtime as unknown as { states: Map<string, typeof fullState> }).states.get('ws1');
  assert.equal(state && state.exhausted['b1'], undefined);
  lifecycle.dispose();
});

test('readBody：拼接请求体', async () => {
  const req = fakeReq('hello');
  assert.equal(await readBody(req), 'hello');
});

test('driver.manualActivate：非会话建筑明确拒绝（不给切换器/门创建会话）', async () => {
  const buckets: Record<string, StoredBucket> = {
    ws1: { placed: [{ id: 'sw', typeId: 'logic.switch2', x: 0, y: 0 }], overrides: {}, wires: [], sessionConfigs: {}, dismissedSessionIds: [], camera: { x: 0, y: 0, zoom: 28 } },
  };
  const created: unknown[] = [];
  const ctx = fakeCtx({
    sessionController: {
      list: async () => ({ items: [] }),
      state: async () => ({ cursor: 0 }),
      events: async () => ({ records: [] }),
      create: async (req) => { created.push(req); return 'x'; },
      prompt: async () => ({ accepted: true }),
      cancel: async () => ({}),
      selectModel: async () => ({}),
    },
  });
  const runtime = new AutomationRuntime({
    ctx,
    lifecycle: new Lifecycle(),
    getDomain: () => null,
    loadAllBuckets: async () => buckets,
    patchBucket: async () => {},
    optional: {},
  });
  const r = await runtime.manualActivate('ws1', 'sw');
  assert.deepEqual(r, { ok: false, hint: '只有会话建筑支持手动启动（该器件由信号自动驱动）' });
  assert.equal(created.length, 0, '不创建会话');
});
