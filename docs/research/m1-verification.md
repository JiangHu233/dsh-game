# M1 · 运行时实勘验证报告（dsh-colony）

> 勘察人：colony-research（lead 委托）。日期：2026-12-21。
> 方法：100% 只读 —— `cordis_inspect` 实勘（DSH 0.3.0-rc.3，Desktop，app.asar 安装）+ asar 内有界文件检索（ELECTRON_RUN_AS_NODE=1，单文件 ≤1MiB）+ dsh-doc 参考文档。
> 未安装任何包、未改 profile、除本文件外未写任何文件。

---

## 1. `main` keyed slot（中央面板）的注册选项与 props 【已验证】

**实勘**：`cordis_inspect` client `Slots.listSubTree` input `{"root":"main"}`。

- kind = **keyed**，scope = **root**；purpose = "Central panel selected by sidebar entry id."（由侧栏条目 id 选中的中央面板）。
- 注册选项仅一个：`key: string`（required）。官方目录原文："Your cell key: the entry renders where the owner dispatches this exact key. **Registering an already-occupied key replaces that occupant.**"（注册已占用的 key 会**替换**原占位者 → replaceRisk: `shadows-shipped-ui`）。
- keyDomain：**开放**，任意字符串；"already taken: conversation"（`conversation` 为保留 key，承载会话界面）。
- 实测占用者（occupants）：`agent-bridge`、`plugins`、`tokens-anywhere`、`conversation`、`schedules`（registrant `Nv` = 宿主 web bundle）、`dsh-market`（registrant `dsh-market` 插件）→ 第三方插件注册自定义 key 已有先例。
- **ownerProps 为空**；standardProps（slot 注入的标准 hooks，共 15 个）：`useRemoteAccess(action)`、`useResource`、`useContextMenu`、`useWorkspaces`（SnapshotSelectorHook&lt;WorkspaceSnapshot&gt;）、`usePanelInfo`、`useDocumentPortal`、`useDocumentViewport`、`useMediaQuery`、`useMobile`、`useSessionStatus`、`useSessions`、`useSessionRetainInfo`、`useSessionAccess(sessionId, action)`、`useTheme`、`useWorkspaceAccess(workspaceId, action)`。
- 子 slot `main.conversation`（single, session-maybe）："Conversation shell beneath its root-scoped main-panel entry." —— 会话壳只是 `main` 下 key=`conversation` 的一个占位， Colonial 视图与它是平级兄弟。
- 交叉证据：`dsh-client-ui-layout/README.md:36` "Global panels occupy the root-scoped `main` keyed slot; `conversation` is the reserved key for the Conversation."；布局三栏结构：sidebar 264–420px（默认 280），中央区最小保护 400px，右栏首开 45%、上限 70%（README.md:30）。

**给殖民地视图的结论**：`slots.register({ name: 'main', key: '<自选 id，如 colony>' }, MainView)` 即获得整页中央面板；key 不可用 `conversation`。

## 2. sidebar 面板条目 ↔ main key 的接线 【已验证】

**实勘**：`Slots.listSubTree {"root":"sidebar.panellist"}` + `Service.listService {"service":"layout"}` + 包 README。

- panellist 目录原文："**Each list id addresses the matching main panel**; the sidebar owns the button and resolves its label from list metadata."（列表 id 即寻址同名 main 面板）。
- `dsh-client-ui-sidebar/README.md:42`："Plugins add an icon component to the root-scoped `sidebar.panellist` list with an `id`, optional `order`, and a … `label`. **The same id addresses the component registered in the layout's root-scoped `main` keyed slot**; selecting a missing main entry throws without changing the current selection."
- `layout.selectPanel(panelId: MainPanelId | null): void`（Client Service `layout`，经 `ctx.layout` 访问；`MainPanelId = Branded<'MainPanelId'>`）：panelId 即"**registered main key**"，`null` 回到会话视图；key 未注册时 throw 且保持当前选择。
- 实测占位交叉验证：panellist 中 dsh-market 注册 `plugins`（priority -1，active，覆盖了宿主 Nv 的同名条目）与 `dsh-market`；Nv 注册 `schedules` —— 与 main 的 occupants key 一一对应。注意 `conversation` 的侧栏入口是**常驻 UI**，不在 panellist 里。
- panellist 注册项：`id`（必需；全新 id = 在既有条目旁新增，复用宿主 id = 占据并替换那一格）、`order`（升序，默认 0）、`label`（string | (()=>string)，thunk 每次投影重读 → 换语言免重注册）。图标组件的 ownerProps：`SidebarPanelIconOwnerProps { size: number; active: boolean }`。
- 配套 slot：`sidebar.panellist.trailing`（同 id 的非交互内联徽标，ownerProps `wide`+`active`，README:44）、`sidebar.panellist.actions`（面板行 More 菜单，rows 收 `entries/onOpen(id)/onPinnedChange/onDismiss`，README:46 —— 未 pin 的面板默认收进 More 菜单；**无 registrations 时全部面板行直接平铺显示**）。

