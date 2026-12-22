/**
 * 线材（管线）定义：kind 全集 + 展示参数 + 连线对象类型。
 * 共享层：Host 感知推导与 Client 校验/渲染共同消费。
 */

export type WireKind =
  | 'prompt'
  | 'skill'
  | 'model'
  | 'preset'
  | 'sessionRef'
  | 'subagentSlot'
  | 'signal';

export interface WireKindDecl {
  label: string;
  color: string;
  dash: number[];
  width: number;
}

export const WIRE_KINDS: Record<WireKind, WireKindDecl> = {
  prompt: { label: '提示词', color: '#7fd8a8', dash: [], width: 2 },
  skill: { label: 'Skill', color: '#d8c07f', dash: [], width: 2 },
  model: { label: '模型', color: '#e0a63c', dash: [], width: 3 },
  preset: { label: '预设', color: '#7fb8d8', dash: [], width: 2 },
  sessionRef: { label: '会话引用', color: '#b07fd8', dash: [4, 4], width: 1.5 },
  subagentSlot: { label: '子代理槽', color: '#6fd8d8', dash: [], width: 3 },
  signal: { label: '信号', color: '#58c470', dash: [6, 4], width: 1.5 },
};

export const WIRE_KIND_IDS = Object.keys(WIRE_KINDS) as WireKind[];

/**
 * 连线对象。fromPort/toPort 是信号系统 v2 新增的可选端口定位；
 * 旧存档没有端口字段，由求值器按「目标入口承载类型 + 旧配置」兼容解析（见 evaluator）。
 */
export interface Wire {
  id: string;
  kind: WireKind;
  from: string;
  to: string;
  fromPort?: string;
  toPort?: string;
  /** prompt 线覆盖文本（线上覆盖优先于源建筑配置）。 */
  text?: string;
  /** sessionRef 线自带感知模板。 */
  template?: string;
}
