/**
 * 并行会话感知刷新（ADR-0043）：每 10s 后台刷新同行快照，
 * systemPrompt 分区同步读缓存注入。
 * 来源：index.js refreshAwareness(L227-298)——图推导已抽至 shared/wiring
 * （单向语义 + (peer, template) 组合去重修复），此处只保留装配与查询编排。
 */
import { basename, listSessions, peerFiles, peerIntent } from './host-queries';
import { renderTemplate } from '../../shared/template';
import {
  AWARENESS_MAX_SESSIONS,
  awarenessSessionIds,
  collectBuildingOwner,
  dedupePeerLines,
  derivePeers,
  deriveSlots,
} from '../../shared/wiring';
import { conflictLine, subagentSlotSection, AWARENESS_HEADER } from '../prompts';
import type { ColonyBucket } from '../../shared/bucket';
import type { HostContext } from '../types/dsh';
import { logInfo, logWarn, errorMessage } from '../log';

export interface AwarenessCache {
  peers: Record<string, string[]>;
  slots: Record<string, string[]>;
  lastLog: string;
}

export function createAwarenessCache(): AwarenessCache {
  return { peers: {}, slots: {}, lastLog: '' };
}

export async function refreshAwareness(
  ctx: HostContext,
  cache: AwarenessCache,
  loadSaves: () => Promise<Record<string, ColonyBucket>>,
  isDisposed: () => boolean,
): Promise<void> {
  if (isDisposed()) return;
  try {
    const saves = await loadSaves();
    const buildingOwner = collectBuildingOwner(saves);
    const wiring = derivePeers(saves, buildingOwner);
    const slotMap = deriveSlots(saves, buildingOwner);
    const ids = awarenessSessionIds(wiring, slotMap);
    const peers: Record<string, string[]> = {};
    const slots: Record<string, string[]> = {};
    if (ids.length) {
      const byId = await listSessions(ctx);
      for (const id of ids.slice(0, AWARENESS_MAX_SESSIONS)) {
        const ownFiles = await peerFiles(ctx, id);
        const lines: string[] = [];
        // 按 (peer, template) 组合去重（🟡 修复：旧双数组判重漏渲染部分组合）
        const linesToRender = dedupePeerLines(wiring.map[id]);
        for (const pw of linesToRender) {
          const s = byId.get(pw.peer);
          const vars: Record<string, string> = {
            sessionId: pw.peer,
            status: s ? (s.running ? '运行中' : s.agentAvailable ? '空闲' : '未激活') : '离线',
            cwdName: basename(s && s.cwd) || pw.peer.slice(0, 13),
          };
          vars.intent = await peerIntent(ctx, pw.peer);
          const pf = await peerFiles(ctx, pw.peer);
          vars.files = pf.slice(0, 3).join(', ');
          let line = renderTemplate(pw.template, vars);
          const overlap = ownFiles.filter((f) => vars.files.indexOf(f) !== -1);
          if (overlap.length) line += conflictLine(overlap);
          lines.push(line);
        }
        if (lines.length) peers[id] = lines;
        if (slotMap[id] && slotMap[id].length) slots[id] = slotMap[id];
      }
    }
    cache.peers = peers;
    cache.slots = slots;
    const sig = JSON.stringify(peers);
    if (sig !== cache.lastLog) {
      cache.lastLog = sig;
      logInfo('peer awareness wired: ' + Object.keys(peers).length + ' session(s)');
    }
  } catch (error) {
    logWarn('awareness refresh failed', errorMessage(error));
  }
}
