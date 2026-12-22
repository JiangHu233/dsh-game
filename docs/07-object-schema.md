# 07 · GameObjectDefinition schema v0（草案）

> M1 地基件（ADR-0003 / 0006 / 0007 / 0008 的落地形态）。
> 状态：草案——🔴 数据链桥原型验证后定稿为 TS 类型。
> 原则：一切建筑类型经注册表接入，UI 不硬编码（ADR-0003）。

## 一、资源类型（连线，7 类，ADR-0006 / 0007）

| id | 名称 | 线型建议 | 语义 |
|---|---|---|---|
| `prompt` | 提示词 | 管道 | 提示词流（可经处理器加工） |
| `skill` | Skill | 管道 | 技能接入（连线即注册，断开即移除，B6） |
| `model` | 模型 | 电缆 | 模型供给（一供多，B7） |
| `preset` | 预设 | 管道 | agentPreset 接入（概览可调 / 连线指定，ADR-0005） |
| `sessionRef` | 会话引用 | 细虚线 | **知晓注入**：告知下游 AI 存在该会话，让 AI 够得到（B2/B3） |
| `subagentSlot` | 子代理槽 | 粗线 | 并发额度（1 槽 = 1 子代理，B8） |
| `signal` | 信号 | 绿色自动化线 | 生命周期信号：激活 = 边沿触发；完成 = 保持高电平（A3/A4） |

每类定稿时补：颜色 / 线型 / 端口形状 / 图标。

## 二、端口 PortDef

```ts
interface PortDef {
  id: string
  direction: 'in' | 'out'
  kind: ResourceTypeId
  // 仅 signal 端口：输入类型可调（A3），默认 edge
  inputMode?: 'edge' | 'level'
  // 电平语义映射（A3"高=运行，低=停止"式），可配置
  levelSemantics?: { high: string; low: string }
  label?: LocString
}
```

## 三、外观状态机（C1，缺氧角标式）

```ts
type AppearanceState =
  | 'idle' | 'running' | 'awaitingDecision'
  | 'completed' | 'tokenInsufficient' | 'errorTerminated'

interface AppearanceSpec {
  overlayIcon?: 'wrench' | 'alert' | 'check' | 'token' | 'skull'
  tint?: string          // 信号色 / 状态色（artwork 可自有配色）
  animate?: boolean      // 运行中动画
}
```

## 四、分类（C3，建造菜单 5 类）

```ts
type CategoryId = 'session' | 'processor' | 'resource' | 'logic' | 'container'
// 会话 / 处理器 / 资源（提示词·Skill·模型·预设）/ 逻辑（门·传感器）/ 容器（子代理槽·配置器·读取器）
```

## 五、对象定义

```ts
interface GameObjectDefinition {
  typeId: string                      // 'session.project-update' / 'logic.and' / ...
  category: CategoryId
  title: LocString
  icon: SvgRef
  size: { w: number; h: number }      // 网格占格
  ports: PortDef[]
  appearance: Partial<Record<AppearanceState, AppearanceSpec>>
  configSchema: JsonSchema            // 概览面板可编辑的实例配置
  // A5：会话类型模板 = 包装
  templateRef?: { kind: 'presetRef'; presetId: string }
              | { kind: 'custom' }    // 未来玩家自预制
  runMode?: 'oneShot' | 'multiShot'   // B1（会话类）
  behavior: string                    // Host 侧 handler 注册键
}
```

## 六、殖民地存档（storageDomain，仅 Host 侧；域名必须带包名前缀）

```ts
defineDomain({
  name: 'dsh-colony.colony',
  version: 1,
  tables: {
    objects:  { typeId, workspaceId, x, y, config, runMode },   // 网格建筑实例（延迟创建：启动才建真会话，B4）
    wires:    { fromObjectId, fromPortId, toObjectId, toPortId, kind },
    templates:{ name, presetRef?, sections?, ... },             // A5 会话类型模板
  },
})
```

## 七、对象注册表（内部 mod 框架）

```ts
// Host 侧
registerObject(def: GameObjectDefinition, handler: ObjectBehavior): () => void
```

**首发对象清单**（按 ADR 决策）：
- 会话类：会话建筑（模板包装，一次性 / 多次性）
- 资源类：提示词、Skill、模型、预设
- 处理器类：提示词合成器（4 模式：编号清单 / 分节 / 直接拼接 / 模板插槽，全带预览）
- 逻辑类：与门、或门、非门、延时器、计数器、手动开关 + 传感器 3 件
  （文件变更 / 测试失败 / 会话状态，D2）
- 容器类：子代理槽、配置器、读取器、全局 Skill 指定建筑

## 八、待原型验证后定稿

- 🔴 数据链桥：storageDomain（Host）→ client 视图的通道
- signal 端口的电平 / 边沿在 wire 渲染与逻辑门求值中的精确语义
- Canvas 瓦片尺寸、占格与中央区滚动（保底 400px）
