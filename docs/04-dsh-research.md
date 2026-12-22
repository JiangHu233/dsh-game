# 04 · DSH 插件能力调研

> 原则：只记录以**运行中安装**（DSH NEXT Desktop）验证过的事实。
> 来源标注；未验证项明确标注 ❓。

## 一、运行时实勘（cordis_inspect，2026-12-21）

- 运行版本：**DSH 0.3.0-rc.3**（`Runtime.getVersion`）。
- Client Slots 拓扑与 Host Service 目录已全量探查。

### 整页主界面（原 ❓ 已解决：可行）

- `main` slot：**keyed 中央面板**，由 sidebar 条目 id 选中；keyDomain 开放
  （任意字符串，已占用：`conversation`）→ 插件可注册自定义 key，获得整页中央面板，
  即《缺氧》主界面归宿。
- `sidebar.panellist`：全局面板图标 list（注册：id / order / label）→ 可在左栏
  添加"殖民地"入口。
- `sidebar.panellist.trailing`：面板行末内联内容（徽标/计数）→ 可显示警报数等。
- ❓ 面板 id 与 `main` key 的确切接线（大概率同 key），M1 时对照 web 源码确认。

### 可用后备 slot

- `conversation.composer.dock`（输入框下方，list）——环境小部件。
- `conversation.input.dock`（输入框上方全宽，list）——横幅。
- `shell.overlay`（帧级浮层）——全局警报演出。
- `conversation.session.header.utilities / actions`——会话顶栏控件。
- `conversation.chat.node` + `uiConversation.events.register`——Chat 行视图。

### 主题 token（client `Theme.listTokens`，共 14 个，全部要求亮/暗双值）

- 背景：`--dsw-alias-bg-base` / `bg-layer-1` / `bg-layer-2` / `bg-overlay`
- 边框：`--dsw-alias-border-l1` / `border-l2`
- 品牌与文字：`--dsw-alias-brand-primary`、`label-primary`、`label-secondary`
- 状态：`--dsw-alias-state-error-primary` / `state-idle-primary` /
  `state-success-primary` / `state-warn-primary`
- 专属：`--dsw-specific-sidebar-fill`

→ 游戏画面本身（artwork）可用自有配色；控件与面板必须引用这些 token。

### Host 数据服务（已验证签名，按本项目领域索引）

| 领域 | 服务与已验证方法 |
|---|---|
| 殖民地 = 工作区 | `workspaceRegistry`: create/list/get/delete/resolveByPath/**archiveSession**/unarchiveSession/pinSession；`workspaceController`: @Remote CRUD + `follow` 实时流 |
| 小人 = 会话 | `sessions`: list()/get()（活会话）；`sessionQuery`: filterSessions/readTitle(s)/listEvents/readSurface/traceSession/readEvent；`sessionStatus.follow` 已读状态流 |
| 小人 = 活代理 | `agents`: list()/get()/create/resume/createFromData |
| 饥饿 = 上下文压力 | `tokenMeter.contextPressure(session)` → { **pressureTokens, contextWindow** }，真实数值 |
| 建筑 = Skill | `skills`: list()/snapshot()/get()/register/registerProvider；`sessionSkillCatalog` @Remote list（免激活冷代理） |
| 建筑 = MCP | `connectors`: watchServers/saveServer/setServerEnabled/scanImports/importServers；`mcpManager` |
| 特质 = 预设 | `agentPresets`: list()/resolve()/select()/remoteExportList/compositionInventory |
| 提示词供给链 | `systemPrompt`: section/context/variable/tools/assemble/refreshContext |
| 决策队列 | `userQuestions`: ask/answer/attachWait/watchTimeout；`approval`: request/setPolicy/overrideOf；`actionCards`: register kind/view/record/@Remote act（用户决策卡的成型载体） |
| 插件数据持久化 | `storage` hub（mount/form/backend）+ `storageDomain`（open Domain spec） |
| 自动化 | `schedule`（定时任务）、`webhookRuntime`（规则运行时）、`goals`（目标持续）、`timer` |
| 上下文休眠 | `compaction`: compactIfNeeded/compactNow/compactRegion |
| 工作区变更 | `workspaceChanges`: summary/diff；`worktrees`: create/restore/enter/exit/cleanupOf；`workspaceFiles`: read/list/stat/search + changes 流 |
| 小人分工 | `subagents`、`agentTeams`: createTask/listTasks/updateTask |
| 其他 | `commands`（人类命令注册表）、`planMode`、`jobs`、`sessionProjections`（派生状态机）、`clientModules`（web 插件表）、`pluginManager`、`llm`、`modelController` |

