/**
 * 子代理槽认领算法（纯函数）。
 * 来源：client.js 槽位认领 effect(L3148-3197)。
 *
 * 已修复（🟡）：原实现按连线序遍历时未把本轮已分配的子代理记入 claimed，
 * 同一父会话接两个空闲槽时，两个槽会认领同一个子代理。
 * 现以 taken 集合在分配过程中即时去重。
 */
import type { PlacedBuilding } from './bucket';
import type { Wire } from './definitions/wires';

export interface ChildSummary {
  sessionId: string;
  running: boolean;
  updatedAt?: number;
}

export interface ClaimInput {
  /** 父会话 id → 子代理清单（来自会话清单轮询） */
  childrenIdx: Record<string, ChildSummary[]>;
  placed: PlacedBuilding[];
  wires: Wire[];
}

export interface ClaimChange {
  slotId: string;
  childId?: string;
}

export interface ClaimResult {
  changes: ClaimChange[];
}

/** 计算本轮认领变更：释放消失的子代理 + 把新子代理分配给空闲槽位。 */
export function assignSlotClaims(input: ClaimInput): ClaimResult {
  const { childrenIdx, placed, wires } = input;

  // 已认领：childId → slotId
  const claimedByChild: Record<string, string> = {};
  const slotById: Record<string, PlacedBuilding> = {};
  for (const b of placed || []) {
    if (b.typeId === 'container.subagentSlot') {
      slotById[b.id] = b;
      const cfg = (b.config || {}) as { childId?: unknown };
      if (cfg.childId) claimedByChild[String(cfg.childId)] = b.id;
    }
  }

  const allChildIds: Record<string, true> = {};
  for (const pid of Object.keys(childrenIdx)) {
    for (const c of childrenIdx[pid] || []) allChildIds[c.sessionId] = true;
  }

  // 释放已消失的子代理认领
  const changes: ClaimChange[] = [];
  const released = new Set<string>();
  for (const b of placed || []) {
    if (b.typeId !== 'container.subagentSlot') continue;
    const cfg = (b.config || {}) as { childId?: unknown };
    if (cfg.childId && !allChildIds[String(cfg.childId)]) {
      changes.push({ slotId: b.id });
      released.add(b.id);
    }
  }

  // 分配：每个父会话的新子代理 → 该会话接入的未认领槽位（按连线顺序）
  const taken = new Set<string>(); // 本轮已分配的子代理（修复双槽认领同一子代理）
  const seenSlot = new Set<string>();
  for (const w of wires || []) {
    if (w.kind !== 'subagentSlot') continue;
    const slotB = slotById[w.from];
    if (!slotB || seenSlot.has(slotB.id) || released.has(slotB.id)) continue;
    const cfg = (slotB.config || {}) as { childId?: unknown };
    if (cfg.childId) continue; // 已有认领
    const toB = placed.find((b) => b.id === w.to);
    if (!toB || toB.typeId !== 'session.building' || !toB.boundSessionId) continue;
    const parent = toB.boundSessionId;
    const kids = (childrenIdx[parent] || []).filter(
      (c) => !claimedByChild[c.sessionId] && !taken.has(c.sessionId),
    );
    if (!kids.length) continue;
    taken.add(kids[0].sessionId);
    seenSlot.add(slotB.id);
    changes.push({ slotId: slotB.id, childId: kids[0].sessionId });
  }
  return { changes };
}
