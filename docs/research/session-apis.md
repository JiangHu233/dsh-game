# 客户端侧"会话真实操作"API 调研（dsh-colony，2026-12-21）

> 勘察人：bridge-research（lead 委托）。环境：DSH NEXT Desktop 0.3.0-rc.3（app.asar）。
> 方法：100% 只读实勘——asar 内**生成 Remote 工件（lib/typert.remote-client.js）逐端点解剖** + client 包源码直读 + cordis_inspect。行号均为 asar 内实际文件。
> 前置事实（承接 data-bridge.md，不重复论证）：client.js 可 `inject:['remote']` 直用 `ctx.remote.*`；命名空间总表 = `dsh-api-remotes/src/client/index.ts:209-220`（36 个贡献按序 $mount）。

---

## 1. 创建会话【已验证】

### 1.1 三个层次的 API

| 层次 | 调用 | 返回 | 出处 |
|---|---|---|---|
| UI 导航层 | `ctx.uiWorkspace.startSession(workspaceId?, options?)` | **void**（只导航，不回 id） | `dsh-client-ui-workspace/src/client/navigation.ts:373-404`；face 声明 `src/client/navigation.ts:93`（同文件 :42-155 完整 UiWorkspace 接口） |
| 连接层 | `ctx.uiWorkspace.connectWorkspace(workspaceId, {agentPreset?})` | **Promise\<SessionId\>**（复用 blank 或新建，不导航） | navigation.ts:84（face）、:224-248（实现，同 preset 并发合并 :240-241） |
| **底层（推荐）** | **`ctx.sessions.create({workspaceId \| cwd, sessionId?, agentPreset?})`** | **Promise\<SessionId\>** | navigation.ts:273-286（`createNamed` 直接调 `this.sessions.create(request)`）；wire schema 见 §1.2 |
| 远端面 | `ctx.remote.session.create(request)` | `RemoteResult<{sessionId, agentPreset?}>` | wire 端点 `session/create` |

### 1.2 `SessionCreateRequest` 完整字段【已验证】

`dsh-api-session-controller/lib/typert.remote-client.js:2359-2389`：

- 请求：`{ workspaceId?`（与 `cwd` 互斥）`, cwd?`（无工作区时目录）`, sessionId?`（可复用 blank 的 id；未存则作新会话身份）`, agentPreset?`（替换被复用会话已记录的 preset；缺省=部署默认）` }`，无必填字段。
- 结果：`{ sessionId`（可能与请求的不同——blank 被拒时新建）`, agentPreset? }`。
- 失败码（client 侧分类见 navigation.ts:303-304）：`agent-preset/not-found`、`agent-preset/invalid`。

### 1.3 startSession 的 options（StartSessionOptions）【已验证】

`navigation.ts:36-39`：`StartSessionOptions = DraftInitializationOptions + { agentPreset?: string }`。
`DraftInitializationOptions`（`dsh-client-ui-conversation/src/client/contract/input.ts:254-266`）：`{ prompt?: string, clearPreviousDraft?: boolean, whenDraftExists?: 'replace'|'append'|'keep' }`。
**关键语义**：`startSession` 只把 prompt **写进草稿**，**不发送**（`navigation.ts:396-400` → `prepareDraft` → `conversation.input.requestDraftInitialization(binding, options)`，navigation.ts:406-410；README 明示"no message is submitted automatically"）。无 model 字段——模型是会话级另选（§4）。

---

## 2. 发送消息【已验证】

### 2.1 wire 端点 `session/prompt`（程序化发送的正式通道）

`dsh-api-session-controller/lib/typert.remote-client.js:2691-2722`，描述原文 "Admit one prompt **after explicitly resuming its Session**"：

```jsonc
// SessionPromptRequest
{
  requestId: string,        // 客户端自铸、持久化在 inbox 输入上（uuid）
  sessionId: string,
  mode: 'queue' | 'steer',  // queue=排下一轮；steer=注入最近 step
  content: [                // 非空白文本或附件；空数组=续跑可续的失败闲置会话
    { type:'text', text } | { type:'image', mediaType, data, name? } | { type:'file', receiptId }
  ],
  clientTimeZone?: string,
}
// → SessionPromptValue { accepted: true }
```

客户端调用：`await ctx.remote.session.prompt({ requestId, sessionId, mode, content })`（结果 `ok` 分支取 value）。

### 2.2 composer 发送调用链（background 校验）【已验证】

`contract/input.ts:219`（`SessionInput.submit(mode?, source?)`，phase 机 `plain→adjudicating→claimed→submitting→sending`，:332）→ `input/machine.ts:132-135`（发 `default-sink` 效果）→ `input/facade.ts:788`（shell 执行）→ **`input/hub.ts:371-373`**：