### 跨端调用

- Host 有 `typertGateway`（@Remote invoke/stream）；多个 Host 服务自述为
  "backing `ctx.remote.*`"（如 sessionSkillCatalog）→ Client 经 remote 通道消费
  Host 数据，❓ 具体用法 M1 时以 web 源码/模板确认。

### V1 demo 安装实测（2026-12-21，@local/dsh-colony 0.1.0）

- `install_bundle` 返回 `application: applied`、无警告，**无需重启**；
  client 页面实勘确认：`main` occupants 新增 key `colony`（active）、
  `sidebar.panellist` 新增 id `colony`（order 9，active）→ 三通道接线全通。
- slot catalog 当场给出 standardProps 全清单（15 个 hooks：useWorkspaces /
  useSessions / useSessionStatus / useTheme / usePanelInfo / useMediaQuery /
  useMobile / useDocumentViewport / useDocumentPortal / useRemoteAccess /
  useResource / useContextMenu / useSessionRetainInfo / useSessionAccess /
  useWorkspaceAccess）→ **组件 props 里直接拿这些 hooks，V2 数据通道首选**。
- 面板底部探针行会打印实际收到的 props 键名 → 与清单比对即可定夺数据链。
- 观察项：occupant 的 registrant 标签显示 "Nv"（宿主 bundle id）而非插件
  包名——标识行为待后续观察，不影响功能。
- **🔴 数据链桥裁决（用户读回探针，2026-12-21）**：props 实收 useSessions /
  useSessionStatus / useTheme / usePanelInfo / useMediaQuery / useMobile /
  useResource / useContextMenu / useDocumentPortal / useDocumentViewport /
  useRemoteAccess / useSessionAccess / useSessionRetainInfo /
  useWorkspaceAccess + children + renderFactorySlot（探针行被省略号截断，
  结尾 "use" 即 useWorkspaces）→ **standardProps hooks 以 props 直发组件，
  V2 数据通道定案**。
- 遗留小 ❓：SnapshotSelectorHook 的选择器调用约定（参数形式）——
  从 sidebar / ui-workspace 源码或试探确认；失败有 Client HMR 快速回滚兜底。
- **调用约定实锤（宿主源码，2026-12-21）**：`useWorkspaces(state => state)`、
  选择器式 `state => state.items`；WorkspaceSnapshot 字段：items / phase /
  state / archivedSessionIds / pinnedSessionIds（WorkspaceBrowser.tsx:972-987）；
  `useSessions(s => s)` 返回会话快照列表（同文件 :847）。类型出自
  `@deepseek-ai/dsh-client-ui-slots/client`。client 服务面（ctx.workspaces /
  ctx.sessions）**无 list()**（V1.1 探针实测）→ 枚举一律走 hooks。
- **sessions 快照形状（2026-12-21 初记；🔴 V7.1 勘误补充）**：
  `useSessions(s => s)` → SessionListState = { ids, byId, phase, projectionsBySession }。
  **勘误（app.asar 实勘）**：`byId` 的值是 **SessionSummary**
  （api-session-controller `sessions/service.ts:28-58`：id / title / displayTitle /
  cwd / parentId / origin / formatStatus / running / retainedBy / blank /
  updatedAt / projectionValues）——**没有 pendingInteraction / completed /
  failed / runningSubagentCount**。带这些字段的 SessionNode（workspace 包
  `tree.ts:59-81`）是官方侧的派生行：pendingInteraction ←
  status.pendingInteraction.kind（仅 'approval' / 'plan-review' / 'question'
  过线，`tree.ts:390-399`）、completed ← completionUnread、failed ←
  completionFailed、runningSubagentCount ←
  projectionsBySession[id].values.subagentCatalog 逐个查 running（跳过 external）。
  **插件侧要决策态必须自己并 useSessionStatus 快照**（slot 标准 hook，
  `client-ui-session-status/src/client/status.ts:15-33`）：
  SessionStatusSnapshot = ReadonlyMap<id, { running, pendingInteraction,
  completionUnread, completionFailed }>，由 ui-session 的 pendingInteractions
  （各域 publish：approval=client-ui-approval / question=client-ui-user-questions /
  plan-review=client-ui-plan）+ `api-session/status` 事件 + reading 记录折叠，
  Map 引用仅在状态事实变化时更换。dsh-colony V7.1 已按此口径合并
  （client.js `refineSessionRows`；此前待决策等徽标为恒假死字段——
  即"探测不到会话陷入决策状态、仍显示运行中"的根因）。
