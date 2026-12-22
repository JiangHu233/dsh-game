/**
 * 建筑定义表：结构（端口/分类/尺寸）+ 表现数据（图标/配色/文案）。
 * Host 消费结构面（端口、typeId），Client 消费全部。
 *
 * 信号系统 v2 变更：
 *  - 信号端口声明承载类型 carrier（pulse/level）；
 *  - 会话建筑保留原有信号入出（触发口边沿/电平可配；完成信号脉冲出口），旧连线零迁移；
 *  - sensor.session 进化为「会话状态代理」：runLevel 电平 + done/failed/pending 三脉冲出口；
 *  - 新器件：logic.edge 边沿检测器（电平→脉冲）、logic.latch 锁存器（脉冲→电平）；
 *  - logic.and/or/not/delay/counter 由求值器补齐实现（V7.1 仅有外壳）。
 */
import type { PortDecl } from './ports';
import type { NormalizedPort } from './ports';
import { normalizeDefPorts } from './ports';

export type CategoryId = 'session' | 'processor' | 'resource' | 'logic' | 'container';

export interface CategoryDecl {
  id: CategoryId;
  label: string;
  icon: string;
}

export const CATEGORIES: CategoryDecl[] = [
  { id: 'session', label: '会话', icon: '💬' },
  { id: 'processor', label: '处理器', icon: '⚗️' },
  { id: 'resource', label: '资源', icon: '📦' },
  { id: 'logic', label: '逻辑', icon: '🔌' },
  { id: 'container', label: '容器', icon: '🗄' },
];

export interface BuildingDef {
  category: CategoryId;
  label: string;
  desc: string;
  emoji: string;
  w: number;
  h: number;
  color: string;
  fillTop: string;
  fill: string;
  /** 会话建筑：认领真实会话。 */
  bindable?: boolean;
  /** 两侧均可缺省（无入口/无出口的建筑）；装载期经 normalizeDefPorts 归一化。 */
  ports?: { in?: PortDecl[]; out?: PortDecl[] };
}

/** 装载期归一化后的建筑定义（端口坐标齐全 + V7.1 portsIn/portsOut 别名）。 */
export type NormalizedBuildingDef = BuildingDef & {
  ports: { in: NormalizedPort[]; out: NormalizedPort[] };
  /** V7.1 兼容别名（与 ports.in/out 同一数组引用）：切刻画布按此名读端口。 */
  portsIn: NormalizedPort[];
  portsOut: NormalizedPort[];
};

const LOGIC = { color: '#58c470', fillTop: '#1d3f24', fill: '#16321e' } as const;
const PROBE = { color: '#8fb4d8', fillTop: '#1d2a3f', fill: '#162032' } as const;
const CONTAINER = { color: '#6fd8d8', fillTop: '#1d3f3f', fill: '#163232' } as const;
const PROCESSOR = { color: '#b07fd8', fillTop: '#2a1d3f', fill: '#1f1632' } as const;

function gatePorts(): { in: PortDecl[]; out: PortDecl[] } {
  return {
    in: [{ id: 'in', kind: 'signal', label: '信号入', carrier: 'level', multiIn: true }],
    out: [{ id: 'out', kind: 'signal', label: '信号出', carrier: 'level' }],
  };
}

function pulseInPorts(label: string): PortDecl[] {
  return [{ id: 'in', kind: 'signal', label, carrier: 'pulse', multiIn: true }];
}

function pulseOutPort(label: string): PortDecl[] {
  return [{ id: 'out', kind: 'signal', label, carrier: 'pulse' }];
}