```ts
session.prompt([], mode, signal)                                    // 空草稿=续跑失败会话
this.conversation().sendSession(session, text, attachmentIds, mode, signal, accept)  // 普通消息
```

即 composer 最终也走 session 级 prompt 面；**colony 直接调 `ctx.remote.session.prompt` 更干净**（免 retained binding/草稿机）。
> ⚠️ "explicitly resuming" 的确切边界（是否需先 `sessions.retain(sessionId)` 建立 binding，或 host 在 prompt 内完成 cold-resume）**原型第一步核对**【未验证】——hub.ts:262 显示 draft 流程会 `sessions.retain(target, {source:'draft', connection:false})`。

其他有用 session 端点（同工件）：`session/cancel`(:2310)、`session/follow`(流, :2424)、`session/control`(流,:2342)、`session/wait`(:2886)、`session/rename`(:2724)、`session/events`(:2391)。

---

## 3. agentPresets 客户端读取【已验证】

`dsh-agent-preset-registry/lib/typert.remote-client.js`（贡献已由 api-remotes 挂载，client.js `inject:['remote']` 后 `ctx.remote.agentPresets` 直用）：

- **`ctx.remote.agentPresets.list()`** → `{ presets: [{ id, isDefault, name?, description?, broken? }] }`（:86-101；broken=无法组会话的原因，含激活失败者，:11-19 schema）。
- `ctx.remote.agentPresets.composed(agentId)` → preset id 或 null（:47-85，agent-scoped）。
- `ctx.remote.agentPresets.select(agentId, presetId)` → 提交的 preset id（:135-188；仅当无 turn 运行且日志未记录 preset 时可选）。

---

## 4. 模型清单与选择【已验证（端点）/ 部分验证（目录 face）】

- **`ctx.remote.llm.listProviders()`** → `[{ id, name }]`（已注册 adapter 的 provider 路由；`dsh-llm/lib/typert.remote-client.js:122-136`）。
- **`ctx.remote.llm.discoverModels(settingsNs, {provider?, baseURL?, api?, apiKey?})`** → `[{ id, name?, contextWindow?, maxTokens?, inputModalities? }]`（端点询问；:56-105）。
- `ctx.remote.llm.listConfigurableProviders()` → 全量可配置 provider（含 settingsNs/settingsPath/nativeAuth/error；:107-121）。
- **会话级选择**：`session/selectModel`（session 工件:2789+，普通会话）；子代理用 `subagents/selectModelByUser({childSessionId, provider, model, reasoningEffort?})`（subagent 工件:32-46）。
- **UI 同款目录源**：`ctx.modelDirectories`（session 作用域 `ModelDirectoryResolver`，`models.catalog` 加载、provider 分组、提交同一 `ModelDirectory` 实例；`dsh-client-ui-model-selection/README.md:78`）——face 字段未逐项展开【部分验证】。
- 默认模型：未选择会话走 `dsh-agent-default-model` 宿主服务（model-selection README:93）。
- 目录刷新事件（client 可 `$on`）：`llm/adapters-updated`、`llm/models-updated`、`settings/document-updated`（`dsh-api-remotes/src/remote-events.ts:47-48,55`；README:78 同证）。

---

## 5. token 用量客户端读取【已验证】

- **`contextPressure` / `contextBreakdown` 是会话投影**（`dsh-token-meter/client` 做 projection key 类型合并；消费实证 `dsh-client-ui-conversation/src/client/skeleton/ContextMeter.tsx:58-59`：`useProjection('contextPressure')`、`useProjection('contextBreakdown')`）。
- 投影 shape：`{ pressureTokens, projectedTokens?, contextWindow }`——`context-occupancy.ts:15-24`（usedTokens 优先 projectedTokens；breakdown={systemTokens,toolsTokens,messageTokens}）。
- 读取途径：a) 会话作用域组件内 `useProjection('contextPressure')`（UseProjection 来自 `dsh-api-session-controller/client`，ContextMeter.tsx:8）；b) `ctx.remote.session.projections / session/observeProjections`（投影端点，工件内含）；c) `ctx.sessions.list.getSnapshot().byId[id].projectionValues` 缓存（navigation.ts:256-257 证 projectionValues.agentPreset 存在——同机制）。
- turn 级折叠函数 `deriveTurnTokenUsage` 导出于 `dsh-token-meter/client`（`lib/types/client.js:6`）。

---

## 6. 子代理 client 侧【已验证（投递/打断）/ 未验证（spawn）】