- **原生会话视图可嵌入（V7.2 实勘 app.asar，ADR-0038 依据）**：完整对话装配 =
  Factory `conversation.content`（client-ui-conversation `apply.ts:347-377`，
  scope `'session-maybe'`，输入 `variant:'main'|'embedded'` / `phase` / `hero` /
  `onWorkspaceSelected`，embedded 是一等变体）。官方嵌入先例：subagent
  sidebar-chat（`sidebar-chat/index.tsx:243-257`）与 forge ReviewChat（:84）。
  装配三件套：①条目声明 session 子槽 → standardKit 授予 `SessionProvider`
  （= `scopeAreaProvider(adapter)`，显式 `session` target 解析任意会话绑定，
  `scoped-slots.tsx`）+ `renderSlot`；②`sessions.retain(id, { source,
  facets:{ conversation:true } })`（facet 物化会话体；reference 直交
  SessionProvider）；③session 作用域条目内
  `renderFactorySlot('conversation.content', { variant:'embedded', phase, hero,
  onWorkspaceSelected }, { slots:{ views } })`，phase/hero 由 useSession 快照
  （activeTargets / blank / awaitingFirstTurn / promptAttempted / openState）
  判定；session 作用域标准 props 自带 `sessionId`（ui-session binding props）。
  session-scope 条目在绑定缺席时 throw（StrictSessionEntry）→ 嵌入方必须先持
  reference 再挂 Provider，并做弹窗级错误边界。

## 二、文档 sourced 事实（dsh-doc skill references，2026-12-21）

### 插件形态

- 插件 = bundle：在工作区普通目录写好 package，然后 `plugin_manager install_bundle`
  （或用户 **Plugins > Add plugin** 选目录）。改动影响 profile 全部会话，重启仍在。
- 不要手写 profile 的 `package.json` / `cordis.patch.yml`，不要在 profile 目录跑 pnpm。
- 首版策略：先交付能用的最小版本再打磨；不先做预览 HTML / mock 外壳。

### UI 插件（Client）

- `package.json` 声明 `dsh.client` 段（`platform` / `immediately` / `inject`）+ `./client` 导出。
- React 由浏览器模块表提供：无需自带 React、CDN、UMD。
- 懒工厂：`ctx.slots.inject(ownerKey, () => ctx.slots.register(...))`；工厂无副作用；
  资源用 `ctx.effect`/`ctx.on` 注册并返回清理函数。
- 禁止：Host iframe、往 `document.body` 追加应用、require 宿主客户端包、
  读写其他插件 DOM/样式/源码。
- 界面文本走 Client locale 服务；控件样式可从宿主原语源码拷贝改前缀。
- 会话派生数据：Host `wire.view`，Client 拿现成值，不在前端折叠事件。

### 状态与数据（Harness 原则）

- **会话日志是唯一事实源**；插件内存只是派生缓存。fork/resume/replay 从日志重建。
- 派生状态用 `ctx.sessionProjections`：纯函数 `apply(state, event)`，忽略事件返回原引用；
  字段或折叠语义变化 bump `stateVersion`。
- 不能新增会话事件 type；`appendPluginRecord()` 仅限 DSH 实验包；插件自有数据走 storage。
- 可调参数进插件 `Config`：用户在 `cordis.patch.yml` 覆写，升级不丢。
- prompt：`ctx.systemPrompt.section()`；按代理注入 `agent.inject()`
  （进入下次 step，但**不唤醒**；定时唤醒用 `agent.followup()`）。
- 工具控制梯度（弱→强）：`restrict` < `guard`（同步）< waterfall 监听 < `system-prompt/assemble`。
- 等待持久事件（`turn/end`、`assistant/message`、`tool/result`）而非轮询 `agent/status`。

## 三、M1 实勘结论（colony-research 子代理，2026-12-21）

完整证据版（每条带方法 / 文件:行出处）：docs/research/m1-verification.md。要点：

- ✅ **整页注册**：`slots.register({ name: 'main', key: '<自有 id>' }, View)` 即得整页；
  `key='conversation'` 是保留键（会话壳），必须用自有 id（如 `colony`）。
  第三方先例：`dsh-market` 插件注册了 `plugins` / `dsh-market` 两个 key。
- ✅ **三处同字符串接线**：`sidebar.panellist` 注册 id ≡ `main` key ≡
  `layout.selectPanel(panelId)`（panelId=null 回会话；未注册 key 会 throw）。
  图标 ownerProps `{ size, active }`；`label` 用 locale thunk（换语言免重注册）。
- ✅ **slot 标准 hooks 15 个**：useWorkspaces / usePanelInfo / useSessionStatus /
  useSessions / useTheme / useMediaQuery / useDocumentViewport 等——slot 内取数首选。
