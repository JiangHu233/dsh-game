/**
 * 信号线的端点解析（纯函数）：把「旧线无端口字段」兼容解析到具体端口，
 * 并判定信号承载类型。新线（带 fromPort/toPort）直接按端口解析。
 *
 * 旧线兼容规则（零迁移）：
 *  - 目标只有一个信号入口 → 直接用；
 *  - 目标有多个信号入口（切换器 cond/trigger）→ 按旧 config.mode 映射：
 *    '条件电平' → 条件口，否则触发口；
 *  - 无 fromPort 的源出口 → 源的第一个信号出口；但旧 sensor.session 带
 *    trigger 配置时映射到对应出口（与 resolvePortsConfig 的可见性一致）；
 *  - 电平入口接脉冲出口的旧线（如旧会话建筑完成口接条件口）→
 *    implicitBusy：用源的「忙碌电平」作电平源（V7.1 行为）。
 */
import type { PlacedBuilding } from '../bucket';
import { defOf } from '../definitions/buildings';
import {
  effectivePorts,
  type EffectivePort,
  type EffectivePorts,
  type SignalCarrier,
} from '../definitions/ports';
import { LEGACY_SENSOR_TRIGGER } from '../definitions/ports';
import type { Wire } from '../definitions/wires';

export interface ResolvedSignalWire {
  wire: Wire;
  fromId: string;
  toId: string;
  outletId: string;
  inletId: string;
  sourceCarrier: SignalCarrier;
  inletCarrier: SignalCarrier;
  /** 旧线兼容：用源的忙碌电平当电平源（会话建筑完成口 → 电平入口） */
  implicitBusy: boolean;
  /** 端点缺失/端口缺失/承载非法（脉冲→电平且无 implicitBusy 资格）→ 求值器跳过 */
  dead: boolean;
}

export interface ResolvedGraph {
  signalWires: ResolvedSignalWire[];
  byWireId: Record<string, ResolvedSignalWire>;
}

function portsOf(b: PlacedBuilding): EffectivePorts {
  return effectivePorts(b.typeId, defOf(b.typeId)?.ports, b.config);
}

function legacySensorOutlet(b: PlacedBuilding): string | null {
  if (b.typeId !== 'sensor.session') return null;
  const trigger = b.config ? (b.config as { trigger?: unknown }).trigger : undefined;
  if (typeof trigger !== 'string' || !trigger) return null;
  if (trigger === LEGACY_SENSOR_TRIGGER.done) return 'done';
  if (trigger === LEGACY_SENSOR_TRIGGER.failed) return 'failed';
  if (trigger === LEGACY_SENSOR_TRIGGER.pending) return 'pending';
  return null;
}

/** 解析全部信号线的端点与承载。内容线（prompt/model/…）不在求值器范围。 */
export function resolveGraph(placed: PlacedBuilding[], wires: Wire[]): ResolvedGraph {
  const placedById: Record<string, PlacedBuilding> = {};
  for (const p of placed) placedById[p.id] = p;
  const portsCache: Record<string, EffectivePorts> = {};
  const ports = (id: string): EffectivePorts | null => {
    const b = placedById[id];
    if (!b || !defOf(b.typeId)) return null;
    if (!portsCache[id]) portsCache[id] = portsOf(b);
    return portsCache[id];
  };

  const signalWires: ResolvedSignalWire[] = [];
  const byWireId: Record<string, ResolvedSignalWire> = {};

  for (const wire of wires) {
    if (!wire || wire.kind !== 'signal') continue;
    const src = placedById[wire.from];
    const dst = placedById[wire.to];
    const srcPorts = src ? ports(wire.from) : null;
    const dstPorts = dst ? ports(wire.to) : null;
    if (!src || !dst || !srcPorts || !dstPorts) continue;

    // 源出口（默认选择只选可见口：互斥组隐藏口不收发信号线）
    let outlet: EffectivePort | null = null;
    if (wire.fromPort) {
      outlet = srcPorts.out.find((p) => p.id === wire.fromPort) || null;
    } else {
      const legacy = legacySensorOutlet(src);
      outlet =
        (legacy && srcPorts.out.find((p) => p.id === legacy && p.visible)) ||
        srcPorts.out.find((p) => p.kind === 'signal' && p.visible) ||
        null;
    }
    // 目标入口（同样只选可见口；switch2 旧 mode 映射校验可见性）
    let inlet: EffectivePort | null = null;
    if (wire.toPort) {
      inlet = dstPorts.in.find((p) => p.id === wire.toPort) || null;
    } else {
      const signalInlets = dstPorts.in.filter((p) => p.kind === 'signal');
      const visibleInlets = signalInlets.filter((p) => p.visible);
      if (dst.typeId === 'logic.switch2' && signalInlets.length > 1) {
        // 旧 config.mode 映射：条件电平 → 条件口；否则触发口（隐藏则取组内另一口）
        const mode = dst.config ? (dst.config as { mode?: unknown }).mode : undefined;
        const want = mode === '条件电平' ? 'cond' : 'trigger';
        inlet = visibleInlets.find((p) => p.id === want) || visibleInlets[0] || null;
      } else if (visibleInlets.length === 1) {
        inlet = visibleInlets[0];
      } else if (visibleInlets.length === 0) {
        inlet = null;
      } else {
        inlet = visibleInlets[0] || null;
      }
    }
    if (!outlet || !inlet || inlet.kind !== 'signal') continue;

    // 概览隐藏的端口不收发信号线（接口分区的承诺）→ 判死线
    if (!outlet.visible || !inlet.visible) continue;

    const sourceCarrier = outlet.carrier === 'level' ? 'level' : 'pulse';
    const inletCarrier = inlet.carrier === 'level' ? 'level' : 'pulse';
    const implicitBusy =
      !wire.fromPort &&
      !wire.toPort &&
      inletCarrier === 'level' &&
      sourceCarrier === 'pulse' &&
      src.typeId === 'session.building';
    // 脉冲直驱电平口且无忙碌电平资格 → 非法死线（新连线已被校验拦截，这里兜底旧数据）
    const dead = inletCarrier === 'level' && sourceCarrier === 'pulse' && !implicitBusy;

    const resolved: ResolvedSignalWire = {
      wire,
      fromId: wire.from,
      toId: wire.to,
      outletId: outlet.id,
      inletId: inlet.id,
      sourceCarrier,
      inletCarrier,
      implicitBusy,
      dead,
    };
    signalWires.push(resolved);
    byWireId[wire.id] = resolved;
  }

  return { signalWires, byWireId };
}