**插件注册新面板的完整姿势**（M1 据此实现）：
```js
ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'colony' }, ColonyView));
ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
  name: 'sidebar.panellist', id: 'colony', order: 5, label: t('colony.title'),
}, ColonyIcon));
```
即：`main` 的 key 与 `sidebar.panellist` 的 **id 必须是同一字符串**；`label` 走 locale thunk。

## 3. Client 消费 Host 数据与实时流 【已验证（形态）/ 部分验证（插件直用 ctx.remote）】

- **ctx.remote.\* 是生成式命名空间**：`dsh-api-remotes/README.md:14` —— Client 侧 "imports generated `/remote` artifacts … mounts each contribution through `ctx.remote.$mount()`"；命名空间清单（README:32）：Office 转换、Commands、Agent Teams、凭据、settings、Goal、Schedule、动态 Cordis、文件/会话引用、插件清单、connector 账号、消息反馈、权限预设、Session Controller、subagents、Web 提供方、**Workspace Controller**、action card、插件推荐。`sessionSkillCatalog`（host）自述 "backing `ctx.remote.skills`"（`Service.listService {"service":"sessionSkillCatalog"}`）。
- **实时流客户端可订，DSH 自己就这么用**：`dsh-client-ui-session-status/src/client/read.ts:35-37`：
  `ctx.remote.$stream<SessionReadFrame>({ open: signal => ctx.remote.sessionStatus.follow(signal) })`；`status.ts:79,87` 另有 `ctx.remote.sessionStatus` 单元调用与 `ctx.remote.$on('api-session/status', …)` 转发事件订阅。
- **workspaceController.follow 的客户端对应物**：`dsh-api-workspace-controller/README.md:11,25` —— 该包同时拥有 Host `ctx.workspaceController` 与生成 Client 命名空间 `ctx.remote.workspace`；`follow()` 先发完整 baseline，再按序发 `upsert/remove/order/archived/pinned` 增量，**重连 = 新 baseline 整体替换**（无持久 cursor）。Client entry 还提供 `ClientWorkspaceModel` + `createWorkspaceStateStream()`（框架中立快照/订阅），并作为服务面 `ctx.workspaces` 暴露；`ui-workspace` 贡献 `useWorkspaces` hook。数据路径总表：`docs/subsystems/web-client.md:70-77`（"Workspace state: Host baseline+increments → ClientWorkspaceModel → ctx.workspaces.list → useWorkspaces → sidebar/hero/navigation"）。
- **typertGateway（Host 侧）**：`Service.listService {"service":"typertGateway"}` —— `invoke(InvokeRemoteRequest)` / `stream(request)` 携带 `{namespace, method, args, peer, signal}`；`registerRemoteEvents(source, host)` 挂转发事件源；载体为 WebSocket mux 或本地 transport。即 Client→Host 全部业务 RPC 走 typert Remote 协议。
- **插件可用的稳妥通道**（按可靠度排序）：
  1. slot standardProps hooks：`useWorkspaces` / `useSessions` / `useSessionStatus` / `useTheme` / `useRemoteAccess` / `useWorkspaceAccess` / `usePanelInfo`（所有 slot 通发，含 main）；
  2. Client 服务面：`ctx.workspaces`（create/rename/delete/archiveSession/unarchiveSession/insertSessionBefore）、`ctx.sessions`（retain/search/fork/…，`search` 返回 `RemoteResult`）、`ctx.uiWorkspace`（openSession/openWorkspace/pickDirectory/…）；
  3. `ctx.remote.*`：DSH 自家 client 包同树可用；**插件 client 模块内直取 `ctx.get('remote')` 未实测**（restricted ctx），M1 原型需验证 → 【部分验证】；
  4. 插件自有 Host 半 RPC：动态 Cordis 插件形态的 `host.call(method, args)` ↔ host 半 `harness.handle(method, fn)`（`dsh-cordis-client-runner/README.md:32`、`src/client/evaluator.ts:49`；runtime.ts:125 "Route one host.call to the package's host half through the Remote namespace"）—— 这是**动态插件**的包内 RPC 通道；清单式 UI 插件（dsh.client）未见等价文档 → 设计殖民地"档案读写"时需原型验证走哪条（倾向：host 半开 storageDomain + 动态插件或 ctx.remote 暴露）→ 【部分验证】。