- ✅ **远程通道**：`ctx.remote.*` 生成命名空间（workspace / skills / sessionStatus /
  settings / jobs…）；流订阅官方样例
  `ctx.remote.$stream({ open: s => ctx.remote.sessionStatus.follow(s) })`；
  `workspaceController.follow` = baseline + upsert/remove/order/archived/pinned，
  重连取新 baseline、无 cursor。稳妥备选：slot hooks + `ctx.workspaces` / `ctx.sessions` 服务面。
- ✅ **持久化**：`storageDomain.open(defineDomain({ name, version, tables:{zod}, global?, layout }))`
  → json 后端（single：`<unit>.json`；per-record：`<unit>/<table>/<key>.json`），
  原子写 + domain/changed 事件；域名全局唯一、**非插件隔离** → 必须带包名前缀；
  仅 Host 侧可用，client 不能直读。本安装无 sqlite 后端（仅 json）。
- ✅ **清单语义**：`platform='web'`；`immediately` 仅供共享模块供给行（插件勿用）；
  `inject` 是信息性激活排序（非 Cordis 服务注入）→ 不用 conversation 相关 slot 可删；
  `locale/*.json` 只是 bundle 元数据，界面字典在 client.js 里
  `ctx.locale.register(ns, { zh, en, … })`（zh+en 双基线）。
- ✅ **client.js 唯一格式**：`window.__ModuleLoader__.load({ id: 包名, factory(require){…} })`
  （在装包 lib/client.js 同构）；TS/ESM 须经部署 Client 构建（tsdown 预设）编译，
  import() → require.async。动态 Cordis 插件的"纯 JS async 函数体"是另一格式，勿混淆。
- ✅ **主题与演出**：`theme.register` / `overrideTokens` 分层配色；
  `shell.overlay` = 点击穿透全帧浮层（警报演出首选）；
  `chat.node` + `uiConversation.events.register(kind)` 官方示例 conversation.md:235-243。

### 仍开放 ❓（M1 原型逐个击破）

- 🔴 **插件数据链桥（M1 唯一未闭环点）**：插件 client 模块内直取 `ctx.get('remote')`
  未实测；"Host storageDomain → client 视图"的桥（ctx.remote vs 动态插件 host.call）
  需原型定夺 → 原型第一步先做通。
- Canvas 在中央区的滚动 / resize 行为无文档承诺（中央区最小保护 400px）→ 原型验证。
- 存储根路径 `<root>` 实际值未验证（应用 include 注入）。
- 低优先级：快照/回滚 checkpoint 能力；`sessionController` / `goals` 签名展开。

### V2 迭代实测补充（2026-12-21）

- Canvas + ResizeObserver 在中央区正常工作（V2.2/2.3 实测，未报渲染错）。
- **V2.3 布局持久化选型**：建筑摆放 / 会话位置覆盖 / 相机先存
  `localStorage['dsh.colony.layout.v1']`（循宿主 dsh.layout.widths 先例，
  视图态归浏览器侧）；Host `storageDomain` 桥（跨端事实：绑定关系 / 管线 /
  未来会话创建）待动态插件格式（host.call）或 ctx.remote 原型验证后接入。
- `uiWorkspace.openSession(target)` 的 target 形状未文档化 → 代码双尝试
  （字符串 SessionId → {sessionId}），失败落 hint 提示；成功后调
  `layout.selectPanel(null)` 切回会话视图（panelId=null 回会话已验证）。
- **数据桥定案实测（V4.0）**：①动态插件不采用（session 级蒸发）；
  ②清单插件 index.js 即 Host 半，inject=['storageDomain','webServer'] 可用；
  ③webServer 路由 auth 缺省 required（web-server.md:53-55，
  "Authenticated routes require a live Peer"）→ 匿名 401 为预期，
  GUI 内同源 fetch 带 Cookie 放行；④handler 收尾参数含 admitted Peer；
  ⑤zod 依赖须在插件目录内自装（link: 不装传递依赖）；⑥域名规则
  [a-z][a-z0-9_]*。完整报告：docs/research/data-bridge.md。
- **🔴 fatal 教训（V4.1 实测）**：storageDomain.open 的 already-open
  错误会以 **fatal load failure** 崩掉插件服务进程（进入恢复模式界面），
  不是普通 activation 失败！原因：recompose 重叠时前一个 activation
  的清理先于 open 完成执行 → domain 泄漏 → 后续 open already-open。
  防护模式：open 重试（already-open 500ms×20）+ disposed 旗标 +
  失败降级 503。另：sessionController Host 服务全家桶已实勘
  （create/prompt/rename/projections/state/wait/…，签名见
  Service.listService sessionController）—— Host 半可直接驱动会话。

