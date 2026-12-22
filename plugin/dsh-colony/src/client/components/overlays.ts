// @ts-nocheck
// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。
/** HUD / 警报 / 存档页 / 会话概览（V7.1 L2630-2779 原样移植；死代码 QuickMenu/sessionCard 不移植）。 */
import React from 'react';
const h = React.createElement;
import { styles } from '../styles/styles';
import { pendingKindLabel, snippet, sessionsInColony, workspaceKey, useClock, statusBadge } from '../game/helpers';
import { WIRE_KINDS } from '../game/registry-glue';
import { tr } from '../i18n/dict';
    function HudOverlay(props) {
      const now = useClock();
      const c = props.counts;
      function two(n) { return (n < 10 ? '0' : '') + n; }
      const timeText = two(now.getHours()) + ':' + two(now.getMinutes());
      const secsText = two(now.getSeconds());
      const unfinished = Math.max(0, c.sessions - c.done - c.failed);
      function statRow(icon, color, num, label) {
        return h('div', { style: styles.statRow },
          h('span', { style: color ? [styles.statIcon, { color: color }] : styles.statIcon }, icon),
          h('span', { style: styles.statNum }, String(num)),
          h('span', { style: styles.statLabel }, label),
        );
      }
      return h('div', { style: styles.hudFlex },
        h('div', { style: styles.planetCol },
          h('div', { style: styles.planet },
            h('div', { style: styles.planetTime }, timeText),
            h('div', { style: styles.planetSecs }, secsText),
          ),
          h('div', { style: styles.planetName }, props.colonyName || '殖民地'),
        ),
        h('div', { style: styles.statCols },
          h('div', { style: styles.statCol },
            h('div', { style: styles.statHead }, '会话'),
            statRow('▶', 'var(--dsw-alias-brand-primary)', c.running, tr('hud.running', '运行中')),
            statRow('✅', 'var(--dsw-alias-state-success-primary)', c.done, tr('hud.done', '已完成')),
          ),
          h('div', { style: styles.statCol },
            h('div', { style: styles.statHead }, 'token'),
            statRow('📈', 'var(--dsw-alias-brand-primary)',
              props.token && props.token.turns
                ? props.token.turns + ' 轮 ' + props.token.steps + ' 步'
                : '—',
              props.token && props.token.totalText ? props.token.totalText + ' tok' : '总量统计中'),
            statRow('◆', null,
              props.token && props.token.cacheHit !== null
                ? props.token.cacheHit + '%'
                : '—',
              props.token && props.token.cacheHit !== null
                ? '缓存命中'
                : '缓存统计中'),
          ),
          h('div', { style: styles.statCol },
            h('div', { style: styles.statHead }, 'credits'),
            statRow('💰', null, props.credits || '—', '账户余额'),
            statRow('⚡', 'var(--dsw-alias-brand-primary)',
              props.token && props.token.tokPerSec ? props.token.tokPerSec + ' tok/s' : '—',
              '解码速度'),
          ),
        ),
      );
    }

    function AlertsOverlay(props) {
      if (!props.items.length) return null;
      return h('div', { style: styles.alertList },
        props.items.map(function (item) {
          const isPending = item.kind === 'pending';
          return h('div', {
            key: item.row.id + ':' + item.kind,
            style: styles.alertRow,
            onClick: function () { props.onFocus(item.row); },
            title: '点击定位到建筑',
          },
            h('span', {
              style: {
                color: isPending
                  ? 'var(--dsw-alias-state-warn-primary)'
                  : 'var(--dsw-alias-state-error-primary)',
              },
            }, isPending ? '🚨' : '⚠'),
            h('span', { style: styles.alertRowText },
              (isPending ? '待决策：' : '异常终止：') + (item.row.title || '(未命名会话)')),
          );
        }),
      );
    }

    /* ---------- saves screen ---------- */

    function SavesScreen(props) {
      return h('div', { style: styles.savesWrap },
        h('div', { style: styles.savesTitle }, '🗂 存档'),
        h('div', { style: styles.savesHint },
          '每个工作区是一份殖民地存档——点进去管理它的殖民地。'),
        h('div', { style: styles.savesGrid },
          props.colonies.length === 0
            ? h('div', { style: styles.islandHint }, '（还没有工作区）')
            : props.colonies.map(function (ws, index) {
                const count = props.rows.filter(function (r) {
                  return sessionsInColony(r, ws.path);
                }).length;
                const key = workspaceKey(ws, index);
                return h('div', {
                  key: key,
                  style: styles.saveCard,
                  onClick: function () { props.onEnter(ws, key); },
                },
                  h('div', { style: styles.saveCardIcon }, '🪐'),
                  h('div', { style: styles.sessionTitle }, ws.title || ws.name || ('存档 ' + (index + 1))),
                  h('div', { style: styles.sessionMeta }, ws.path || ''),
                  h('div', { style: styles.sessionMeta }, '💬 ' + count + ' · 点击进入殖民地 →'),
                  h('button', {
                    style: [styles.buildBtn, { marginTop: 6, fontSize: 11 }],
                    onClick: function (event) {
                      event.stopPropagation();
                      if (props.onSyncDisk) props.onSyncDisk(ws, key);
                    },
                  }, '🔄 同步磁盘'),
                );
              }),
        h('details', { style: styles.rawDetails },
          h('summary', { style: styles.rawSummary }, '原始工作区条目（调试）'),
          h('pre', { style: styles.rawPre },
            'items[0]: ' + snippet(props.colonies.length ? props.colonies[0] : null, 600)),
        ),
        ),
      );
    }

    /* ---------- top-right translucent session overlay ---------- */

    function SessionOverlay(props) {
      if (!props.visible) return null;
      return h('div', { style: styles.sessionOverlay },
        h('div', { style: styles.islandTitle }, '📋 本殖民地会话 ' + props.rows.length),
        props.rows.length === 0
          ? h('div', { style: styles.islandHint }, '（本存档暂无会话）')
          : props.rows.slice(0, 40).map(function (row) {
              const badge = statusBadge(row);
              const selected = props.selectedId === row.id;
              return h('div', {
                key: row.id,
                style: selected ? [styles.overlayRow, styles.overlayRowActive] : styles.overlayRow,
                onClick: function () { props.onPick(row); },
                title: '点击定位到建筑',
              },
                h('span', { style: { color: badge[1], marginRight: 6, fontSize: 11 } }, '●'),
                h('span', { style: styles.overlayRowText }, row.title || '(未命名会话)'),
                row.runningSubagentCount > 0
                  ? h('span', { style: styles.overlayMeta }, ' 🤖×' + row.runningSubagentCount)
                  : null,
              );
            }),
        h('div', { style: styles.overlayDivider }),
        Object.keys(WIRE_KINDS).map(function (kind) {
          const n = props.wires.filter(function (w) { return w.kind === kind; }).length;
          const def = WIRE_KINDS[kind];
          return h('div', { key: kind, style: styles.overlayMeta },
            h('span', { style: { color: def.color, marginRight: 6 } }, '⬤'),
            def.label + ' × ' + n,
          );
        }),
        props.hint ? h('div', { style: styles.hintToast }, props.hint) : null,
      );
    }
export { HudOverlay, AlertsOverlay, SavesScreen, SessionOverlay };