## 4. 插件数据持久化：storage hub / storageDomain 【已验证】

**实勘**：`Service.listService {"service":"storage"}`、`{"service":"storageDomain"}`（完整签名与类型声明）+ 三包 README + `Config.listConfigs` + `docs/subsystems/storage.md`。

- **storage hub**：`backend: BackendRegistry`（register(name, backend)/get/names）+ `mount<K extends keyof StorageForms>(form, facility)` / `form<K>(form)`。`StorageForms` 接口由数据形态包做模块扩充，挂载后以 `ctx.storage.<form>` 访问；`storageDomain` 形态同时直接暴露为 `ctx.storageDomain`。
- **Domain spec 形态**（`defineDomain` 产物，模块加载时校验）：
  ```ts
  interface DomainSpec {
    name: string            // 必须匹配 UNIT_NAME_RE；同时是后端 unit 名 = 文件名
    version: number         // 非负整数
    layout?: 'single' | 'per-record'
    compatibleVersions?: readonly number[]
    invalidRecords?: 'backup-and-skip'
    global?: { schema: ZodType<G>; initial: G }        // 单例槽
    tables: Record<string, DomainTableSpec<K, V>>      // { valueSchema: ZodType<V> }
  }
  ```
- **Domain 句柄**：`global: { get(): G; set(v): Promise<void> }`；`table(name): KvTable<K,V>`（`get/entries/keys/size` 同步读 + `put/delete/deleteMany/update` 落盘后返回；update 为链上原子读改写，缺 key 抛 `missing-key`）；`close(): Promise<void>`（调用方持有，通常挂 `ctx.effect`）。打开序列任一步失败整体失败：`already-open` / `backend-not-found` / `facet-unsupported` / `version-mismatch` / `malformed-medium` / `invalid-record`。每次持久写后按序发**进程内** `domain/changed` 事件（put 带 value / deleted 墓碑）。
- **是否 plugin 级隔离：否（全局命名，需自律）** —— 域名全局单开（already-open），unit 名即文件名，无按插件自动分域。**殖民地域名应自带包名前缀**（如 `colony-colonies`），表/值全部 zod 校验。
- **落盘位置**：路由由 `dsh-storage-domain` 的 Config 决定（实勘 schema：`backend: string`（必需，默认路由）+ `routes: Record<域名, 后端名>`）；json 后端（`dsh-storage-json`，Config：`root: string`（必需，0o700 按需创建））落盘为 `<root>/<unit>.json`（single 整文件，原子替换：临时文件+fsync+rename）或 `<root>/<unit>/<table>/<key>.json`（per-record，`{version, record}` 单行 JSON）。本安装**只有 json 后端**（`node_modules/@deepseek-ai` 目录清单无 storage-sqlite）。**本机实际 root 值【未验证】**（profile patch 无 storage 行，由应用 include 组合注入，`Config.listConfigs` 只回 schema 不回当前值）；不影响机制结论。
- **替代/补充**：可调参数进插件 `Config`（用户在 cordis.patch.yml 覆写）；运行时改自身配置用 `ctx.get('configEditor').edit(entry, fn)`；机密用 `ctx.credentials.modifyRecord()`（dsh-doc configuration.md）。**注意 storage 仅 Host 侧可用**，client UI 不能直接读 —— 数据须经 §3 通道上浏览器。

## 5. dsh.client 清单字段语义 【已验证】（源码级）