## 四、Host 侧自动化运行时实勘（2026-12-22，D 阶段前置验证）

目标：殖民地信号自动化迁 Host 常驻所需的能力清单。方法：app.asar 只读实勘
（search/cat src），行号为 asar 内 src 文件实际行。**结论：全部能力可得，
且状态获取是事件驱动/投影直读，无需轮询。**

### 1. 会话操作（Host → 会话，全验证 ✓）

| 操作 | 签名 | 出处 |
|---|---|---|
| 切模型 | `sessionController.selectModel(request): Promise<SessionSelectModelValue>` | dsh-api-session-controller/src/commands.ts:165（@Remote 'selectModel' src/index.ts:248） |
| 发提示词/取消/创建/状态 | sessionController.prompt / cancel / create / state / list / events | V4.1 已录；src/index.ts @Remote 面 |
| 模型判活 | **`llm.isModelInCatalog(provider, model): Promise<boolean>`**（未注册 provider 或目录不含 → false） | dsh-llm/src/index.ts:741 —— 探测建筑的原语 |

### 2. 会话状态口径（Host 侧等价物）

| 页面侧（useSessionStatus 折叠） | Host 侧等价 | 出处 |
|---|---|---|
| running | `ctx.on('agent/status', ({agent, status}) => …)`（session-controller 借此发 `api-session/status`）；`sessionController.state()` → running | session-controller src/index.ts:169-170、state/controller.ts:142 |
| pendingInteraction{kind} | **会话投影 `'userQuestions'`**：`{active: PendingUserQuestion[]（state 'open'）, settled}` → question/plan-review；**待审批经 `approval/request` waterfall 监听**（agent-scoped 观察者：记录开启、next() resolve 后移除） | dsh-user-questions/src/index.ts:150-151 + projection.ts:332（key 'userQuestions'）；dsh-cordis-host-runner/src/api-catalog.ts:6718 |
| completed（完成未读） | 完成沿 = `turn/end` 且 `reason.kind !== 'error'`（completed/aborted/blocked…）；**失败沿 = reason.kind === 'error'**（LlmFailure 结构化） | dsh-session/src/types.ts:298 + TurnEndReasonMap:201-230 |
| — | 投影 `'turnBoundary'`：`{openTurnStartSeq(nullable), lastTurn, …}`（有开 turn = 忙的辅助判据） | dsh-agent/src/projection.ts:21-24 |
| ❗ approvalState 投影 | 只有 `{policy, turnOpen}`，**不含待批清单** —— 待批必须走 waterfall 监听，不能用该投影 | dsh-user-approval/src/index.ts:84-110 |

未读（unread）本质是“哪个页面看过”的客户端已读跟踪（client-ui-session-status
src/index.ts:21 记录 completedTurn/readTurn/failed），Host 无对应物 —— 自动化的
“完成”触发定义为 turn/end（非 error），与页面口径的差异记录在案。

### 3. 投影读取与事件驱动（自动化运行时的驱动面 ✓）

- **Host 直读投影**：`ctx.sessionProjections.getProjections(session, keys)`
  （先例：api-session-controller src/list.ts:283、dsh-subagent src/list-children.ts:70）；
  冷会话读缓存 `getProjectionsFromCache(header, keys)`。
- **变更订阅**：`sessionProjections.onEventChanged(session, changes, seq)`
  （api-session-controller src/control.ts:22）与 `onChanged(session, key)`
  （dsh-experimental-client-ui-forge src/index.ts:1941）—— 事件驱动重扫描。
- **插件可注册自有投影**：`ctx.sessionProjections.register(definition)`
  纯函数 `apply(state, event)`（04 文档 §二既定）—— 运行时自注册
  `'colonyTurnWatch'` 折叠 turn/end reason，即可同时获得完成沿与失败沿。
- **文件指纹**：`workspaceFiles` read/list/stat/search + changes 流（04 文档 §一既录）。

### 4. 对 D 阶段的设计输入

1. 运行时驱动 = 事件（agent/status、投影 onChanged/onEventChanged、
   approval/request waterfall、workspaceFiles changes）+ 0.5s 基础时钟兜底。
2. 状态口径：busy = running || pendingQuestions>0 || pendingApprovals>0；
   完成沿/失败沿由自注册 turn 投影给出。
3. 探测 = `llm.isModelInCatalog`（真目录判活，替代页面“目录存在”近似）。
4. approval 分量若 waterfall 观察有实现障碍，降级为 question 分量先行并记录差异。
