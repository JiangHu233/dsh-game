/**
 * 会话状态口径（显式状态模型）。
 * 来源：client.js sessionRowsOf(L316-330) / pendingKindLabel(L333-338) /
 * refineSessionRows(L346-381)（V7.1 会话探测）/ statusColor(L390-397)。
 *
 * 口径红线（测试钉住）：
 *  - completed = 完成未读（status.completionUnread），不是“已跑完”；
 *  - 忙碌 = running || pendingInteraction（决策中也算忙）；
 *  - 子代理会话（origin==='subagent'）不进网格统计，由槽位建筑代表。
 */
import type { PlacedBuilding } from './bucket';

export interface SessionRowBase {
  id: string;
  running?: boolean;
  title?: string;
  cwd?: string;
  updatedAt?: number;
  blank?: boolean;
  archived?: boolean;
  origin?: string;
}

export interface SessionStatusEntry {
  running?: boolean;
  pendingInteraction?: { kind?: string } | null;
  completionUnread?: boolean;
  completionFailed?: boolean;
}

export interface ProjectionValues {
  subagentCatalog?: { id: string; mode?: string }[] | null;
}

export interface SessionStateView {
  byId?: Record<string, SessionRowBase>;
  projectionsBySession?: Record<string, { values?: ProjectionValues } | null>;
}

export interface StatusMapView {
  get(id: string): SessionStatusEntry | null | undefined;
}

export interface RefinedSessionRow extends SessionRowBase {
  running: boolean;
  pendingInteraction: boolean;
  pendingKind: string | null;
  completed: boolean;
  failed: boolean;
  runningSubagentCount: number;
}

/** useSessions 快照 → 网格行（过滤 blank/归档/子代理，按更新时间降序）。 */
export function sessionRowsOf(snap: unknown): SessionRowBase[] {
  const byId = snap && typeof snap === 'object' ? (snap as { byId?: Record<string, SessionRowBase> }).byId : undefined;
  if (byId) {
    const rows = Object.keys(byId)
      .map((id) => byId[id])
      .filter(
        (row) =>
          row &&
          !row.blank &&
          !row.archived &&
          // 子代理会话由网格上的槽位建筑代表，不重复出现在网格统计里
          row.origin !== 'subagent',
      );
    rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return rows;
  }
  if (Array.isArray(snap)) return snap as SessionRowBase[];
  return [];
}

/** 决策种类 → 徽标文案（pendingInteraction.kind；未识别种类回落「待决策」）。 */
export function pendingKindLabel(kind: string | null | undefined): string {
  if (kind === 'approval') return '待审批';
  if (kind === 'plan-review') return '待审计划';
  if (kind === 'question') return '待回答';
  return '待决策';
}

/**
 * 细化会话探测（V7.1）：并入 useSessionStatus 快照与子代理投影。
 * statusMap 不可用时保持旧行为，仅补子代理数。
 */
export function refineSessionRows(
  baseRows: SessionRowBase[],
  sessionState: SessionStateView | null | undefined,
  statusMap: StatusMapView | null | undefined,
): RefinedSessionRow[] {
  const byId = (sessionState && sessionState.byId) || {};
  const projections = (sessionState && sessionState.projectionsBySession) || {};
  const statusOf = (id: string): SessionStatusEntry | null | undefined => {
    try {
      return statusMap && typeof statusMap.get === 'function' ? statusMap.get(id) : null;
    } catch {
      return null;
    }
  };
  return (baseRows || []).map((row) => {
    const status = statusOf(row.id);
    const pending = status && status.pendingInteraction;
    const kind = pending && pending.kind ? String(pending.kind) : null;
    const projRow = projections[row.id];
    const catalog = projRow && projRow.values ? projRow.values.subagentCatalog : null;
    let subagents = 0;
    if (Array.isArray(catalog)) {
      catalog.forEach((child) => {
        if (!child || child.mode === 'external') return;
        const childStatus = statusOf(child.id);
        const childRow = byId[child.id];
        const childRunning =
          childStatus && childStatus.running !== undefined
            ? childStatus.running
            : childRow
              ? childRow.running
              : undefined;
        if (childRunning === true) subagents += 1;
      });
    }
    return {
      ...row,
      pendingInteraction: Boolean(kind),
      pendingKind: kind,
      running: status && status.running !== undefined ? status.running : Boolean(row.running),
      completed: Boolean(status && status.completionUnread),
      failed: Boolean(status && status.completionFailed),
      runningSubagentCount: subagents,
    };
  });
}

/** 忙碌 = 运行中或陷入决策（传感器/信号电平/画布描边统一消费）。 */
export function isBusy(row: { running?: boolean; pendingInteraction?: boolean } | null | undefined): boolean {
  return Boolean(row && (row.running || row.pendingInteraction));
}

/** 状态描边色（决策琥珀 > 运行蓝 > 异常红 > 完成绿 > 空闲灰）。 */
export function statusColor(row: RefinedSessionRow | null | undefined): string {
  if (!row) return '#8a93a5';
  if (row.pendingInteraction) return '#e0a63c';
  if (row.running) return '#4f9cf0';
  if (row.failed) return '#e05555';
  if (row.completed) return '#4fc47a';
  return '#5b6b7f';
}

/** 会话行是否属于某工作区（cwd 前缀匹配，兼容路径分隔符）。 */
export function sessionsInColony(row: { cwd?: string }, path?: string | null): boolean {
  if (!path || !row.cwd) return false;
  return row.cwd === path || row.cwd.indexOf(path + '\\') === 0 || row.cwd.indexOf(path + '/') === 0;
}

/** 传感器的观察目标解析：优先绑定会话，否则取接入的 sessionRef 来源建筑认领的会话。 */
export function resolveObservedSessionId(
  sensorRaw: PlacedBuilding,
  wires: { kind: string; to: string; from: string }[],
  placedById: Record<string, PlacedBuilding>,
): string | null {
  if (sensorRaw.boundSessionId) return sensorRaw.boundSessionId;
  const refWire = wires.find((w) => w.kind === 'sessionRef' && w.to === sensorRaw.id);
  if (!refWire) return null;
  const src = placedById[refWire.from];
  return (src && src.boundSessionId) || null;
}
