# 数据桥专项调研 · dsh-colony（2026-12-21）

> 勘察人：bridge-research（lead 委托）。环境：DSH NEXT Desktop **0.3.0-rc.3**（app.asar）。
> 方法：100% 只读实勘——asar 内包 README/源码直读 + `cordis_inspect` 实勘 + profile 目录清单 + **dsh-community-market（随发行的同形态第三方插件）源码级解剖**。
> 除本文件外未写任何文件。所有行号均指 asar 内实际文件。

---

## 0. 一句话结论

**清单式 UI 插件天生双半**（`index.js`=Host 半、`client.js`=浏览器半）；Host 半用 `storageDomain` 存档 + `ctx.webServer.register({kind:'exact'})` 开 HTTP 路由，client 半直接 `fetch('/api/colony/...')` 轮询——这就是 dsh-community-market 在跑的、唯一有完整先例的桥【已验证】。`domain/changed` **没有**浏览器推送通道（事件白名单编译期定死）→ 推送用轮询或自建 SSE 路由。

---

## 1. 动态 Cordis 插件：声明、接线、静态/动态边界【已验证】

### 1.1 bundle patch 方言里没有 dynamic【已验证】

patch 行字段全集：`id` / `name` / `config` / `disabled` / `inject` / `intercept` / `isolate` / `group`——**无任何 dynamic 相关字段**。`name` 永远指向**插件包说明符**（插入行用相对路径时锚定在 patch 文件旁）。
出处：dsh-doc `references/composition-reference.md:13`（"A row has `id`, `name` (the plugin package specifier; inserted relative paths are anchored beside their patch file), optional `config`, and optional `disabled`, `inject`, `intercept`, and `isolate`."）。
实证：`dsh-community-market/cordis.patch.yml:1-3` 仅 `- insert: - id: community-market / name: dsh-community-market`；colony 同款。

### 1.2 静态/动态的真实边界【已验证】

| | 静态插件（bundle 行） | 动态 Cordis 包 |
|---|---|---|
| 定义来源 | patch 行 → install_bundle 安装 | 运行期 `ctx.dynamicCordisRunner.define()`（编程调用或面板），**"no model tool creates dynamic definitions"** |
| 生命周期 | 持久，重启存活 | **session 级 + 进程内**："Definitions are session-scoped and process-local … restart clears them" |
| 宿主面执行 | Node ESM 直接装载（真实 ctx） | `node:vm` 沙箱（`vmTimeoutMs` 只约束同步段） |
| 浏览器半格式 | `__ModuleLoader__.load({id, factory(require)})` | **纯 JS async 函数体**，固定符号 `React, console, styles, host, harness`（+setTimeout/fetch/require 等 teaching 陷阱） |
| 浏览器半加载 | boot graph 随页启动 | 需页面应答 `cordis/request-run`（host-only 包免页面） |

出处：`dsh-cordis-host-runner/README.md:12,73,77`（trust stance / what a run does / what happens to definitions）；`dsh-cordis-client-runner/README.md:32`（浏览器半符号面）；`dsh-cordis-client-runner/src/client/evaluator.ts:173`（`parameters = ['React','console','styles','host','harness', …traps, 'process','Buffer']`）；`runtime.ts:361-376`（动态半最终也走 `__ModuleLoader__.load` + `loader.create`——**装载机器完全同一套**）。

### 1.3 动态包双半怎么写（definition 从哪来、host 半 API）【已验证】

