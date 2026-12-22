/**
 * 并行会话感知的图推导（纯函数）。
 * 来源：index.js collectBuildingOwner(L109-120) / wiringPeers(L122-147) /
 * wiringSlots(L149-197)；refreshAwareness 的逐线渲染去重（L262-265）。
 *
 * 方向语义（已拍板：单向）：sessionRef 线的箭头指向方感知来源——
 * 即 w.from 建筑（来源会话）→ w.to 建筑（目标会话），感知文本注入【目标】。
 * index.js 头注释的"互相感知"是旧表述，以此处为准。
 *
 * 已修复（🟡）：逐线渲染的去重键原为 seenPeers && seenTpl 两个独立数组，
 * 会漏渲染部分 (peer, template) 组合；现按组合键去重（dedupePeerLines）。
 */
import type { ColonyBucket, PlacedBuilding } from './bucket';

/** 建筑绑定会话映射（只认会话建筑的 boundSessionId）。 */
export function collectBuildingOwner(saves: Record<string, ColonyBucket>): Record<string, string> {
  const buildingOwner: Record<string, string> = {};
  for (const key of Object.keys(saves)) {
    const bucket = saves[key] || ({} as ColonyBucket);
    for (const b of bucket.placed || []) {
      if (b && b.typeId === 'session.building' && b.boundSessionId) {
        buildingOwner[b.id] = b.boundSessionId;
      }
    }
  }
  return buildingOwner;
}

export interface PeerLine {
  peer: string;
  template: string | null;
}

export interface WiringPeers {
  /** sessionId → 感知行列表（目标会话收到的文本） */
  map: Record<string, PeerLine[]>;
  /** 关闭感知的会话 id 集合（config.awareness === false 的建筑绑定的会话） */
  off: Record<string, true>;
}

/** sessionRef 线 → 目标会话的感知行；感知开关按建筑收集。 */
export function derivePeers(
  saves: Record<string, ColonyBucket>,
  buildingOwner: Record<string, string>,
): WiringPeers {
  const map: Record<string, PeerLine[]> = {};
  const off: Record<string, true> = {};
  for (const key of Object.keys(saves)) {
    const bucket = saves[key] || ({} as ColonyBucket);
    for (const w of bucket.wires || []) {
      if (!w || w.kind !== 'sessionRef') continue;
      const a = buildingOwner[w.from];
      const b = buildingOwner[w.to];
      if (!a || !b || a === b) continue;
      const target = (map[b] = map[b] || []);
      target.push({ peer: a, template: (w as { template?: string }).template || null });
    }
    for (const b of bucket.placed || []) {
      if (
        b &&
        b.typeId === 'session.building' &&
        b.boundSessionId &&
        b.config &&
        (b.config as { awareness?: unknown }).awareness === false
      ) {
        off[b.boundSessionId] = true;
      }
    }
  }
  return { map, off };
}

/** 逐线渲染去重：同一 (peer, template) 组合只渲染一行（修复旧的双数组去重遗漏）。 */
export function dedupePeerLines(lines: PeerLine[]): PeerLine[] {
  const seen = new Set<string>();
  const out: PeerLine[] = [];
  for (const line of lines) {
    const key = line.peer + '\u0000' + (line.template || '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}

export interface SlotLineInfo {
  model: string | undefined;
  prompt: string | undefined;
}

/**
 * 子代理槽接线推导：每个会话可用的槽位清单。
 * 优先级（现行）：线覆盖（prompt/model 线直连槽位）> 槽位自身配置。
 * 文案格式沿用 index.js L191-193（外部可见的系统提示契约）。
 */
export function deriveSlots(
  saves: Record<string, ColonyBucket>,
  buildingOwner: Record<string, string>,
): Record<string, string[]> {
  const slotById: Record<string, PlacedBuilding> = {};
  const placedBy: Record<string, PlacedBuilding> = {};
  for (const key of Object.keys(saves)) {
    const bucket = saves[key] || ({} as ColonyBucket);
    for (const b of bucket.placed || []) {
      if (b && b.typeId === 'container.subagentSlot') slotById[b.id] = b;
      if (b) placedBy[key + ':' + b.id] = b;
    }
  }
  const lookup = (key: string, id: string): PlacedBuilding | null => placedBy[key + ':' + id] || null;

  const out: Record<string, string[]> = {};
  for (const key of Object.keys(saves)) {
    const bucket = saves[key] || ({} as ColonyBucket);
    // 每个槽位的线上覆盖：接入的 prompt/model 线优先于槽位自身配置
    const wiredPrompt: Record<string, string> = {};
    const wiredModel: Record<string, string> = {};
    for (const w of bucket.wires || []) {
      if (!w) continue;
      if (w.kind === 'prompt' && slotById[w.to]) {
        const src = lookup(key, w.from);
        const t =
          src && src.typeId === 'resource.prompt'
            ? String(((src.config || {}) as { text?: unknown }).text || '').trim()
            : '';
        if (t) wiredPrompt[w.to] = t;
      }
      if (w.kind === 'model' && slotById[w.to]) {
        const src = lookup(key, w.from);
        const m =
          src && src.typeId === 'resource.model'
            ? String(((src.config || {}) as { model?: unknown }).model || '').trim()
            : '';
        if (m) wiredModel[w.to] = m;
      }
    }
    for (const w of bucket.wires || []) {
      if (!w || w.kind !== 'subagentSlot') continue;
      const owner = buildingOwner[w.to];
      const slot = slotById[w.from];
      if (!owner || !slot) continue;
      const list = (out[owner] = out[owner] || []);
      const cfg = (slot.config || {}) as { model?: unknown; prompt?: unknown };
      const model = wiredModel[slot.id] || cfg.model;
      const prompt = wiredPrompt[slot.id] || cfg.prompt;
      let line = '槽 ' + (list.length + 1) + ': ' + (model ? '模型=' + model : '模型=继承当前选择');
      if (prompt) {
        line += ' · 附加指令: ' + String(prompt).replace(/\s+/g, ' ').trim().slice(0, 100);
      }
      list.push(line);
    }
  }
  return out;
}

/** 感知刷新的会话上限（超出静默跳过并留待日志）。 */
export const AWARENESS_MAX_SESSIONS = 12;

/** 哪些会话需要感知文本：有 peers 或 slots，且未关闭感知。 */
export function awarenessSessionIds(
  wiring: WiringPeers,
  slotMap: Record<string, string[]>,
): string[] {
  return Object.keys(wiring.map).filter((id) => {
    if (wiring.off[id]) return false;
    return wiring.map[id].length > 0 || (slotMap[id] && slotMap[id].length > 0);
  });
}