const BUILDING_TABLE: Record<string, BuildingDef> = {
  /* ---------- 会话 ---------- */
  'session.building': {
    category: 'session',
    label: '会话建筑',
    desc: '会话的化身。启动即创建真实会话并认领，连线装配提示词与模型。',
    emoji: '💬',
    w: 2,
    h: 2,
    color: '#6fa3d8',
    fillTop: '#152a3d',
    fill: '#10202f',
    bindable: true,
    ports: {
      in: [
        { id: 'prompt', kind: 'prompt', label: '提示词消费', multiIn: true },
        { id: 'skill', kind: 'skill', label: 'Skill接入' },
        { id: 'model', kind: 'model', label: '模型接入' },
        { id: 'preset', kind: 'preset', label: '预设接入' },
        {
          id: 'aware',
          kind: 'sessionRef',
          label: '并行感知',
          inject: true,
          defaultTemplate: '存在一个并行会话:{sessionId}({status}),意图:{intent},最近改动:{files}',
          placeholders: ['sessionId', 'status', 'intent', 'files'],
        },
        { id: 'slot', kind: 'subagentSlot', label: '子代理槽', multiIn: true },
        // 原有触发口：边沿触发（默认）/ 电平模式（高=运行 低=停止），概览可切换
        { id: 'trigger', kind: 'signal', label: '触发信号', carrier: 'pulse', configurable: { mode: { default: 'edge' } } },
      ],
      out: [
        // 原有出口：跑完放一个脉冲（V7.1 原行为，零迁移）
        { id: 'done', kind: 'signal', label: '完成信号', carrier: 'pulse' },
        { id: 'ref', kind: 'sessionRef', label: '会话引用' },
      ],
    },
  },
  'container.subagentSlot': {
    category: 'session',
    label: '子代理槽',
    desc: '规定会话可派生的子代理：配模型与附加指令；派生的子代理会认领到这里。',
    emoji: '🤖',
    w: 1,
    h: 1,
    ...CONTAINER,
    ports: {
      in: [
        { id: 'prompt', kind: 'prompt', label: '任务指令', multiIn: true },
        { id: 'model', kind: 'model', label: '模型接入' },
        { id: 'derive', kind: 'signal', label: '派生信号', carrier: 'pulse', multiIn: true },
      ],
      out: [
        { id: 'slot', kind: 'subagentSlot', label: '接入会话' },
        { id: 'done', kind: 'signal', label: '完成信号', carrier: 'pulse' },
      ],
    },
  },

  /* ---------- 处理器 ---------- */
  'processor.promptList': {
    category: 'processor',
    label: '清单合成',
    desc: '把多路提示词按连线顺序折叠成编号清单。',
    emoji: '⚗️',
    w: 2,
    h: 2,
    ...PROCESSOR,
    ports: {
      in: [{ id: 'in', kind: 'prompt', label: '提示词', multiIn: true }],
      out: [{ id: 'out', kind: 'prompt', label: '清单' }],
    },
  },
  'processor.direct': {
    category: 'processor',
    label: '直接拼接',
    desc: '把多路提示词按连线顺序直接拼成一段。',
    emoji: '🔗',
    w: 2,
    h: 2,
    ...PROCESSOR,
    ports: {
      in: [{ id: 'in', kind: 'prompt', label: '提示词', multiIn: true }],
      out: [{ id: 'out', kind: 'prompt', label: '拼接' }],
    },
  },
  'processor.template': {
    category: 'processor',
    label: '模板插槽',
    desc: '按 {1} {2} 占位把多路提示词填进模板。',
    emoji: '🗂️',
    w: 2,
    h: 2,
    ...PROCESSOR,
    ports: {
      in: [{ id: 'in', kind: 'prompt', label: '提示词', multiIn: true }],
      out: [{ id: 'out', kind: 'prompt', label: '填充' }],
    },
  },
  'processor.section': {
    category: 'processor',
    label: '分节合成',
    desc: '给每路输入配一个分节标题，合成带小节的文稿。',
    emoji: '🧩',
    w: 2,
    h: 2,
    ...PROCESSOR,
    ports: {
      in: [{ id: 'in', kind: 'prompt', label: '提示词', multiIn: true }],
      out: [{ id: 'out', kind: 'prompt', label: '文稿' }],
    },
  },

  /* ---------- 资源 ---------- */
  'resource.prompt': {
    category: 'resource',
    label: '提示词',
    desc: '存放一段提示词文本，经连线供下游取用。',
    emoji: '📝',
    w: 1,
    h: 1,
    color: '#7fd8a8',
    fillTop: '#1d3f2f',
    fill: '#16322a',
    ports: {
      in: [{ id: 'in', kind: 'prompt', label: '提示词' }],
      out: [{ id: 'out', kind: 'prompt', label: '提示词' }],
    },
  },
  'resource.skill': {
    category: 'resource',
    label: 'Skill',
    desc: '声明一个 Skill 名称，连线供会话建筑接入。',
    emoji: '🎯',
    w: 1,
    h: 1,
    color: '#d8c07f',
    fillTop: '#3f351d',
    fill: '#322b16',
    ports: { out: [{ id: 'out', kind: 'skill', label: 'Skill' }] },
  },
  'resource.model': {
    category: 'resource',
    label: '模型',
    desc: '在配置中选定模型，连线供会话与探测建筑取用。',
    emoji: '⚡',
    w: 1,
    h: 1,
    color: '#e0a63c',
    fillTop: '#3f2f1d',
    fill: '#322616',
    ports: { out: [{ id: 'out', kind: 'model', label: '模型' }] },
  },
  'resource.preset': {
    category: 'resource',
    label: '预设',
    desc: '声明 agentPreset 预设 ID，连线供会话建筑接入。',
    emoji: '🧬',
    w: 1,
    h: 1,
    color: '#7fb8d8',
    fillTop: '#1d2f3f',
    fill: '#162832',
    ports: { out: [{ id: 'out', kind: 'preset', label: '预设' }] },
  },

  /* ---------- 逻辑：电平门 ---------- */
  'logic.and': {
    category: 'logic',
    label: '与门',
    desc: '全部信号输入同为高电平时才放电。',
    emoji: '∧',
    w: 1,
    h: 1,
    ...LOGIC,
    ports: gatePorts(),
  },
  'logic.or': {
    category: 'logic',
    label: '或门',
    desc: '任一信号输入为高电平即放电。',
    emoji: '∨',
    w: 1,
    h: 1,
    ...LOGIC,
    ports: gatePorts(),
  },
  'logic.not': {
    category: 'logic',
    label: '非门',
    desc: '信号输入为低电平时放电，取反放行。',
    emoji: '¬',
    w: 1,
    h: 1,
    ...LOGIC,
    ports: gatePorts(),
  },

  /* ---------- 逻辑：脉冲器件 ---------- */
  'logic.delay': {
    category: 'logic',
    label: '延时器',
    desc: '信号到达后按配置延时数秒再放电。',
    emoji: '⏱️',
    w: 1,
    h: 1,
    ...LOGIC,
    ports: {
      in: pulseInPorts('信号入'),
      out: pulseOutPort('信号出'),
    },
  },
  'logic.counter': {
    category: 'logic',
    label: '计数器',
    desc: '累计信号边沿，数到目标计数放电一次。',
    emoji: '🔢',
    w: 1,
    h: 1,
    ...LOGIC,
    ports: {
      in: pulseInPorts('信号入'),
      out: pulseOutPort('信号出'),
    },
  },
  'logic.switch': {
    category: 'logic',
    label: '手动开关',
    desc: '手动拨动开关：ON=持续高电平，拨到 ON 的瞬间触发下游边沿入口。',
    emoji: '🎚️',
    w: 1,
    h: 1,
    ...LOGIC,
    ports: { out: [{ id: 'out', kind: 'signal', label: '电平输出', carrier: 'level' }] },
  },
  'logic.edge': {
    category: 'logic',
    label: '边沿检测器',
    desc: '持续电平的翻转转为脉冲：可选上升沿、下降沿或双沿。',
    emoji: '↗',
    w: 1,
    h: 1,
    ...LOGIC,
    ports: {
      in: [{ id: 'in', kind: 'signal', label: '电平输入', carrier: 'level' }],
      out: pulseOutPort('脉冲输出'),
    },
  },
  'logic.latch': {
    category: 'logic',
    label: '锁存器',
    desc: '置位口来脉冲输出高并保持，复位口来脉冲输出低——把脉冲事件变成持续电平。',
    emoji: '▣',
    w: 1,
    h: 1,
    ...LOGIC,
    ports: {
      in: [
        { id: 'set', kind: 'signal', label: '置位', carrier: 'pulse' },
        { id: 'reset', kind: 'signal', label: '复位', carrier: 'pulse' },
      ],
      out: [{ id: 'out', kind: 'signal', label: '输出电平', carrier: 'level' }],
    },
  },
  'logic.switch2': {
    category: 'logic',
    label: '切换器',
    desc: '两路内容任选其一放行：触发脉冲按线序选路；条件电平高选上口、低选下口。',
    emoji: '🔀',
    w: 2,
    h: 2,
    ...LOGIC,
    ports: {
      in: [
        // 内容口放上下两端（放行指示圈落在对应输入口上）；
        // 模式口二选一（概览「接口」切换）：条件电平（高=上口/低=下口，默认）或触发脉冲（第 N 根线放行第 N 路）。
        { id: 'content1', kind: 'any', label: '内容 1（上口）', x: 0, y: 0.2 },
        { id: 'cond', kind: 'signal', label: '条件电平', carrier: 'level', x: 0, y: 0.4, exclusiveGroup: 'switchMode', configurable: { visible: { default: true } } },
        { id: 'trigger', kind: 'signal', label: '触发脉冲', carrier: 'pulse', x: 0, y: 0.6, exclusiveGroup: 'switchMode', configurable: { visible: { default: false } } },
        { id: 'content2', kind: 'any', label: '内容 2（下口）', x: 0, y: 0.8 },
      ],
      out: [{ id: 'out', kind: 'any', label: '放行输出', x: 1, y: 0.5 }],
    },
  },
  'probe.model': {
    category: 'logic',
    label: '模型可用探测',
    desc: '信号边沿或手动按钮启动探测，对照模型目录判活；判定电平持续供条件线读取，触发信号按判定放一个脉冲。',
    emoji: '🛰',
    w: 1,
    h: 1,
    ...PROBE,
    ports: {
      in: [
        { id: 'model', kind: 'model', label: '被测模型' },
        { id: 'trig', kind: 'signal', label: '启动探测', carrier: 'pulse', multiIn: true },
      ],
      out: [
        // 输出模式二选一（概览「接口」切换）：电平 = 判定保持（可用=高/不可用=低）；
        // 脉冲 = 达到触发条件时放一个脉冲。默认电平（ADR-0045 判定保持语义）。
        { id: 'level', kind: 'signal', label: '判定电平', carrier: 'level', exclusiveGroup: 'probeMode', configurable: { visible: { default: true } } },
        { id: 'pulse', kind: 'signal', label: '触发信号', carrier: 'pulse', exclusiveGroup: 'probeMode', configurable: { visible: { default: false } } },
      ],
    },
  },

  /* ---------- 传感器 / 会话状态代理 ---------- */
  'sensor.file': {
    category: 'logic',
    label: '文件变更传感器',
    desc: '轮询观察会话的文件快照，变更即放电。',
    emoji: '📄',
    w: 1,
    h: 1,
    ...PROBE,
    bindable: true,
    ports: { out: pulseOutPort('触发信号') },
  },
  'sensor.test': {
    category: 'logic',
    label: '测试失败传感器',
    desc: '捕获测试失败事件，失败即向信号线放电。',
    emoji: '❌',
    w: 1,
    h: 1,
    ...PROBE,
    bindable: true,
    ports: { out: pulseOutPort('触发信号') },
  },
  'sensor.session': {
    category: 'logic',
    label: '会话状态代理',
    desc: '接入会话引用，代它输出状态：运行电平（持续）与完成/失败/待决策脉冲；各出口可在概览中开关。',
    emoji: '📡',
    w: 1,
    h: 1,
    ...PROBE,
    bindable: true,
    ports: {
      in: [{ id: 'ref', kind: 'sessionRef', label: '会话引用' }],
      out: [
        { id: 'runLevel', kind: 'signal', label: '运行电平', carrier: 'level', configurable: { visible: { default: true } } },
        { id: 'done', kind: 'signal', label: '完成信号', carrier: 'pulse', configurable: { visible: { default: true } } },
        { id: 'failed', kind: 'signal', label: '失败信号', carrier: 'pulse', configurable: { visible: { default: false } } },
        { id: 'pending', kind: 'signal', label: '待决策信号', carrier: 'pulse', configurable: { visible: { default: false } } },
      ],
    },
  },

  /* ---------- 容器 ---------- */
  'container.config': {
    category: 'container',
    label: '配置器',
    desc: '按变量名保存一份配置，供下游装配取用。',
    emoji: '🎛️',
    w: 1,
    h: 1,
    ...CONTAINER,
    ports: {
      in: [
        { id: 'prompt', kind: 'prompt', label: '提示词' },
        { id: 'trig', kind: 'signal', label: '触发信号', carrier: 'pulse' },
      ],
      out: [{ id: 'out', kind: 'prompt', label: '配置' }],
    },
  },
  'container.reader': {
    category: 'container',
    label: '读取器',
    desc: '按变量名读取配置值，连线供下游装配。',
    emoji: '📤',
    w: 1,
    h: 1,
    ...CONTAINER,
    ports: {
      in: [
        { id: 'prompt', kind: 'prompt', label: '提示词' },
        { id: 'trig', kind: 'signal', label: '触发信号', carrier: 'pulse' },
      ],
      out: [{ id: 'out', kind: 'prompt', label: '配置' }],
    },
  },
  'container.globalSkill': {
    category: 'container',
    label: '全局 Skill',
    desc: '引用全局可用 Skill，连线供会话建筑接入。',
    emoji: '🌐',
    w: 1,
    h: 1,
    ...CONTAINER,
    ports: { out: [{ id: 'out', kind: 'skill', label: 'Skill' }] },
  },
};

