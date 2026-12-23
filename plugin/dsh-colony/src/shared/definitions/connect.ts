/**
 * 连线校验（纯函数）：画布点击连线、拖拽连线与 Host 端校验共用同一套规则。
 * 拒绝原因返回稳定代号，客户端负责把代号映射为提示文案（i18n）。
 */
import type { EffectivePort, EffectivePorts } from './ports';
import type { Wire, WireKind } from './wires';

export type ConnectRejection =
  | 'ok'
  | 'self-loop'
  | 'no-source-port'
  | 'no-target-port'
  | 'port-hidden'
  | 'pulse-to-level'
  | 'duplicate'
  | 'input-occupied';

export interface ConnectAttempt {
  kind: WireKind;
  from: string;
  to: string;
  fromPort?: string;
  toPort?: string;
}

function pickPort(ports: EffectivePort[], kind: WireKind, id?: string): EffectivePort | null {
  if (id) return ports.find((p) => p.id === id) || null;
  // 默认选择只落在可见口（隐藏口不收发；显式连隐藏口由 port-hidden 分支提示）
  return ports.find((p) => (p.kind === kind || p.kind === 'any') && p.visible) || null;
}

export function canConnect(params: {
  srcPorts: EffectivePorts;
  dstPorts: EffectivePorts;
  wires: Wire[];
  attempt: ConnectAttempt;
}): ConnectRejection {
  const { srcPorts, dstPorts, wires, attempt } = params;
  const { kind, from, to, fromPort, toPort } = attempt;

  if (from === to) return 'self-loop';

  const outlet = pickPort(srcPorts.out, kind, fromPort);
  if (!outlet) return 'no-source-port';
  if (!outlet.visible) return 'port-hidden';

  const inlet = pickPort(dstPorts.in, kind, toPort);
  if (!inlet) return 'no-target-port';
  if (!inlet.visible) return 'port-hidden';

  // 信号承载规则：脉冲不能直接驱动电平入口（需经锁存器转换为持续电平）
  if (kind === 'signal' && inlet.carrier === 'level' && outlet.carrier === 'pulse') {
    return 'pulse-to-level';
  }

  const duplicate = wires.some(
    (w) =>
      w.kind === kind &&
      w.from === from &&
      w.to === to &&
      (fromPort ? w.fromPort === fromPort : !w.fromPort) &&
      (toPort ? w.toPort === toPort : true),
  );
  if (duplicate) return 'duplicate';

  // 单入口占用：非 multiIn 入口已被同 kind 线占据（含旧线按 kind 匹配）时拒绝
  if (!inlet.multiIn) {
    const occupied = wires.some(
      (w) =>
        w.kind === kind &&
        w.to === to &&
        (w.toPort ? w.toPort === inlet.id : w.kind === inlet.kind || inlet.kind === 'any'),
    );
    if (occupied) return 'input-occupied';
  }

  return 'ok';
}