- **definition**：host 服务 `ctx.dynamicCordisRunner` 的编程动词 `define / run / stop / undefine`（`dsh-cordis-host-runner/README.md:73`）。define 即录入 `{name, purpose, host 半源码, client 半源码}`，语法预检后铸造 pluginId/packageId；`mode:'run'` 起当前版，`mode:'update'` 换版；浏览器半包挂起等页面应答，**host-only 包"the host runs them itself"免页面**（`dsh-cordis-client-runner/README.md:28`）。
- **host 半**：在 vm 沙箱里收到门面 ctx（白名单：`ctx.tools.register / ctx.on / ctx.provide / 已声明服务`）+ `harness` 对象：`harness.handle(method, fn)` 注册 RPC 处理器、`harness.defineTool/registerTool` 注册工具。出处：`src/guard.ts:1-14`（文件头）、`src/guard.ts:596,670,679,701,796,809`（sandboxDefineTool / normalizeHandler / sandboxContext 与拒绝名单）、`README.md:83`（façade 描述）。handler 返回值必须**无损 JSON**（`guard.ts:123-126`）。
- **browser 半触发加载**：页面侧 `dsh-cordis-client-runner` 编排——host 半先起 → 取源码 → 闭包求值 → guard 包装 → 模块表入座（`src/client/orchestrator.ts`、`runtime.ts:343-400`）；用户手势（ui-cordis 面板卡）或审批均可授权。
- **host.call ↔ harness.handle**：`host.call(method, args)` 走 `env.invoke` → **`ctx.remote.dynamicCordisRunner.invoke(pluginId, pluginRunId, method, args)`**（client 实现于 `dsh-cordis-client-runner/src/client/index.ts:210-224`；路由注释 `runtime.ts:125`）。四类失败码：`plugin-not-running / stale-run / method-not-found / handler-error`（`dsh-cordis-host-runner/src/types.ts:360-362`）。
- **四个转发事件**：`cordis/request-run`、`cordis/request-run-resolved`、`cordis/dynamic-package`、`cordis/dynamic-retract`（+inspect 两个）——在白名单里允许送达浏览器 `ctx.remote.$on`（`dsh-cordis-host-runner/README.md:116`；白名单实体 `dsh-api-remotes/src/remote-events.ts:41-46`）。

**对殖民地的裁决**：动态形态**不采用**——定义重启蒸发、runId 需经 inventory 查询、信任模型是"模型临时代码"，与常驻游戏插件语义错位。它只是 host.call 这个概念的原型出处。

---

## 2. 清单式 UI 插件的 Host 半与 client→Host 通道【已验证】

### 2.1 @local/dsh-colony 的 index.js 就是 Host 半【已验证】

patch 行 `name: '@local/dsh-colony'` 把整包作为 **Cordis Host 插件**装载：`index.js` 的 `apply(ctx, config)` 在宿主进程跑，`inject`/`Config` 均可用（dsh-doc `references/host-plugin.md:60-67`：两种导出形态 + "`export function apply(ctx, config)` with optional `export const inject`"）。所以"插件能否同时拥有 Host 半"答案是**已经拥有**，无需新格式。

### 2.2 client 半的 ctx 服务面【已验证（机制）/ 待原型（插件行实测）】

- client 半拿的是 web 组合的 Cordis 客户端树 ctx；所需服务用 `inject` 声明（不满足则 park）。DSH 自己的 client 插件同构：`dsh-cordis-client-runner/src/client/index.ts:181` **`export const inject = ['loader', 'modules', 'slots', 'remote', 'remote.dynamicCordisRunner']`** ——证明 **`remote` 是可被插件 inject 的客户端服务**，其上 `$mount/$on/$stream` 可用（`dsh-api-gateway/README.md:54-74`）。colony client.js 若要直用 `ctx.remote.*`（现有命名空间：workspaces/skills/sessionStatus…），声明 `inject:['slots','remote']` 即可【机制已验证；第三方插件行实测留原型】。
- **禁止 require 宿主 client 包**的规矩不变（practices.md:36）；`dsh.client.inject` 只是激活排序（m1-verification §5 已勘）。

### 2.3 插件贡献自己的 remote namespace？【部分验证】

- **官方管道**：dsh-api-remotes 客户端条目 import **生成的 `/remote` 工件**再 `ctx.remote.$mount()`（`dsh-api-remotes/README.md:14,32`）；宿主侧生成工件由 **typert-loader 自动注册**（扫描每个 Loader 条目的 `./typert` 导出，`dsh-typert-loader/README.md:12,45-49`）。**没有面向插件的生成管道**（构建期 BFF 选择固定：README:77 "The capability set is fixed by explicit build-time value imports"）。
- **手工通道存在**：`ctx.typert.register(contribution)` 开放给"any other owner"（`dsh-typert-registry/README.md:46-48`），完整 shape 已实勘（`cordis_inspect` Service `typert`）：`TypertContribution{package, face, schemas:[{name,create:()=>z.ZodType}], model:{services,events,objects}, invocations:[InvocationDescriptor]}`；descriptor 需 strict codec（`TypertCodec = TypertRemoteValue&{mode:'strict',typeSymbol,…}|{mode:'src-json'}`）；Gateway strict 模式从 `ctx.typert.local` 读 descriptor 派发（`dsh-api-gateway/README.md:27-29`），SRC 模式则需装饰器标记（要 import `@deepseek-ai/dsh-typert-protocol`——**npm 无此包，外部插件不可装**）。客户端 `ctx.remote.$mount` 校验"Client-supplied fields without strict generated codecs fail"（gateway README:58,91）。**纯 JS 手搓双端 contribution 未见任何样例** → 归为 V2+ 原型项，不作主桥。

