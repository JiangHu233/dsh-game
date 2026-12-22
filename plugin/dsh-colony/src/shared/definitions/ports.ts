/**
 * 端口模型：信号系统 v2（PLC 扫描周期语义，见 docs/03-decisions.md ADR-0046）。
 *
 *  - 脉冲（pulse）：事件，只亮一个求值周期；边沿触发入口消费上升沿。
 *  - 电平（level）：状态，持续高/低；电平跟随入口按高低分别响应。
 *  - 连线规则：电平→边沿口 ✓（翻转产生上升沿）；脉冲→边沿口 ✓；
 *    电平→电平口 ✓；脉冲→电平口 ✗（connect 层拦截，提示接入锁存器）。
 *  - 概览可配置端口：visible（显示/隐藏）、mode（边沿/电平，仅入口）。
 *
 * 旧存档零迁移：旧配置字段（portMode / sensor trigger）经 resolvePortsConfig
 * 映射成端口实例配置；旧连线无端口字段，由求值器兼容解析。
 */
import type { WireKind } from './wires';

export type PortSide = 'in' | 'out';
export type SignalCarrier = 'pulse' | 'level';
export type TriggerMode = 'edge' | 'level';
/** 端口线材类型：'any' 为伪类型（任意内容线，恒为多线入口）。 */
export type PortWireKind = WireKind | 'any';

export interface PortConfigurableDecl {
  visible?: { default: boolean };
  mode?: { default: TriggerMode };
}

export interface PortDecl {
  id: string;
  kind: PortWireKind;
  label: string;
  /** 信号类端口必须声明；内容端口不声明。入口 configurable.mode 可在运行期改写解析结果。 */
  carrier?: SignalCarrier;
  /** 建筑内分数坐标；缺省由 normalizeDefPorts 均布。 */
  x?: number;
  y?: number;
  /** 入口允许多根同 kind 线（kind 'any' 恒为多线）。 */
  multiIn?: boolean;
  /** sessionRef 并行感知注入口（ADR-0043）。 */
  inject?: boolean;
  defaultTemplate?: string;
  placeholders?: string[];
  /**
   * 互斥显示组（同组端口在概览中按「模式」二选一显示，恰一个 visible）。
   * 隐藏口不收发信号线（resolveGraph 判死线）。
   */
  exclusiveGroup?: string;
  configurable?: PortConfigurableDecl;
}

/** 实例端口配置（存档 config.ports）。 */
export interface PortsConfigValue {
  visible?: boolean;
  mode?: TriggerMode;
}
export type PortsConfig = Record<string, PortsConfigValue>;

/** 坐标已归一化的端口（装载期产物）。 */
export interface NormalizedPort extends PortDecl {
  x: number;
  y: number;
}

/** 求值/校验/渲染使用的解析后端口。 */
export interface EffectivePort {
  id: string;
  kind: PortWireKind;
  label: string;
  side: PortSide;
  carrier?: SignalCarrier;
  x: number;
  y: number;
  multiIn: boolean;
  inject?: boolean;
  defaultTemplate?: string;
  placeholders?: string[];
  visible: boolean;
  /** 仅可配置 mode 的入口；mode=level 时 carrier 解析为 level。 */
  mode?: TriggerMode;
}

export interface EffectivePorts {
  in: EffectivePort[];
  out: EffectivePort[];
}

/** 旧配置中的电平模式串（会话建筑 portMode）。 */
export const LEGACY_PORTMODE_LEVEL = '电平：高=运行 低=停止';
/** 旧 sensor.session trigger 选项 → 代理出口 id。 */
export const LEGACY_SENSOR_TRIGGER = { done: '完成', failed: '失败', pending: '待决策' } as const;

/** 定义端口归一化：坐标缺省自动均布（入 x=0、出 x=1；y=(i+1)/(n+1)）。 */
export function normalizeDefPorts(
  ports?: { in?: PortDecl[]; out?: PortDecl[] },
): { in: NormalizedPort[]; out: NormalizedPort[] } {
  const result: { in: NormalizedPort[]; out: NormalizedPort[] } = { in: [], out: [] };
  (['in', 'out'] as const).forEach((side) => {
    const arr = (ports && ports[side]) || [];
    const n = Math.max(arr.length, 1);
    result[side] = arr.map((p, i) => ({
      ...p,
      x: typeof p.x === 'number' ? p.x : side === 'out' ? 1 : 0,
      y: typeof p.y === 'number' ? p.y : (i + 1) / (n + 1),
    }));
  });
  return result;
}