// 装载期归一化 + 结构校验：坏定义在导入时即报错，而不是运行期
for (const [typeId, def] of Object.entries(BUILDING_TABLE)) {
  const normalized = normalizeDefPorts(def.ports);
  def.ports = normalized;
  // V7.1 别名（切刻画布 CanvasView 按 portsIn/portsOut 读端口）
  (def as NormalizedBuildingDef).portsIn = normalized.in;
  (def as NormalizedBuildingDef).portsOut = normalized.out;
  const seen = new Set<string>();
  (['in', 'out'] as const).forEach((side) => {
    for (const p of normalized[side]) {
      if (seen.has(p.id)) throw new Error(`建筑 ${typeId} 端口 id 重复: ${p.id}`);
      seen.add(p.id);
      if (p.kind === 'signal' && !p.carrier) {
        throw new Error(`建筑 ${typeId} 信号端口缺 carrier: ${p.id}`);
      }
      if (p.kind !== 'signal' && p.carrier) {
        throw new Error(`建筑 ${typeId} 非信号端口带 carrier: ${p.id}`);
      }
      if (side === 'out' && p.configurable?.mode) {
        throw new Error(`建筑 ${typeId} 出口不可配置 mode: ${p.id}`);
      }
    }
  });
}

/** 归一化后的建筑定义表（导入本模块即完成校验）。 */
export const BUILDINGS = BUILDING_TABLE as Record<string, NormalizedBuildingDef>;

export const BUILDING_IDS = Object.keys(BUILDINGS);

export function defOf(typeId: string | null | undefined): NormalizedBuildingDef | null {
  if (!typeId) return null;
  return BUILDINGS[typeId] || null;
}

export function categoryOf(typeId: string): CategoryDecl | null {
  const def = BUILDINGS[typeId];
  if (!def) return null;
  return CATEGORIES.find((c) => c.id === def.category) || null;
}
