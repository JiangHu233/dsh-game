// @ts-nocheck
// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。
/** 页面辅助件（V7.1 L288-478 原样移植；与 shared 重叠的工具后续逐步收敛）。 */
import React from 'react';
const h = React.createElement;
import { BUILDINGS, defOf } from '../../shared/definitions/buildings';
import { REGISTRY } from './registry-glue';
import type { ColonyBucket } from '../../shared/bucket';
    /* ---------- shared helpers ---------- */

    function useClock() {
      const [now, setNow] = React.useState(() => new Date());
      React.useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 1000);
        return () => clearInterval(timer);
      }, []);
      return now;
    }

    function asArray(value) {
      if (Array.isArray(value)) return value;
      if (value && Array.isArray(value.items)) return value.items;
      return null;
    }

    function workspaceKey(ws, index) {
      return (ws && (ws.id || ws.workspaceId)) || 'ws-' + (index === undefined ? 'x' : index);
    }

    function snippet(value, limit) {
      let text;
      try { text = JSON.stringify(value); } catch (error) { text = String(value); }
      if (!text) text = String(value);
      return text.length > (limit || 600) ? text.slice(0, limit || 600) + '…' : text;
    }

    function sessionRowsOf(snap) {
      if (snap && snap.byId) {
        const rows = Object.keys(snap.byId)
          .map(function (id) { return snap.byId[id]; })
          .filter(function (row) {
            return row && !row.blank && !row.archived
              // 子代理会话由网格上的槽位建筑代表，不重复出现在网格统计里
              && row.origin !== 'subagent';
          });
        rows.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
        return rows;
      }
      if (Array.isArray(snap)) return snap;
      return [];
    }

    /** 决策种类 → 徽标文案（pendingInteraction.kind；未识别种类回落「待决策」） */
    function pendingKindLabel(kind) {
      if (kind === 'approval') return '待审批';
      if (kind === 'plan-review') return '待审计划';
      if (kind === 'question') return '待回答';
      return '待决策';
    }

    /**
     * 细化会话探测（V7.1）：把 useSessionStatus 快照（SessionStatusSnapshot：
     * running / pendingInteraction{kind} / completionUnread / completionFailed）与
     * projectionsBySession[id].values.subagentCatalog（子代理运行数）并入会话行。
     * statusMap 为 null（hook 不可用）时保持旧行为，仅补子代理数。
     */
    function refineSessionRows(baseRows, sessionState, statusMap) {
      const byId = (sessionState && sessionState.byId) || {};
      const projections = (sessionState && sessionState.projectionsBySession) || {};
      const statusOf = function (id) {
        try {
          return statusMap && typeof statusMap.get === 'function' ? statusMap.get(id) : null;
        } catch (error) { return null; }
      };
      return (baseRows || []).map(function (row) {
        const status = statusOf(row.id);
        const pending = status && status.pendingInteraction;
        const kind = pending && pending.kind ? String(pending.kind) : null;
        const projRow = projections[row.id];
        const catalog = projRow && projRow.values ? projRow.values.subagentCatalog : null;
        let subagents = 0;
        if (Array.isArray(catalog)) {
          catalog.forEach(function (child) {
            if (!child || child.mode === 'external') return;
            const childStatus = statusOf(child.id);
            const childRow = byId[child.id];
            const childRunning = childStatus && childStatus.running !== undefined
              ? childStatus.running
              : (childRow ? childRow.running : undefined);
            if (childRunning === true) subagents += 1;
          });
        }
        return Object.assign({}, row, {
          pendingInteraction: Boolean(kind),
          pendingKind: kind,
          running: status && status.running !== undefined ? status.running : Boolean(row.running),
          completed: Boolean(status && status.completionUnread),
          failed: Boolean(status && status.completionFailed),
          runningSubagentCount: subagents,
        });
      });
    }

    function sessionsInColony(row, path) {
      if (!path || !row.cwd) return false;
      return row.cwd === path ||
        row.cwd.indexOf(path + '\\') === 0 ||
        row.cwd.indexOf(path + '/') === 0;
    }

    function statusColor(row) {
      if (!row) return '#8a93a5';
      if (row.pendingInteraction) return '#e0a63c';
      if (row.running) return '#4f9cf0';
      if (row.failed) return '#e05555';
      if (row.completed) return '#4fc47a';
      return '#5b6b7f';
    }

    function statusBadge(row) {
      if (row.pendingInteraction) return ['🚨 ' + pendingKindLabel(row.pendingKind), 'var(--dsw-alias-state-warn-primary)'];
      if (row.running) return ['▶ 运行中', 'var(--dsw-alias-brand-primary)'];
      if (row.failed) return ['⚠ 异常终止', 'var(--dsw-alias-state-error-primary)'];
      if (row.completed) return ['✅ 完成未读', 'var(--dsw-alias-state-success-primary)'];
      return ['● 空闲', 'var(--dsw-alias-state-idle-primary)'];
    }

    /** 紧凑 token 计数显示：191M / 578.3k / 942 */
    function formatTokenCount(n) {
      if (n < 1000) return String(n);
      if (n < 1000000) {
        const v = n / 1000;
        return (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10) + 'k';
      }
      const m = n / 1000000;
      return (m >= 100 ? Math.round(m) : Math.round(m * 10) / 10) + 'M';
    }

    function ColonyIcon(props) {
      const size = (props && props.size) || 16;
      return h('svg', {
        viewBox: '0 0 36 36', width: size, height: size, 'aria-hidden': true,
        style: { display: 'block' },
      },
        h('circle', { cx: 18, cy: 21, r: 12, fill: '#4a7196' }),
        h('path', { d: 'M7 23h22', stroke: '#2b4a66', strokeWidth: 2, strokeLinecap: 'round' }),
        h('path', { d: 'M12 13a6 6 0 0 1 12 0', fill: 'none', stroke: '#d7e3ee', strokeWidth: 2.5, strokeLinecap: 'round' }),
        h('path', { d: 'M12 13h12', stroke: '#d7e3ee', strokeWidth: 2.5, strokeLinecap: 'round' }),
      );
    }

    /* ---------- layout (single colony) ---------- */

    // 建筑身份模型（V6.7）：placed 建筑是网格上唯一的建筑表示，身份（placed id）终身不变。
    // DSH 已有会话不再自动生成建筑；「启动」由建筑自己创建会话并认领（boundSessionId）。
    // 位置 / 连线 / 配置全部挂在建筑 id 上，因此绑定与删除都不会掉线或搬家。
    function computeLayout(colony, colonyKey, rows, placed, overrides, contextBySession, childStatusById) {
      const out = [];
      const ov = overrides || {};
      if (colony) {
        const key = 'colony:' + (colonyKey || 'unknown');
        const pos = ov[key] || { x: 0, y: 0 };
        out.push({
          id: key, kind: 'colony',
          x: pos.x, y: pos.y, w: 3, h: 3,
          title: (colony.title || colony.name || '殖民地'),
          emoji: '🪐',
          color: '#6fa3d8', fillTop: '#1d3f63', fill: '#16324f',
        });
      }
      (placed || []).forEach(function (b) {
        const def = REGISTRY.types[b.typeId] || REGISTRY.types['session.building'];
        const bound = b.boundSessionId
          ? (rows.find(function (r) { return r.id === b.boundSessionId; }) || null)
          : null;
        const ctxPct = b.boundSessionId && contextBySession && contextBySession[b.boundSessionId] != null
          ? contextBySession[b.boundSessionId]
          : null;
        out.push({
          id: b.id, kind: 'placed', typeId: b.typeId,
          x: b.x, y: b.y, w: b.w || def.w, h: b.h || def.h,
          title: bound ? (bound.title || '(未命名会话)') : (def.label),
          emoji: def.emoji,
          color: bound ? statusColor(bound) : def.color,
          fillTop: bound ? '#152a3d' : def.fillTop,
          fill: bound ? '#10202f' : def.fill,
          row: bound || null,
          unbound: !bound,
          ctxPct: ctxPct,
          config: b.config || {},
          childRunning: b.typeId === 'container.subagentSlot' && b.config && b.config.childId
            && childStatusById && childStatusById[b.config.childId]
            ? childStatusById[b.config.childId].running
            : null,
          childId: b.typeId === 'container.subagentSlot' && b.config ? (b.config.childId || null) : null,
        });
      });
      return out;
    }

export { useClock, asArray, snippet, workspaceKey, sessionRowsOf, pendingKindLabel, refineSessionRows, sessionsInColony, statusColor, statusBadge, formatTokenCount, ColonyIcon, computeLayout };
export function defOfBuilding(b: { kind?: string; typeId?: string } | null | undefined) {
  if (!b) return null;
  if (b.kind === 'session') return BUILDINGS['session.building'];
  if (b.kind === 'colony') return null;
  return defOf(b.typeId);
}