### 2.4 主桥定案：HTTP 精确路由（dsh-community-market 同款）【已验证】

market 就是"清单式 UI 插件 + Host 半 + 浏览器半"的完整参照：

- Host 半 `lib/index.js:5-6`：`export const inject = ['webServer']`；`routes.js:19` `registerMarketRoutes(ctx,…)`。
- 路由注册 API（`cordis_inspect` Service `webServer` 全签名）：
  ```js
  const dispose = ctx.webServer.register({
    kind: 'exact',                       // 'exact' | 'prefix'
    path: '/api/colony/state',
    auth?: 'anonymous'|'required'|'deny'|((req)=>policy),
    handler: async (req, res, peer?) => { /* Node IncomingMessage/ServerResponse */ },
  }); // 重复 (kind,path) 抛错；返回 disposer
  ```
  实证调用：`dsh-community-market/lib/host/routes/sources.js:15,39`（`ctx.webServer.register({kind:'exact', path: ROUTE_STATE, handler…})`，返回 disposer 数组于 `routes.js:103-111` 统一释放）。
- 浏览器半调用（`dsh-community-market/lib/client.js:87-178,371`）：**普通 `fetch("/api/community-market/state", {method:'POST', …})`**，同源自动带 Cookie；`readJson(await fetch(...))` 即可。请求信任/CSRF 由 Host 侧统一把守（`dsh-client-connection/README.md:49`：Host loopback 校验 + Origin 同 authority + `sec-fetch-site` 拒绝）。
- market 额外的 `requestAllowed(req, expectedPort)`/`abortOnDisconnect`（`routes/sources.js:18,46`）是其自加的同源保险与断连中止——可抄可不抄。

**可照抄的最小骨架**（colony Host 半新增）：

```js
// index.js —— 追加
export const inject = ['webServer'];                 // webServer 为硬依赖声明
export function apply(ctx, config) {
  const rev = { n: 0 };
  // —— 存档域（软注入，样例照抄 market/index.js:25-40）——
  ctx.inject(['storageDomain'], (sctx) => {
    sctx.effect(async () => {
      const { activateColonyDomain } = await import('./domain.js'); // 内部 import { defineDomain, domainTable } + { z }
      return await activateColonyDomain(sctx, { onChange: () => { rev.n++; } }); // 返回 close()
    }, 'colony: durable state');
  });
  // —— HTTP 桥 ——
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: '/api/colony/state',
    handler: async (req, res) => {
      const body = req.method === 'POST' ? await readJson(req) : null;   // 自写 ~10 行 readJson/sendJson（参照 market/lib/http.js）
      if (body) { await colonyStore.apply(body); rev.n++; }              // 写：落盘后 resolve（storage-domain 语义）
      sendJson(res, 200, { rev: rev.n, state: colonyStore.snapshot() }); // 读：同步内存读（README:12）
    },
  }), 'colony: route');
}
```

```js
// client.js —— 轮询（M1 最小桥）
useEffect(() => {
  let stop = false;
  const tick = async () => {
    try {
      const r = await fetch('/api/colony/state', { method: 'GET' });
      if (r.ok && !stop) setState(await r.json());      // {rev, state}
    } catch {/* Host 重启中：静默重试 */}
  };
  const id = setInterval(tick, 2000); tick();
  return () => { stop = true; clearInterval(id); };
}, []);
```

风险（按影响排序）：
1. `WebRoute.auth` **缺省策略未见文档**（market 未声明即可用浏览器 Cookie 访问 → 缺省应为 required 或等效；原型第一步核对 401 行为）【未验证】。
2. 轮询延迟 ≤2s（可调）；无断线语义，靠 fetch 失败重试兜底。
3. `webServer` 未挂载时路由不可用（Desktop 恒有；`dsh-client-connection/README.md:34`）。
4. 路由名全局唯一（`(kind,path)` 冲突抛错）→ 用 `/api/colony/*` 前缀自留。

