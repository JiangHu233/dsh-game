/**
 * 信号求值器类型：运行态（可序列化，Host 持久化）、扫描输入/输出、动作集。
 * 扫描周期语义（IEC 61131-3 / PLC）：一个周期内 读输入 → 解网络 → 写输出；
 * 脉冲 = 只亮一个周期的电平；门电路读上一周期的线电平（双缓冲，反馈环稳定）。
 */

export interface ModelSpecRef {
  provider: string;
  model: string;
}

export type RuntimeAction =
  | { type: 'activate'; buildingId: string; source: string }
  | { type: 'prompt'; sessionId: string; text: string; modelSpec?: ModelSpecRef | null; source: string }
  | { type: 'selectModel'; sessionId: string; provider: string; model: string; source: string }
  | { type: 'cancel'; sessionId: string; source: string }
  | { type: 'probe'; buildingId: string; source: string }
  | { type: 'requestSpawn'; slotId: string; parentSessionId: string; source: string };

export interface SessionView {
  id: string;
  running: boolean;
  pendingInteraction: boolean;
  /** 代理失败出口用（完成/失败口径与 shared/status.ts 一致） */
  failed?: boolean;
}

export interface ProbeResult {
  result: '可用' | '不可用';
  at: number;
}

export interface ScanInputs {
  now: number;
  /** 会话状态（键为会话 id，含建筑绑定会话） */
  sessions: Record<string, SessionView>;
  /** 文件传感器事件（Host 轮询产生，键=sensor 建筑id，本周期消费） */
  fileChanged?: Record<string, true>;
  /** 测试传感器事件 */
  testFailed?: Record<string, true>;
  /** 探测完成回填（键=probe 建筑id；求值器按 at 变化检测新结果） */
  probeResults?: Record<string, ProbeResult>;
}

export interface WirePulse {
  wireId: string;
  from: string;
  to: string;
}

export interface ScanOutput {
  /** 本周期各信号线的电平（脉冲线本周期为 true） */
  levels: Record<string, boolean>;
  /** 本周期产生的脉冲（画面行进动画用） */
  pulses: WirePulse[];
  actions: RuntimeAction[];
  /** 面向用户的提示（原 setHint 来源；页面/Host 决定如何呈现） */
  hints: string[];
  state: RuntimeState;
}

/** 可序列化运行态：Host 持久化、页面只读。 */
export interface RuntimeState {
  /** 各信号线电平（上一周期末，门电路双缓冲输入） */
  levels: Record<string, boolean>;
  /** 锁存器输出（建筑id） */
  latch: Record<string, boolean>;
  /** 计数器当前计数（建筑id） */
  counters: Record<string, number>;
  /** 延时器到期时间戳（建筑id → ts；到期后清除） */
  delayUntil: Record<string, number>;
  /** 电平边沿记忆（键=建筑id：边沿检测器/代理/会话级） */
  levelMem: Record<string, boolean>;
  /** 忙碌电平按线记忆（V7.3 扇出语义，键=wireId） */
  busyMem: Record<string, boolean>;
  /** 一次性耗尽（buildingId → 耗尽时间戳；手动复原清空） */
  exhausted: Record<string, number>;
  /** 探测结果（buildingId） */
  probe: Record<string, ProbeResult>;
  /** 切换器选中路径（buildingId） */
  switchPass: Record<string, { pass: number; at: number }>;
}

export function emptyRuntimeState(): RuntimeState {
  return {
    levels: {},
    latch: {},
    counters: {},
    delayUntil: {},
    levelMem: {},
    busyMem: {},
    exhausted: {},
    probe: {},
    switchPass: {},
  };
}

/** 会话忙碌口径（与 shared/status.ts 一致：决策中也算忙）。 */
export function sessionBusy(s: SessionView | undefined): boolean {
  return Boolean(s && (s.running || s.pendingInteraction));
}
