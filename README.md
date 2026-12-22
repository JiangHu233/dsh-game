# DSH殖民地 · AI 编程殖民地管理插件

正式名：**DSH殖民地**（ADR-0009）· 工作代号 / 包名：`dsh-colony`

以《缺氧》（Oxygen Not Included）的殖民管理交互风格，管理 DeepSeek Harness 的
工作区、会话、用户决策、Skill、提示词等 AI 编程要素。

> 当前阶段：**概念孵化期**。设想持续累积在 `docs/01-vision.md`，
> 每个敲定的选择进入 `docs/03-decisions.md` 决策日志。

## 文档地图

| 文档 | 内容 | 状态 |
|---|---|---|
| [01-vision.md](<docs/01-vision.md>) | 愿景、核心体验、管理对象清单 | 持续更新 |
| [02-concept-mapping.md](<docs/02-concept-mapping.md>) | 《缺氧》概念 ↔ AI 编程概念映射 | 提案，待确认 |
| [03-decisions.md](<docs/03-decisions.md>) | 设计决策记录（ADR） | 只增不改 |
| [04-dsh-research.md](<docs/04-dsh-research.md>) | DSH 插件 API 能力调研 | 已验证事实 + 待验证项 |
| [05-roadmap.md](<docs/05-roadmap.md>) | 里程碑规划 | 随开发迭代 |

## 工作约定（长期迭代如何不丢上下文）

1. 用户补充的设想 → 先落进 `01-vision.md`，不留在对话里。
2. 拍板的选择 → `03-decisions.md` 追加一条 ADR；推翻旧决策时新增 ADR 并标注取代关系。
3. 涉及 DSH 能力的事实 → 以运行中安装为准验证后写入 `04-dsh-research.md`，不凭记忆断言。
4. 代码未来在 `plugin/` 目录成长，随时可用 **Plugins > Add plugin** 安装验证。
