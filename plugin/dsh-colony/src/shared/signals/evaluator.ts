/**
 * 信号求值器：扫描周期模型下的纯函数求值。
 *   scan(场景, 上一运行态, 本周期输入) → {电平, 脉冲, 动作, 提示, 新运行态}
 *
 * 与 V7.1 行为的对应（页面执行器迁移到 Host 后逐条保持）：
 *  - 会话源完成沿（忙碌下降沿）→ 完成信号脉冲 → 下游边沿入口激活（V7.1 细化：决策中算忙）；
 *  - 触发口电平模式（V7.3）：高=运行（上升沿激活）、低=停止（下降沿取消）；
 *  - 手动开关 ON 上升沿放电（V7.5）；
 *  - 探测：入口脉冲 → 探测动作；结果回填后按触发条件放脉冲；判定电平保持（V7.6）；
 *  - 切换器：触发脉冲按线序选路（交叉可选）；条件电平高=上口低=下口、
 *    翻转才下发（防刷屏）；首次评估只记录不下发；
 *  - 信号扇出按线记忆（V7.3：1 源 → N 下游各自独立观测边沿）；
 *  - 传感器事件由 Host 轮询喂入；延时/计数/门/锁存/边沿检测为 v2 新实现。
 *
 * 新增语义（已拍板）：一次性建筑被自动化激活后进入耗尽，自动化不再激活
 * （手动复原清空 state.exhausted）；子代理槽派生信号为脉冲口（一个脉冲请求一次）。
 *
 * 实现要点：
 *  - busyMem 记「真实电平」（忙碌/门/锁存等），永不带脉冲标记 → 完成沿不会因
 *    脉冲标记而重复触发；state.levels 记「输出电平」（脉冲线本周期为 true）。
 *  - 门电路读上一周期电平（双缓冲），反馈环单周期内稳定。
 */
import { connectedModelSpec, parseModelSpec, collectPromptTexts } from '../content';
import type { PlacedBuilding } from '../bucket';
import { defOf } from '../definitions/buildings';
import type { Wire } from '../definitions/wires';
import { resolveObservedSessionId } from '../status';
import { resolveGraph, type ResolvedSignalWire } from './resolve';
import {
  emptyRuntimeState,
  sessionBusy,
  type ModelSpecRef,
  type RuntimeAction,
  type RuntimeState,
  type ScanInputs,
  type ScanOutput,
  type WirePulse,
} from './types';

interface PulseEvent {
  wire: ResolvedSignalWire;
}

function cloneState(s: RuntimeState): RuntimeState {
  return {
    levels: { ...s.levels },
    latch: { ...s.latch },
    counters: { ...s.counters },
    delayUntil: { ...s.delayUntil },
    levelMem: { ...s.levelMem },
    busyMem: { ...s.busyMem },
    exhausted: { ...s.exhausted },
    probe: { ...s.probe },
    switchPass: { ...s.switchPass },
  };
}

function configOf(b: PlacedBuilding): Record<string, unknown> {
  return (b.config || {}) as Record<string, unknown>;
}