- **`ctx.remote.subagents.prompt({requestId, childSessionId, delivery:'queue'|'steer', content, clientTimeZone?}) → {messageId}`**（`dsh-subagent/lib/typert.remote-client.js:108-31`）——向**已存在的 continuable 子会话**投递浏览器消息；冷恢复容量不足拒 `subagent/delivery-unavailable`；图片先经宿主附件准入。
- **`ctx.remote.subagents.interruptByUser(childSessionId) → {accepted:true}`**（:76-106；幂等 no-op）。
- `agentTeams` 远端面**只有** `setEnabled`（agent-scoped；agent-team 工件 4.1KB 全文）——`createTask/listTasks/updateTask` 未暴露给 client【已验证】。
- **客户端 spawn 子代理：无端点**【未验证→结论：不可用】。可行路径：向父会话 `session/prompt` 让父代理自行派生；或殖民地直接用**普通 session 当小人**（sessions 本就支持 list/创建/状态，C1 状态机数据源已勘，见 04 文档）。

---

## 7. 推荐装配链路（M1 最小可行）【已验证主干】

```
[概览面板] colony client.js  inject:['slots','remote','sessions']
 ① 数据源：ctx.remote.agentPresets.list() + ctx.remote.llm.listProviders()
 ② 建会话：const {sessionId} = (await ctx.sessions.create({ workspaceId, agentPreset }))
 ③ 首发：  await ctx.remote.session.prompt({ requestId: crypto.randomUUID(),
            sessionId, mode:'queue', content:[{type:'text', text}] })
 ④ 完成：  useSessionStatus / ctx.remote.$on('api-session/status') → running→idle(+completionUnread)
           （可选：useProjection('contextPressure') 驱动"饥饿"外观）
 ⑤ 下游：  完成事件 → POST /api/colony/state {wire 装配} → Host 半写 domain(rev++) → 轮询带回
           → colony 再对下游会话 ③（或经 data-bridge 让 Host 半用宿主服务自动驱动）
```

逐步依赖与风险：

| 步 | 依赖 | 风险/对策 |
|---|---|---|
| ① | inject 'remote'；36 命名空间已由壳挂载（api-remotes/src/client/index.ts:209-220） | 低：session-status 已同构先例 |
| ② | inject 'sessions'（api-session-controller client 面，与 remote 同树）| 中：第三方插件行实测 inject 'sessions' 未做【部分验证】；失败码 agent-preset/* 需 UI 提示（navigation.ts:303-304 同款处理） |
| ③ | session/prompt 的 resume 语义【未验证】；requestId 必须自铸 uuid | 中：原型先 `sessions.retain(id,{source:'colony'})` 再 prompt 双保险 |
| ④ | api-session/status 已在转发白名单（remote-events.ts:30-34） | 低：running/pendingInteraction/completed/failed 四态已实测（04 文档） |
| ⑤ | data-bridge v1（已实测可保存） | 低；Host 半自动驱动若需 agents/sessions 宿主服务属 V2 |
| 模型 | `ctx.modelDirectories` face 未展开【部分验证】 | M1 先不给模型选择 UI；需要时用 `session/selectModel` + llm.listProviders |

### 证据文件索引

- `dsh-client-ui-workspace/src/client/navigation.ts`（:36-39, :84, :93, :224-248, :250-286, :303-304, :373-404, :406-410）；`README.md:94,102,126`
- `dsh-client-ui-conversation/src/client/contract/input.ts`（:185-238, :240-266, :305, :332）；`input/machine.ts:132-135`；`input/facade.ts:788,834-843`；`input/hub.ts:262,371-373`
- `dsh-api-session-controller/lib/typert.remote-client.js`（:2310 cancel, :2359-2389 create, :2391-2423 events, :2424 follow, :2691-2722 prompt, :2724-2754 rename, :2789+ selectModel, :2886 wait）
- `dsh-agent-preset-registry/lib/typert.remote-client.js`（:44-101 list/read/composed, :135-188 select）
- `dsh-llm/lib/typert.remote-client.js`（:56-105, :107-121, :122-136）
- `dsh-subagent/lib/typert.remote-client.js`（:76-106 interrupt, :108-120+13-31 prompt, :32-46 selectModelByUser）
- `dsh-api-remotes/src/client/index.ts:209-220`；`src/remote-events.ts:27-59`
- `dsh-client-ui-model-selection/README.md:78,93`；`dsh-client-ui-conversation/src/client/context-occupancy.ts:15-24`、`skeleton/ContextMeter.tsx:8,57-63`；`dsh-token-meter/lib/types/client.js:6`