源码：`dsh-package-manifest/src/types.ts:87-100`（`DshClientManifest`）。

| 字段 | 类型 | 语义（原文摘要） |
|---|---|---|
| `platform` | string | "Client platform identifier; the Web consumer selects `web`" —— 模板取 `'web'` |
| `immediately` | boolean | "Boot phase-one registration barrier; absent means the shared application batch" —— 第一阶段启动屏障；**仅供共享模块供给行（ui-react 等）使用**，普通插件不要设；对 immediately 行开 script isolation 会直接拒绝组合（client-modules README:103） |
| `inject` | string[] | "**Informational package-name dependencies, not Cordis service injection**" —— 仅信息性包名依赖（激活排序）。practices.md:36 佐证："`dsh.client.inject` entries only order activation and stay allowed" |
| `external` | string[] | "Exact module-table requests beyond the implicit client baseline, including subpaths such as `<pkg>/client`" —— 基线之外的精确模块请求 |

- **不用 conversation slot 是否还需要 inject `@deepseek-ai/dsh-client-ui-conversation`？—— 不需要。** inject 只是激活排序声明；`main`/`sidebar.panellist` 由基础组合中的 ui-layout / ui-sidebar 声明，`ctx.slots.inject(ownerKey, cb)` 本身是惰性挂接（owner 声明出现才装）。practices.md 还明确**禁止** `require()` 任何宿主 Client 包模块 —— 我们不 import conversation 包的模块，inject 无意义。只有当日后要注册 `conversation.*` slots 或复用其模块时再加回。
- **locale 双轨**：
  - `./locale/*.json` 导出 = **bundle 展示元数据**：`{ "meta": { "title", "description", "detail": "docs/DETAIL.md" } }`，按语言一个文件（模板带 en/de/es/fr/ja/pt/ru；host-plugin.md 明确可加 `locale/zh.json`）；Plugin Manager 不激活插件即读取。
  - **界面文案字典**在 client.js 内注册：`ctx.locale.register(ns, { zh, en, … })`（类型化 ns 必须带 **zh+en 两个基线**；client-locale README:40）、未合并表用 `register(ns, locale, dict)`、新语言 `addLanguage({id,label,fallback})`（fallback 链必须终止于 en）、消费端 `bind(ns)` 得 `t`。晚注册字典免重挂载即生效（revision 机制）。

## 6. client.js 编写格式 【已验证】

- **清单式 UI 插件唯一格式**：`window.__ModuleLoader__.load({ id: '<包名>', factory(require) { …; return { inject: ['slots'], apply(ctx) {} } } })`，React 由 `require('react')` 从共享模块表取得。证据：模板 `client.js`；**全部**在装包的 `lib/client.js` 首行同构（grep 抽样 `dsh-api-workspace-controller/lib/client.js:2`、`dsh-cordis-client-runner/lib/client.js:2` 等）。`window.__ModuleLoader__` 是宿主注入 `<head>` 的队列门面（client-modules README "Boot manifest injection"）。
- **Lazy-CJS 模型**：执行 bundle 只注册 factory 不调用；首次 import/require 才物化并缓存；包内分块 `require.async("./client.<name>.js")`；同步 require 仅限同包已注册 chunk。
- **TS/ESM**：源码不能用 ESM 直接装载 —— "For compiled sources, use the deployment's Client build tooling to emit this format"（ui-plugin.md:9），即部署自带 Client 构建预设（tsdown）把 TS/ESM 编译成上述 CJS 注册格式；`import()` 编译为 `require.async`；非基线运行时 import 声明进 `dsh.client.external`。基线 = shell 冻结模块表 + `ui-react` provides（react 等）+ `ui-slots`/`ui-primitives`/`ui-dockkit` immediately 行（client-modules README:63）。
- **另一种格式勿混淆**：动态 Cordis 插件的 client 半是"纯 JS async 函数体"，固定符号面 `React/console/styles/host`，无 import、无 `__ModuleLoader__`（dsh-cordis-client-runner README:32）——`Builtin.listBuiltins` 的 5 个符号（ctx/React/host/styles/console）标注即 "available to a **dynamic** Client half"。

## 7. 其他对"游戏化殖民地视图"重要的机制 【已验证】

