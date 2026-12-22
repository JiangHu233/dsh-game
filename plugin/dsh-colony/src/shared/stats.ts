/**
 * token 统计聚合与速率（纯函数）。
 * 来源：client.js HUD token 聚合(L3334-3427) / formatTokenCount(L408-416) /
 * 速率 EMA(L4588-4609)。
 */
import type { ProjectionValues } from './status';

export interface SessionStatsValues {
  turns?: number;
  steps?: number;
  decodeMs?: number;
  decodeTokens?: number;
}

export interface TokenUsageValues {
  uncachedInputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

export interface ContextPressureValues {
  projectedTokens?: number;
  contextWindow?: number;
}

export interface ProjectionRow {
  id: string;
  values: {
    sessionStats?: SessionStatsValues;
    tokenUsage?: TokenUsageValues;
    contextPressure?: ContextPressureValues;
  };
}

export interface PerSessionStats {
  turns: number;
  steps: number;
  tokPerSec: number | null;
  totalText: string;
  cacheHit: number | null;
  ctxPct: number | null;
}

export interface TokenStats {
  turns: number;
  steps: number;
  tokPerSec: number | null;
  totalText: string;
  cacheHit: number | null;
  contextPct: number | null;
  contextBySession: Record<string, number>;
  perSession: Record<string, PerSessionStats>;
  sum: number;
}

/** 紧凑 token 计数显示：191M / 578.3k / 942。 */
export function formatTokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1000000) {
    const v = n / 1000;
    return (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10) + 'k';
  }
  const m = n / 1000000;
  return (m >= 100 ? Math.round(m) : Math.round(m * 10) / 10) + 'M';
}

/** 聚合全部认领会话的投影（全量日志折叠，不受分页影响）。 */
export function aggregateTokenStats(rows: ProjectionRow[]): TokenStats {
  let turns = 0;
  let steps = 0;
  let decodeMs = 0;
  let decodeTokens = 0;
  let uncached = 0;
  let out = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let contextPct: number | null = null;
  const contextBySession: Record<string, number> = {};
  const perSession: Record<string, PerSessionStats> = {};

  for (const item of rows) {
    const values = item.values;
    const st = values.sessionStats;
    if (st) {
      turns += st.turns || 0;
      steps += st.steps || 0;
      decodeMs += st.decodeMs || 0;
      decodeTokens += st.decodeTokens || 0;
    }
    const tu = values.tokenUsage;
    let billedS = 0;
    let totalS = 0;
    if (tu) {
      uncached += tu.uncachedInputTokens || 0;
      out += tu.outputTokens || 0;
      cacheRead += tu.cacheReadTokens || 0;
      cacheWrite += tu.cacheWriteTokens || 0;
      billedS = (tu.uncachedInputTokens || 0) + (tu.cacheReadTokens || 0) + (tu.cacheWriteTokens || 0);
      totalS = billedS + (tu.outputTokens || 0);
    }
    const tpsS =
      st && typeof st.decodeMs === 'number' && st.decodeMs > 0
        ? Math.round((st.decodeTokens || 0) / (st.decodeMs / 1000))
        : null;
    let ctxS: number | null = null;
    const cp = values.contextPressure;
    if (cp && typeof cp.projectedTokens === 'number' && typeof cp.contextWindow === 'number' && cp.contextWindow > 0) {
      ctxS = Math.min(100, Math.round((cp.projectedTokens / cp.contextWindow) * 100));
      contextBySession[item.id] = ctxS;
      if (contextPct === null || ctxS > contextPct) contextPct = ctxS;
    }
    perSession[item.id] = {
      turns: st ? st.turns || 0 : 0,
      steps: st ? st.steps || 0 : 0,
      tokPerSec: tpsS,
      totalText: formatTokenCount(totalS),
      cacheHit: tu && billedS > 0 ? Math.round((tu.cacheReadTokens || 0) / billedS * 100) : null,
      ctxPct: ctxS,
    };
  }

  const billed = uncached + cacheRead + cacheWrite;
  const total = billed + out;
  const tokPerSec = decodeMs > 0 ? Math.round(decodeTokens / (decodeMs / 1000)) : null;
  const cacheHit = billed > 0 ? Math.round(cacheRead / billed * 100) : null;
  return {
    turns,
    steps,
    tokPerSec,
    totalText: formatTokenCount(total),
    cacheHit,
    contextPct,
    contextBySession,
    perSession,
    sum: total,
  };
}

export interface TokenRateState {
  lastSum: number | null;
  lastTs: number;
  rate: number | null;
}

/** 速率 EMA 平滑一步（α=0.5）；sum 未就绪（null）时原样返回。 */
export function stepTokenRate(prev: TokenRateState, sum: number | null, now: number): TokenRateState {
  if (sum === null) return prev;
  const next: TokenRateState = { lastSum: sum, lastTs: now, rate: prev.rate };
  if (prev.lastSum !== null && now > prev.lastTs) {
    const perMin = (sum - prev.lastSum) / ((now - prev.lastTs) / 60000);
    next.rate = prev.rate === null ? perMin : prev.rate * 0.5 + perMin * 0.5;
  }
  return next;
}

/** 速率 → 展示（取整 + 趋势箭头；负值视为 0）。 */
export function tokenRateDisplay(rate: number | null): { rate: number | null; tri: string } {
  if (rate === null) return { rate: null, tri: '' };
  const r = Math.max(0, Math.round(rate));
  const tri = r <= 0 ? '' : r < 500 ? '▼' : r < 2000 ? '▼▼' : '▼▼▼';
  return { rate: r, tri };
}