---

## 3. storageDomain 在插件 Host 半的使用【已验证】

### 3.1 zod 可用性与解析【已验证】

- **as 自带**：`app.asar/node_modules/zod` 存在（asar node_modules 顶层清单实勘）。
- **插件带 zod 的先例**：`dsh-community-market/package.json:73` `"dependencies": { …, "zod": "4.6.6" }` ——外部/本地 bundle 在 `package.json` 声明 zod 依赖，`install_bundle` 的包安装步骤将其装入 profile `node_modules`（本机 profile 实勘：`F:\…\profiles\desktop\node_modules\{.pnpm, @local}`，colony 现无依赖；加依赖后由 pnpm 落位）。→ **colony 的 package.json 加 `"dependencies": { "zod": "4.6.6" }`（与 market 同版本最稳）并重装 bundle 即可 `import { z } from 'zod'`**。
- 插件 Config 仍用 schemastery；zod 只进 DomainSpec（`dsh-storage-domain/README.md:87`："Record schemas are zod … plugin `Config` stays schemastery"）。

### 3.2 真实样例（照抄即可）【已验证】

`dsh-community-market/lib/catalog/domain.js`（完整 191 行，节选证据）：
- `:1-2` `import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'; import { z } from 'zod';`
- `:76-89` spec：`defineDomain({ name:'community_market', version:1, layout:'per-record', invalidRecords:'backup-and-skip', global:{schema, initial:{}}, tables:{ sources: domainTable(schema), catalog_cache: domainTable(schema) } })`
- `:97-118` 句柄用法：`domain.table('sources').get(key)`（同步）、`.put(key, value)`（落盘后 resolve）、`domain.global.get()/.set({...})`。
- `:171-191` 开域 + close 所有权："The caller owns the returned closer and must run it from its own `ctx.effect` disposer"（与 README:58 一致）。
- 宿主接线：`lib/index.js:25-40` `ctx.inject(['storageDomain'], (storageCtx) => storageCtx.effect(async () => { … close = await activateMarketDurableState(storageCtx, state); … return () => close?.(); }, 'community-market: durable state'))`。

**colony 版 spec**（结合 docs/07 §六）：

```js
// domain.js
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain';
import { z } from 'zod';
export const colonyDomainSpec = defineDomain({
  name: 'colony_colony',            // 全局唯一，自带前缀（already-open 全局单开）
  version: 1,
  tables: {
    objects:  domainTable(z.object({ typeId: z.string(), workspaceId: z.string(),
      x: z.number(), y: z.number(), config: z.unknown(), runMode: z.string() })),
    wires:   domainTable(z.object({ fromObjectId: z.string(), fromPortId: z.string(),
      toObjectId: z.string(), toPortId: z.string(), kind: z.string() })),
    templates: domainTable(z.object({ name: z.string() })),
  },
});
```

要点复述：域名全局非插件隔离、unit 名即文件名（json 后端 `<root>/<unit>.json` 或 per-record `<unit>/<table>/<key>.json`）；读同步、写持久后才 resolve 并按序发**进程内** `domain/changed`；`ctx.on('domain/changed', …)` 可在本进程监听（供 SSE/rev bump 用）。

---

## 4. 实时推送：机制盘点与裁决【已验证】