- **自定义主题**：Client Service `theme.register(definition)`，`ThemeDefinition { id, colorScheme: 'light'|'dark', tokens: Record<string,string>, icons?: Partial<Record<IconSymbolId,string>> }`；重复 id 抛错（内置 light/dark 计入）；注销当前激活主题会把偏好重置回默认。另有 `overrideTokens(source, tokens: Record<string,{light,dark}>)` 在现役主题上叠 token 层（同 source 重调 = 整层替换并重排栈顶）——殖民地可做"缺氧"配色层而不必注册整主题。token 清单见 04 文档 14 项（`Theme.listTokens`，亮/暗双值）。
- **shell.overlay**：list / root / "Frame-wide floating layer, above every column and outside their scroll containers"；**默认点击穿透**（条目自行 opt-in 指针事件）；全新 id 即并排新增。实测占位 31 条（toasts、公告、drag 反馈等）→ 全局警报演出（染病/停电）首选。
- **conversation.chat.node 事件定义**：`ctx.uiConversation.events.register(definition)` + `ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({ name:'conversation.chat.node', key: definition.kind }, View))`（`docs/subsystems/conversation.md:235-243` 完整示例）。definition 含 `match/update`（非折叠，单事件提取身份与生命周期角色）、`target`、`buildViewNode(context)`（返回 `{key, kind, id, target:'chat', anchorSeq, location, visibility, data}`）、`groupTree`（行位置：exchange/input/turn/process）、`exclusive` 声明认领。`uiConversation` 由 `dsh-client-ui-conversation` 提供（`src/client/apply.ts:162`、`event-registry.ts:30`）→ 需要用时插件应 inject 该包（激活排序）。
- **面板内几何**：中央区被三栏 frame 分配（sidebar 264–420 / 右栏 ≤70% / 中央保底 400px，layout README:30）；Canvas 组件的滚动/resize 行为文档未承诺 → 原型验证（对应 04 文档遗留项）。
- **同步 Config**：`.volatile()` 字段直达浏览器半：client `apply(ctx, config)` 每字段收 `SyncedConfigRef`，`config.field.get()` 读当前冻结值，可经 slot `hooks` 舱注入组件 hook；secret 字段永不下发（client-modules README:52-54）→ 殖民地可调参数（如 tick 速度）可用。
- **frame 状态持久化参考**：侧栏/右栏宽度存 `localStorage['dsh.layout.widths']`（浏览器 origin 级，layout README:65）→ 殖民地视图自身的浏览器侧偏好可循此例，跨端事实仍走 host storage。
- **风险面**：`main` 与 panellist 复用宿主 id 都会**替换**宿主 UI（`shadows-shipped-ui`）；`sidebar.panellist.actions` 无注册时面板行全平铺、有注册时未 pin 面板收进 More；插件卸载后未 pin 的面板 id 在内存清单残留至插件重载（ui-sidebar README:46）。

---

## 结论速查

| 题 | 结论 | 置信 |
|---|---|---|
| 1 | `main` = keyed 中央面板，注册 `{name:'main', key}`，无 ownerProps、15 个标准 hooks | 已验证 |
| 2 | panellist `id` ≡ `main` `key` ≡ `layout.selectPanel(panelId)`，同字符串三处接线 | 已验证 |
| 3 | `ctx.remote.*` 生成命名空间 + `$stream/$on`；follow 流=baseline+增量，重连换 baseline；typertGateway 为 Host 端协议网关 | 已验证（插件直用 ctx.remote 待原型） |
| 4 | DomainSpec{name,version,tables{zod},global,layout} → json 后端 `<root>/<unit>.json`；域名全局非插件隔离，需包名前缀；仅 Host 侧 | 已验证（本机 root 值未验证） |
| 5 | platform='web'；immediately 勿用；inject=信息性激活排序（不用 conversation 即可去掉）；external=基线外模块请求；locale/*.json=元数据，UI 字典走 ctx.locale.register（zh+en 基线） | 已验证 |
| 6 | `__ModuleLoader__.load({id, factory(require)})` 是唯一清单式格式；TS/ESM 经部署 Client 构建编译；动态插件另有 async 函数体格式 | 已验证 |
| 7 | theme.register/overrideTokens、shell.overlay 点击穿透浮层、chat.node+uiConversation.events、volatile Config 下发均已实证 | 已验证 |