/**
 * 实例端口配置解析：新 config.ports 优先；否则按旧配置字段映射（零迁移兼容）。
 * 返回 undefined = 无任何覆盖，全部走定义默认值。
 */
export function resolvePortsConfig(
  typeId: string,
  config?: Record<string, unknown> | null,
): PortsConfig | undefined {
  const explicit = config ? config.ports : undefined;
  if (explicit && typeof explicit === 'object' && !Array.isArray(explicit)) {
    const out: PortsConfig = {};
    for (const [key, value] of Object.entries(explicit as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const src = value as { visible?: unknown; mode?: unknown };
      const entry: PortsConfigValue = {};
      if (typeof src.visible === 'boolean') entry.visible = src.visible;
      if (src.mode === 'edge' || src.mode === 'level') entry.mode = src.mode;
      out[key] = entry;
    }
    return out;
  }
  // 旧会话建筑：portMode 电平模式 → 触发口切到电平跟随
  if (typeId === 'session.building') {
    if (config && config.portMode === LEGACY_PORTMODE_LEVEL) {
      return { trigger: { mode: 'level' } };
    }
    return undefined;
  }
  // 旧会话状态传感器：单一 trigger 选项 → 只保留对应出口（旧建筑显式配置过才映射）
  if (typeId === 'sensor.session') {
    const trigger = config ? config.trigger : undefined;
    if (typeof trigger !== 'string' || !trigger) return undefined;
    return {
      runLevel: { visible: false },
      done: { visible: trigger === LEGACY_SENSOR_TRIGGER.done },
      failed: { visible: trigger === LEGACY_SENSOR_TRIGGER.failed },
      pending: { visible: trigger === LEGACY_SENSOR_TRIGGER.pending },
    };
  }
  return undefined;
}

/** 解析实例的生效端口：定义默认值 + 实例覆盖（概览配置 / 旧字段映射）。 */
export function effectivePorts(
  typeId: string,
  defPorts?: { in?: PortDecl[]; out?: PortDecl[] },
  config?: Record<string, unknown> | null,
): EffectivePorts {
  const portsCfg = resolvePortsConfig(typeId, config) || {};
  const build = (side: PortSide, arr: PortDecl[]): EffectivePort[] => {
    const result = arr.map((p) => {
      const over = portsCfg[p.id] || {};
      const visible = p.configurable?.visible
        ? typeof over.visible === 'boolean'
          ? over.visible
          : p.configurable.visible.default
        : true;
      const mode = p.configurable?.mode
        ? over.mode !== undefined
          ? over.mode
          : p.configurable.mode.default
        : undefined;
      const carrier: SignalCarrier | undefined =
        side === 'in' && mode ? (mode === 'level' ? 'level' : 'pulse') : p.carrier;
      return {
        ...p,
        side,
        visible,
        mode,
        carrier,
        x: p.x !== undefined ? p.x : side === 'out' ? 1 : 0,
        y: p.y !== undefined ? p.y : 0.5,
        multiIn: p.multiIn === true || p.kind === 'any',
      };
    });
    // 互斥组：组内显式选中的口可见，其余强制隐藏（显式配置优先于默认）
    const groups = new Map<string, EffectivePort[]>();
    result.forEach((p) => {
      if (!p.exclusiveGroup) return;
      const list = groups.get(p.exclusiveGroup) || [];
      list.push(p);
      groups.set(p.exclusiveGroup, list);
    });
    for (const list of groups.values()) {
      const explicit = list.find((p) => typeof (portsCfg[p.id] || {}).visible === 'boolean' && (portsCfg[p.id] as { visible?: boolean }).visible === true);
      if (explicit) {
        list.forEach((p) => {
          p.visible = p === explicit;
        });
      } else {
        // 无显式选择：保证恰一个可见（定义默认值给出；多个默认可见时保第一个）
        const shown = list.find((p) => p.visible);
        if (shown) list.forEach((p) => { p.visible = p === shown; });
      }
    }
    return result;
  };
  return {
    in: build('in', (defPorts && defPorts.in) || []),
    out: build('out', (defPorts && defPorts.out) || []),
  };
}