| 通道 | 机制 | 插件可用性 |
|---|---|---|
| `typertGateway.registerRemoteEvents(source, host)` | Host 侧把**允许名单内**的 Cordis 事件挂成一个 `$events` 逻辑流推给浏览器（`dsh-api-gateway/README.md:49`；实勘签名见 m1-verification §3） | ❌ **整个应用只允许一个 source，由 dsh-api-remotes 独占**（README.md:43,49）；注册动作本身不对插件开放 |
| `ctx.remote.$on(event, fn)` | 键集 = 白名单 `API_REMOTE_FORWARDED_EVENTS`（`dsh-api-remotes/src/remote-events.ts:27-59`，30 条实读：api-session/*、cordis/*、plugin-manager/*、web/providers-changed 等） | ❌ 无法追加：白名单编译期定死（README.md:43 "Forwarding one more event requires one entry in that array"）；`domain/changed` **不在名单** |
| `ctx.remote.$stream({open: signal => …})` | 命名空间的**流方法**（如 `sessionStatus.follow`、`workspaceController.follow`），baseline+增量、重连换 baseline（m1-verification §3；gateway README:66） | ⚠️ 仅限已挂载命名空间；插件自建命名空间见 §2.3（无样例） |
| **HTTP 轮询**（market 模式） | client `fetch` 定时拉 | ✅ 先例完整【已验证】 |
| **自建 SSE 路由** | exact 路由 handler 直接操作 `res` 写 `text/event-stream` chunked；宿主 `ctx.on('domain/changed')` 时推 | ⚠️ 机制上可行（handler 拿原生 IncomingMessage/ServerResponse；market 的 `abortOnDisconnect` 证明 res 生命周期可控），**未见先例**【部分验证】→ V2 升级项 |

**结论**：Host→浏览器**无通用推送缝**；M1 用 2s 轮询（读是同步内存读，代价极低），V2 若要即时性做 SSE 路由（同桥升级，不动网关），或等官方"cross-process revision pattern"落地（`dsh-storage-domain/README.md:146` 已列为 deferred）。

---

## 5. 推荐架构与里程碑

### 推荐架构【已验证主干】

```
浏览器 ColonyView (client.js, slot main/colony)
   │  fetch /api/colony/state  (GET 拉 / POST 写)      ← dsh-community-market 同款桥
   ▼
Host 半 index.js: ctx.webServer.register({exact})
   │  读: domain.table().get()（同步内存）
   │  写: table().put()/update()（持久化后 resolve）
   ▼
storageDomain open(colonyDomainSpec) → json 后端 <root>/colony_colony.json
   └ 进程内 domain/changed → rev++（可选：SSE 推）
```

- **M1 最小桥**：client 每 2s `GET /api/colony/state`（`{rev, objects, wires, templates}` 全量，量小）；写操作 POST。view 态照旧 localStorage（V2.3 决议）。
- **V2 升级**：a) rev 相等时返回 `204`（条件轮询）；b) SSE 路由把 `domain/changed` 变成真推送；c) 原型验证 `ctx.remote` 直用 + 手工 typert contribution（§2.3）作为"正统"通道替换 HTTP 桥。

### 风险登记

| 风险 | 等级 | 对策 |
|---|---|---|
| `WebRoute.auth` 缺省策略未文档化 | 中 | 原型第一步核对；必要时显式 `auth:'required'` |
| 轮询 2s 粒度（操作回显延迟） | 低 | 写后立即本地乐观更新 + 立刻拉一次 |
| zod 版本漂移 | 低 | 钉 4.6.6（market 同版） |
| 路由 path 冲突 | 低 | `/api/colony/*` 前缀；`(kind,path)` 冲突会抛错，易发现 |
| 手工 typert contribution 无样例 | 高（若走） | 只作 V2 原型，不进主干 |
| 动态插件定义重启蒸发 | —（不采用） | — |

### 证据文件索引（asar 内）

- patch 方言：技能 `references/composition-reference.md:13`
- 动态 runner：`@deepseek-ai/dsh-cordis-host-runner/README.md`（:12,73,77,83,116,167）、`src/guard.ts`（:596-809）、`src/types.ts`（:360-362）；`@deepseek-ai/dsh-cordis-client-runner/README.md:32`、`src/client/evaluator.ts:173,199`、`src/client/runtime.ts:125`、`src/client/index.ts:181,210-224`
- 网关/远端：`@deepseek-ai/dsh-api-gateway/README.md`（:27-37,49,54-74,90-91）、`@deepseek-ai/dsh-api-remotes/README.md:43-51`、`src/remote-events.ts:27-59`
- typert：`@deepseek-ai/dsh-typert-registry/README.md:44-54` + `cordis_inspect` Service `typert` 全签名；`@deepseek-ai/dsh-typert-loader/README.md:45-49`；`@deepseek-ai/dsh-typert-protocol/README.md:32-57`
- 存储：`@deepseek-ai/dsh-storage-domain/README.md`（:36-58,73,87,146）
- **market 参照**：`dsh-community-market/package.json`（:36-50,66-74）、`cordis.patch.yml:1-3`、`lib/index.js:5-72`、`lib/catalog/domain.js:1-191`、`lib/host/routes.js:19-112`、`lib/host/routes/sources.js:12-62`、`lib/client.js:87-178`
- webServer 签名：`cordis_inspect` Service `webServer`（WebRoute/WebAuthPolicy/PeerScope 类型全量）