export function scan(
  placed: PlacedBuilding[],
  wires: Wire[],
  prevState: RuntimeState,
  inputs: ScanInputs,
): ScanOutput {
  const now = inputs.now;
  const state = cloneState(prevState);
  const actions: RuntimeAction[] = [];
  const hints: string[] = [];
  const pulses: WirePulse[] = [];

  const placedById: Record<string, PlacedBuilding> = {};
  for (const p of placed) placedById[p.id] = p;
  const wiresFrom = (id: string) => wires.filter((w) => w && w.from === id);

  const { signalWires } = resolveGraph(placed, wires);
  /** 上一周期的真实电平（无脉冲标记），本周期内只读 */
  const prevReal: Record<string, boolean> = { ...prevState.busyMem };
  /** 代理/边沿检测器的上一周期记忆（键为建筑 id） */
  const prevLevelMem: Record<string, boolean> = { ...prevState.levelMem };
  /** 本周期真实电平（脉冲源平时为低） */
  const levelOf: Record<string, boolean> = {};
  const pulseEvents: PulseEvent[] = [];
  const emitPulse = (r: ResolvedSignalWire) => {
    pulseEvents.push({ wire: r });
    pulses.push({ wireId: r.wire.id, from: r.fromId, to: r.toId });
  };

  const busyOf = (buildingId: string): boolean =>
    sessionBusy(inputs.sessions[placedById[buildingId]?.boundSessionId || '']);

  /* ---------- 0. 探测结果先入账（电平表与脉冲都依赖它） ---------- */

  for (const b of placed) {
    if (b.typeId !== 'probe.model') continue;
    const incoming = inputs.probeResults ? inputs.probeResults[b.id] : undefined;
    if (!incoming || incoming.at === (state.probe[b.id] ? state.probe[b.id].at : 0)) continue;
    state.probe[b.id] = incoming;
    const trigger = String(configOf(b).trigger || '可用时');
    const pass = trigger === '不可用时' ? incoming.result === '不可用' : incoming.result === '可用';
    if (pass) {
      for (const r of signalWires) {
        if (!r.dead && r.fromId === b.id && r.outletId === 'pulse') emitPulse(r);
      }
    }
    hints.push('🛰 探测完成：' + incoming.result);
  }

  /* ---------- 1. 电平源求值（门电路读上一周期电平：双缓冲） ---------- */

  const gateLevel = (gate: PlacedBuilding): boolean => {
    const ins = signalWires.filter((r) => r.toId === gate.id && !r.dead);
    if (gate.typeId === 'logic.and') {
      return ins.length > 0 && ins.every((r) => Boolean(prevReal[r.wire.id]));
    }
    if (gate.typeId === 'logic.or') {
      return ins.some((r) => Boolean(prevReal[r.wire.id]));
    }
    if (gate.typeId === 'logic.not') {
      return ins.length > 0 && !ins.some((r) => Boolean(prevReal[r.wire.id]));
    }
    return false;
  };

  for (const r of signalWires) {
    if (r.dead) continue;
    const src = placedById[r.fromId];
    let level: boolean | null = null; // null = 脉冲源（平时低）
    if (r.implicitBusy) {
      level = busyOf(r.fromId);
    } else if (r.sourceCarrier === 'level') {
      switch (src.typeId) {
        case 'logic.switch':
          level = Boolean(configOf(src).on);
          break;
        case 'logic.latch':
          level = Boolean(state.latch[src.id]);
          break;
        case 'probe.model':
          if (r.outletId === 'level') level = state.probe[src.id]?.result === '可用';
          break;
        case 'logic.and':
        case 'logic.or':
        case 'logic.not':
          level = gateLevel(src);
          break;
        default: {
          // 会话状态代理 runLevel：观察目标忙碌电平
          const observed = resolveObservedSessionId(src, wires, placedById);
          level = observed ? sessionBusy(inputs.sessions[observed]) : false;
        }
      }
    }
    if (level !== null) levelOf[r.wire.id] = level;
  }

  /* ---------- 2. 忙碌沿与电平上升沿 → 脉冲事件 ---------- */

  for (const r of signalWires) {
    if (r.dead) continue;
    const src = placedById[r.fromId];

    if (r.implicitBusy) {
      // 旧线兼容：会话忙碌电平。电平入口的动作在第 7 步；边沿入口只认完成沿
      const busy = Boolean(levelOf[r.wire.id]);
      const prev = Boolean(prevReal[r.wire.id]);
      state.busyMem[r.wire.id] = busy;
      if (r.inletCarrier !== 'level' && prev && !busy) emitPulse(r);
      continue;
    }
    if (src.typeId === 'session.building' && r.sourceCarrier === 'pulse') {
      // 完成信号：忙碌下降沿（决策中算忙，V7.1 细化）
      const busy = busyOf(r.fromId);
      const prev = Boolean(prevReal[r.wire.id]);
      state.busyMem[r.wire.id] = busy;
      if (prev && !busy) emitPulse(r);
      continue;
    }
    if (src.typeId === 'sensor.session') {
      const observed = resolveObservedSessionId(src, wires, placedById);
      const sess = observed ? inputs.sessions[observed] : undefined;
      const busy = sessionBusy(sess);
      const failed = Boolean(sess && sess.failed);
      const pending = Boolean(sess && sess.pendingInteraction);
      const busyPrev = Boolean(prevLevelMem[src.id + ':busy']);
      const failedPrev = Boolean(prevLevelMem[src.id + ':failed']);
      const pendingPrev = Boolean(prevLevelMem[src.id + ':pending']);
      state.levelMem[src.id + ':busy'] = busy;
      state.levelMem[src.id + ':failed'] = failed;
      state.levelMem[src.id + ':pending'] = pending;
      if (r.outletId === 'runLevel') {
        state.busyMem[r.wire.id] = busy;
      } else if (r.outletId === 'done' && busyPrev && !busy) {
        emitPulse(r);
      } else if (r.outletId === 'failed' && !failedPrev && failed) {
        emitPulse(r);
      } else if (r.outletId === 'pending' && !pendingPrev && pending) {
        emitPulse(r);
      }
      continue;
    }
    if (r.sourceCarrier === 'level') {
      // 电平源：上升沿 → 下游【边沿入口】的脉冲（开关拨 ON / 锁存器置位 / 门变高）。
      // 电平入口不走这里（第 8 步按升/降沿各自处理，避免双重消费）。
      // 上电周期不放脉冲（V7.1 同：保存为 ON 的开关启动时不触发）。
      // 探测/代理的电平出口不在此列（各有专职脉冲出口）。
      state.busyMem[r.wire.id] = Boolean(levelOf[r.wire.id]);
      const prev = Boolean(prevReal[r.wire.id]);
      const nowLevel = Boolean(levelOf[r.wire.id]);
      const isProbeLevel = src.typeId === 'probe.model' && r.outletId === 'level';
      const seen = Object.prototype.hasOwnProperty.call(prevReal, r.wire.id);
      if (seen && !prev && nowLevel && r.inletCarrier !== 'level' && !isProbeLevel) emitPulse(r);
    }
  }

  /* ---------- 3. 传感器事件（Host 轮询喂入，本周期消费） ---------- */

  for (const r of signalWires) {
    if (r.dead) continue;
    const src = placedById[r.fromId];
    if (src.typeId === 'sensor.file' && inputs.fileChanged && inputs.fileChanged[src.id]) {
      emitPulse(r);
    }
    if (src.typeId === 'sensor.test' && inputs.testFailed && inputs.testFailed[src.id]) {
      emitPulse(r);
    }
  }

  /* ---------- 4. 延时器到期 → 脉冲 ---------- */

  for (const b of placed) {
    if (b.typeId !== 'logic.delay') continue;
    const until = state.delayUntil[b.id];
    if (until !== undefined && now >= until) {
      delete state.delayUntil[b.id];
      for (const r of signalWires) {
        if (!r.dead && r.fromId === b.id) emitPulse(r);
      }
    }
  }

  /* ---------- 5. 边沿检测器：电平翻转 → 脉冲（上电周期不放脉冲） ---------- */

  for (const b of placed) {
    if (b.typeId !== 'logic.edge') continue;
    const ins = signalWires.filter((r) => r.toId === b.id && !r.dead && r.inletCarrier === 'level');
    const level = ins.some((r) => Boolean(levelOf[r.wire.id]));
    const seen = Object.prototype.hasOwnProperty.call(prevLevelMem, b.id);
    const prev = Boolean(prevLevelMem[b.id]);
    state.levelMem[b.id] = level;
    const mode = String(configOf(b).mode || '上升沿');
    const rising = seen && !prev && level;
    const falling = seen && prev && !level;
    if (
      (rising && (mode === '上升沿' || mode === '双沿')) ||
      (falling && (mode === '下降沿' || mode === '双沿'))
    ) {
      for (const r of signalWires) {
        if (!r.dead && r.fromId === b.id) emitPulse(r);
      }
    }
  }

  /* ---------- 6. 脉冲分发（可能追加脉冲：计数器达标、切换器下发标记） ---------- */

  const tryActivate = (target: PlacedBuilding, source: string) => {
    const cfg = configOf(target);
    if (String(cfg.trigger || '启动') !== '启动') {
      hints.push('🔓 信号：' + target.id + '（等待人工启动）');
      return;
    }
    if (state.exhausted[target.id]) {
      hints.push('⛔ ' + target.id + ' 已耗尽（一次性），请手动复原');
      return;
    }
    actions.push({ type: 'activate', buildingId: target.id, source });
    if (String(cfg.runMode || '多次性') === '一次性') {
      state.exhausted[target.id] = now;
    }
  };

  const dispatchContent = (sw: PlacedBuilding, pass: number, label: string) => {
    const contentWires = wires.filter((w) => w && w.to === sw.id && w.kind !== 'signal');
    if (!contentWires.length) {
      hints.push('🔀 ' + label + '：没有内容输入');
      return;
    }
    const crossed = configOf(sw).pass === '交叉' ? 1 : 0;
    const selected = pass ^ crossed;
    const pw = contentWires[Math.min(selected, contentWires.length - 1)];
    const src = pw ? placedById[pw.from] : null;
    if (!pw || !src) {
      hints.push('🔀 ' + label + '：内容源缺失');
      return;
    }
    const isModelSrc = src.typeId === 'resource.model';
    let content = '';
    if (typeof pw.text === 'string' && pw.text.trim()) {
      content = pw.text;
    } else if (isModelSrc) {
      content = String(configOf(src).model || '');
    } else if (src.typeId === 'resource.prompt') {
      content = String(configOf(src).text || '');
    } else {
      content = collectPromptTexts({ wires, placedById }, src, 0).join('\n');
    }
    if (!content) {
      hints.push('🔀 ' + label + '：放行的内容为空');
      return;
    }
    const modelSpec: ModelSpecRef | null =
      isModelSrc
        ? parseModelSpec(content)
        : parseModelSpec(String(configOf(src).model || '')) ||
          connectedModelSpec({ wires, placedById }, sw.id);
    let sent = 0;
    for (const w of wiresFrom(sw.id)) {
      const tb = placedById[w.to];
      if (!tb || tb.typeId !== 'session.building' || !tb.boundSessionId) continue;
      if (isModelSrc && modelSpec) {
        actions.push({
          type: 'selectModel',
          sessionId: tb.boundSessionId,
          provider: modelSpec.provider,
          model: modelSpec.model,
          source: sw.id,
        });
      } else if (!isModelSrc) {
        actions.push({
          type: 'prompt',
          sessionId: tb.boundSessionId,
          text: content,
          modelSpec: modelSpec || null,
          source: sw.id,
        });
      } else {
        continue;
      }
      // 下发线动画标记（内容线也走行进动画）
      pulses.push({ wireId: w.id, from: sw.id, to: w.to });
      sent += 1;
    }
    hints.push('🔀 ' + label + ' 放行第 ' + (selected + 1) + ' 路 → 下游 ' + sent + ' 个会话');
  };

  // 队列式分发：级联脉冲（计数器达标、边沿检测等）在同一扫描周期内继续分发
  // （V7.1 fireSensorSignal 的同步级联语义）
  while (pulseEvents.length) {
    const event = pulseEvents.shift()!;
    const r = event.wire;
    const dst = placedById[r.toId];
    if (!dst || !defOf(dst.typeId)) continue;
    switch (dst.typeId) {
      case 'session.building': {
        tryActivate(dst, r.fromId);
        break;
      }
      case 'probe.model': {
        actions.push({ type: 'probe', buildingId: dst.id, source: r.fromId });
        break;
      }
      case 'container.subagentSlot': {
        const slotWire = wires.find((w) => w && w.kind === 'subagentSlot' && w.from === dst.id);
        const parentB = slotWire ? placedById[slotWire.to] : null;
        if (parentB && parentB.boundSessionId) {
          actions.push({
            type: 'requestSpawn',
            slotId: dst.id,
            parentSessionId: parentB.boundSessionId,
            source: r.fromId,
          });
        } else {
          hints.push('🤖 槽位未接入已认领的会话建筑，无法请求派生');
        }
        break;
      }
      case 'logic.latch': {
        state.latch[dst.id] = r.inletId !== 'reset';
        break;
      }
      case 'logic.delay': {
        const seconds = Number(configOf(dst).seconds || 0);
        state.delayUntil[dst.id] = now + Math.max(0, seconds) * 1000;
        break;
      }
      case 'logic.counter': {
        const target = Math.max(1, Number(configOf(dst).target || 1));
        const count = (state.counters[dst.id] || 0) + 1;
        if (count >= target) {
          state.counters[dst.id] = 0;
          for (const out of signalWires) {
            if (!out.dead && out.fromId === dst.id) emitPulse(out);
          }
        } else {
          state.counters[dst.id] = count;
        }
        break;
      }
      case 'logic.switch2': {
        if (r.inletId !== 'trigger') break;
        const sigWires = signalWires.filter(
          (x) => x.toId === dst.id && x.inletId === 'trigger' && !x.dead,
        );
        let idx = sigWires.indexOf(r);
        if (idx === -1) idx = 0;
        state.switchPass[dst.id] = { pass: idx, at: now };
        dispatchContent(dst, idx, '切换器');
        break;
      }
      default:
        break; // container.config/reader 等消费脉冲但不产生动作（V7.1 同）
    }
  }

  /* ---------- 7. 电平入口：会话触发电平模式 + 切换器条件电平 ---------- */

  for (const r of signalWires) {
    if (r.dead || r.inletCarrier !== 'level') continue;
    const dst = placedById[r.toId];
    const prev = Boolean(prevReal[r.wire.id]);
    const nowLevel = Boolean(levelOf[r.wire.id]);
    if (dst.typeId === 'session.building') {
      const rise = !prev && nowLevel;
      const fall = prev && !nowLevel;
      if (rise) tryActivate(dst, r.fromId);
      if (fall && dst.boundSessionId) {
        actions.push({ type: 'cancel', sessionId: dst.boundSessionId, source: r.fromId });
      }
    }
  }

  for (const sw of placed) {
    if (sw.typeId !== 'logic.switch2') continue;
    const cond = signalWires.find(
      (r) => r.toId === sw.id && r.inletId === 'cond' && !r.dead,
    );
    if (!cond) continue;
    const high = Boolean(levelOf[cond.wire.id]);
    const selected = high ? 0 : 1;
    const prevPass = state.switchPass[sw.id];
    if (prevPass === undefined) {
      // 首次评估只记录，不下发（防冷启动刷屏）
      state.switchPass[sw.id] = { pass: selected, at: now };
      continue;
    }
    if (prevPass.pass === selected) continue;
    state.switchPass[sw.id] = { pass: selected, at: now };
    dispatchContent(sw, selected, '条件电平');
  }

  /* ---------- 8. 输出：电平表（脉冲线本周期为高） ---------- */

  const levels: Record<string, boolean> = {};
  for (const r of signalWires) {
    levels[r.wire.id] = Boolean(levelOf[r.wire.id]);
  }
  for (const e of pulses) levels[e.wireId] = true;
  state.levels = levels;

  return { levels, pulses, actions, hints, state };
}

/** 便捷封装：从空运行态开始扫描（测试/首周期用）。 */
export function scanFromEmpty(
  placed: PlacedBuilding[],
  wires: Wire[],
  inputs: ScanInputs,
): ScanOutput {
  return scan(placed, wires, emptyRuntimeState(), inputs);
}
