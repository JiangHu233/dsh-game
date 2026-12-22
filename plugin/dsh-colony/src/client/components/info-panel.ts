// @ts-nocheck
// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。
/** InfoPanel（V7.1 L2117-2611 原样移植；接口配置分区随 D2c 追加）。 */
import React from 'react';
const h = React.createElement;
import { styles } from '../styles/styles';
import { WIRE_KINDS, SESSION_CONFIG_FIELDS, CONFIG_FIELDS, defOfBuilding } from '../game/registry-glue';
import { pendingKindLabel, statusColor, statusBadge, snippet } from '../game/helpers';
    function InfoPanel(props) {
      const target = props.target;
      const [pos, setPos] = React.useState(null);
      const dragRef = React.useRef(null);
      const panelRef = React.useRef(null);
      if (!target) return null;
      function onHeaderDown(event) {
        let base = pos;
        if (!base) {
          // 默认位置是 right/bottom 锚定：必须用 offsetLeft/offsetTop（与
          // left/top 同一坐标系），getBoundingClientRect 是视口坐标、
          // 含应用侧栏宽度——直接用会导致首次拖动向右跳（历史闪框 bug）。
          const pn = panelRef.current;
          base = (pn && typeof pn.offsetLeft === 'number')
            ? { x: pn.offsetLeft, y: pn.offsetTop }
            : { x: window.innerWidth - 280, y: window.innerHeight - 260 };
        }
        dragRef.current = { startX: event.clientX, startY: event.clientY, base: base };
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      function onHeaderMove(event) {
        const d = dragRef.current;
        if (!d) return;
        setPos({
          x: Math.max(0, d.base.x + event.clientX - d.startX),
          y: Math.max(0, d.base.y + event.clientY - d.startY),
        });
      }
      function onHeaderUp() {
        dragRef.current = null;
      }
      const panelStyle = Object.assign({}, styles.infoPanel,
        target.mode === 'placed' && target.placed && target.placed.typeId === 'session.building'
          ? { width: 470, maxHeight: 480 }
          : null,
        target.mode === 'selection' ? { width: 360 } : null,
        pos
          ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' }
          : null);

      function renderField(f, val, onChange) {
        if (f.type === 'modelSelect') {
          const options = (props.modelOptions || []).slice();
          if (!options.length) {
            return h('div', { key: f.key },
              h('div', { style: styles.configLabel }, f.label + '（目录未加载，手动输入 provider/model）'),
              h('input', {
                style: styles.configInput,
                value: val || '',
                placeholder: '如 deepseek/deepseek-chat',
                onChange: function (event) { onChange(event.target.value); },
              }));
          }
          if (val && !options.some(function (o) { return o.provider + '/' + o.model === val; })) {
            options.unshift({ provider: val, model: '', label: val + '（当前）' });
          }
          return h('div', { key: f.key },
            h('div', { style: styles.configLabel }, f.label + '（目录 ' + options.length + ' 项）'),
            h('select', {
              style: styles.configInput,
              value: val || '',
              onChange: function (event) { onChange(event.target.value); },
            },
              h('option', { value: '' }, '（未设，使用默认）'),
              options.map(function (o) {
                return h('option', {
                  key: o.provider + '/' + o.model,
                  value: o.provider + '/' + o.model,
                }, o.label);
              })));
        }
        if (f.type === 'presetSelect') {
          const presets = props.presets || [];
          return h('div', { key: f.key },
            h('div', { style: styles.configLabel }, f.label + (presets.length ? '' : '（清单未加载）')),
            h('select', {
              style: styles.configInput,
              value: val || '',
              onChange: function (event) { onChange(event.target.value); },
            },
              h('option', { value: '' }, '（未设）'),
              presets.map(function (p) {
                return h('option', { key: p.id, value: p.id }, (p.name || p.id) + (p.broken ? ' ⚠' : ''));
              })),
          );
        }
        if (f.type === 'toggle') {
          return h('div', { key: f.key, style: styles.configLabel },
            h('div', null, f.label),
            h('button', {
              style: val ? [styles.buildBtn, { color: 'var(--dsw-alias-state-success-primary)' }] : styles.buildBtn,
              onClick: function () { onChange(!val); },
            }, val ? '开' : '关'));
        }
        if (f.type === 'textarea') {
          return h('div', { key: f.key },
            h('div', { style: styles.configLabel }, f.label),
            h('textarea', {
              style: [styles.configInput, { minHeight: 52 }],
              value: val || '',
              placeholder: f.placeholder || '',
              onChange: function (event) { onChange(event.target.value); },
            }));
        }
        if (f.type === 'select') {
          return h('div', { key: f.key },
            h('div', { style: styles.configLabel }, f.label),
            h('select', {
              style: styles.configInput,
              value: val || f.options[0],
              onChange: function (event) { onChange(event.target.value); },
            },
              f.options.map(function (opt) { return h('option', { key: opt, value: opt }, opt); })));
        }
        return h('div', { key: f.key },
          h('div', { style: styles.configLabel }, f.label),
          h('input', {
            style: styles.configInput,
            type: f.type === 'number' ? 'number' : 'text',
            value: val === undefined || val === null ? '' : String(val),
            placeholder: f.placeholder || '',
            onChange: function (event) { onChange(event.target.value); },
          }));
      }
      const header = h('div', {
        style: styles.infoHead,
        onPointerDown: onHeaderDown,
        onPointerMove: onHeaderMove,
        onPointerUp: onHeaderUp,
      },
        h('span', { style: styles.infoTitle },
          (target.emoji ? target.emoji + ' ' : '') + target.title),
        h('button', {
          style: styles.buildClose,
          onPointerDown: function (event) { event.stopPropagation(); },
          onClick: props.onClose,
          title: '关闭',
        }, '✕'),
      );
      const body = [];
      const footerButtons = [];
      function addFooterButton(label, onClick, styleExtra, title, variant) {
        footerButtons.push(h('button', {
          key: 'fb' + footerButtons.length,
          style: variant === 'primary'
            ? [styles.buildBtn, styles.infoBtnPrimary]
            : styleExtra ? [styles.buildBtn, styleExtra] : styles.buildBtn,
          onClick: onClick,
          title: title,
        }, label));
      }
      function statCell(label, value, warn) {
        return h('div', { key: label, style: styles.statCell },
          h('div', {
            style: [styles.statCellNum, warn === true ? { color: 'var(--dsw-alias-state-warn-primary)' }
              : warn === 'danger' ? { color: 'var(--dsw-alias-state-error-primary)' } : null],
          }, value),
          h('div', { style: styles.statCellLabel }, label),
        );
      }
      if (target.mode === 'selection') {
        body.push(h('div', { style: styles.sessionMeta }, target.countText));
        if (target.claimed > 0) {
          body.push(h('div', { style: styles.islandHint },
            '⚠ 含 ' + target.claimed + ' 座已认领会话：拆除将真删除会话文件'));
        }
        addFooterButton('📋 复制为蓝图', function () {
          if (props.onBlueprintFromSelection) props.onBlueprintFromSelection();
        }, null, '进入蓝图粘贴：幽灵跟随光标，点击部署', 'primary');
        addFooterButton('⛏ 拆除全部', function () {
          if (props.onDeconstructSelection) props.onDeconstructSelection();
        }, { color: 'var(--dsw-alias-state-error-primary)' }, '批量拆除（已认领会话连文件真删除）');
        addFooterButton('✕ 取消选择', function () {
          if (props.onClearSelection) props.onClearSelection();
        });
      } else if (target.mode === 'placing') {
        body.push(h('div', { style: styles.islandHint }, target.defLabel + '：点击网格放置，ESC 退出建造。'));
        body.push(h('div', { style: styles.islandHint }, '建造优先级（占位）：'));
        body.push(h('div', { style: styles.priorityRow },
          [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) {
            return h('button', {
              key: n, style: styles.priorityBtn, title: '优先级 ' + n + '（语义待接）',
            }, String(n));
          }),
        ));
      } else if (target.mode === 'placed') {
        const def = target.def;
        const isSessionB = target.placed.typeId === 'session.building';
        const bid = target.placed.boundSessionId || null;
        const boundRow = bid ? ((props.rows || []).find(function (r) { return r.id === bid; }) || null) : null;
        const boundStats = bid && props.statsBySession ? (props.statsBySession[bid] || null) : null;
        if (isSessionB) {
          // 运行统计条（会话投影，5s 刷新）
          body.push(h('div', { style: styles.statStrip },
            statCell('轮 / 步', boundStats
              ? boundStats.turns + ' / ' + boundStats.steps
              : (bid ? '统计中' : '—')),
            statCell('token', boundStats ? boundStats.totalText : (bid ? '统计中' : '—')),
            statCell('速度', boundStats && boundStats.tokPerSec !== null
              ? boundStats.tokPerSec + ' tok/s' : (bid ? '统计中' : '—')),
            statCell('上下文', boundStats && boundStats.ctxPct !== null ? boundStats.ctxPct + '%' : '—',
              boundStats && boundStats.ctxPct !== null && boundStats.ctxPct >= 80 ? 'danger'
                : boundStats && boundStats.ctxPct !== null && boundStats.ctxPct >= 50 ? true : null),
          ));
        }
        if (def && def.bindable) {
          body.push(h('div', { style: styles.islandHint }, '绑定会话：'));
          body.push(h('select', {
            style: styles.select,
            value: target.placed.boundSessionId || '',
            onChange: function (event) {
              props.onBind(target.placed.id, event.target.value || undefined);
            },
          },
            h('option', { value: '' }, '（未绑定）'),
            props.rows.map(function (r) {
              return h('option', { key: r.id, value: r.id }, r.title || '(未命名会话)');
            }),
          ));
        } else {
          body.push(h('div', { style: styles.islandHint },
            def && def.desc ? def.desc : (def ? def.category + ' 类建筑' : '建筑')));
        }
        if (isSessionB && bid) {
          body.push(h('div', { style: styles.islandHint },
            '已认领会话：' + ((boundRow && boundRow.title) || '(未命名或已归档)')));
          if (boundRow) {
            const boundBadge = statusBadge(boundRow);
            body.push(h('div', { style: styles.islandHint },
              h('span', { style: { color: boundBadge[1], fontSize: 11 } }, boundBadge[0])
              + (boundRow.runningSubagentCount > 0 ? ' · 🤖 子代理 ×' + boundRow.runningSubagentCount : '')));
          }
        }
        const cfg = target.placed.config || {};
        if (isSessionB) {
          // 正式版分区配置
          const groups = [
            { head: '输入', keys: ['prompt'] },
            { head: '模型与预设', keys: ['model', 'preset'] },
            { head: '运行行为', keys: ['runMode', 'portMode', 'trigger', 'awareness'] },
          ];
          groups.forEach(function (g) {
            body.push(h('div', { style: styles.configSection }, g.head));
            SESSION_CONFIG_FIELDS.filter(function (f) { return g.keys.indexOf(f.key) !== -1; })
              .forEach(function (f) {
                body.push(renderField(f, cfg[f.key], function (value) {
                  props.onConfig(target.placed.id, f.key, value);
                }));
              });
          });
        } else {
          (CONFIG_FIELDS[target.placed.typeId] || []).forEach(function (f) {
            body.push(renderField(f, cfg[f.key], function (value) {
              props.onConfig(target.placed.id, f.key, value);
            }));
          });
        }
        // 「接口」分区（信号系统 v2）：概览中开关端口显示、切换边沿/电平模式；
        // 互斥组（exclusiveGroup）渲染为模式切换行——组内恰一个口可见
        const portsDef = defOfBuilding(target.placed);
        const portsDecl = portsDef && portsDef.ports;
        const allPorts = portsDecl ? portsDecl.in.concat(portsDecl.out) : [];
        const hasConfigurable = allPorts.some(function (p) { return p.configurable; });
        if (hasConfigurable) {
          body.push(h('div', { style: styles.configSection }, '接口'));
          const groups = {};
          allPorts.forEach(function (p) {
            if (p.exclusiveGroup) { (groups[p.exclusiveGroup] = groups[p.exclusiveGroup] || []).push(p); return; }
            if (!p.configurable) return;
            const pcfg = (cfg.ports && cfg.ports[p.id]) || {};
            const visible = pcfg.visible !== undefined ? pcfg.visible : (p.configurable.visible ? p.configurable.visible.default : true);
            const mode = pcfg.mode !== undefined ? pcfg.mode : (p.configurable.mode ? p.configurable.mode.default : undefined);
            if (p.configurable.visible) {
              body.push(h('label', { style: [{ display: 'flex', alignItems: 'center', gap: 6 }] },
                h('input', {
                  type: 'checkbox',
                  checked: visible,
                  onChange: function (event) {
                    props.onPortConfig(target.placed.id, { [p.id]: { visible: event.target.checked } });
                  },
                }),
                (p.carrier === 'level' ? '📶 ' : '⚡ ') + p.label,
              ));
            }
            if (p.configurable.mode) {
              body.push(h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', margin: '4px 0' } },
                '模式：' + (mode === 'level' ? '📶 电平（高=运行 低=停止）' : '⚡ 边沿（完成/上升沿激活）'),
                h('button', {
                  style: [styles.buildBtn, { marginLeft: 8, fontSize: 11, padding: '2px 8px' }],
                  onClick: function () {
                    props.onPortConfig(target.placed.id, { [p.id]: { mode: mode === 'level' ? 'edge' : 'level' } });
                  },
                }, '切换'),
              ));
            }
          });
          // 互斥组 → 模式切换行
          Object.keys(groups).forEach(function (gid) {
            const list = groups[gid];
            if (list.length < 2) return;
            const shown = list.find(function (p) { return p.visible; }) || list[0];
            const other = list.find(function (p) { return p !== shown; });
            const icon = function (p) { return p.carrier === 'level' ? '📶 ' : (p.carrier === 'pulse' ? '⚡ ' : ''); };
            body.push(h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', margin: '4px 0' } },
              '模式：' + icon(shown) + shown.label,
              h('button', {
                style: [styles.buildBtn, { marginLeft: 8, fontSize: 11, padding: '2px 8px' }],
                onClick: function () {
                  const patch = {};
                  patch[shown.id] = { visible: false };
                  patch[other.id] = { visible: true };
                  props.onPortConfig(target.placed.id, patch);
                },
              }, '切到 ' + icon(other) + other.label),
            ));
          });
          body.push(h('div', { style: styles.islandHint },
            '接口改动即刻生效：隐藏的端口不收发信号线（已连的线将失效，需重连）。'));
        }
        // 一次性耗尽 → 复原入口（自动化不再激活，手动复原解锁）
        const rt = props.runtimeState;
        if (rt && rt.exhausted && rt.exhausted[target.placed.id]) {
          body.push(h('button', {
            style: [styles.buildBtn, { marginTop: 6, borderColor: 'var(--dsw-alias-state-warn-primary)' }],
            onClick: function () { if (props.onResetRunMode) props.onResetRunMode(target.placed.id); },
          }, '♻️ 已耗尽（一次性）— 点击复原'));
        }
        const inputPromptWires = (props.wires || []).filter(function (w) {
          return w.kind === 'prompt' && w.to === target.placed.id;
        });
        inputPromptWires.forEach(function (w) {
          const src = props.placedById ? props.placedById[w.from] : null;
          if (!src || src.typeId !== 'resource.prompt') return;
          body.push(h('div', { style: styles.configSection },
            '上游提示词 · 就地可改'));
          body.push(h('textarea', {
            style: [styles.configInput, { minHeight: 52 }],
            value: (src.config && src.config.text) || '',
            placeholder: '输入提醒该建筑功能的提示词…',
            onChange: function (event) {
              props.onEditPromptSource && props.onEditPromptSource(src.id, event.target.value);
            },
          }));
        });
        if (target.placed.typeId === 'sensor.session' || target.placed.typeId === 'sensor.file') {
          body.push(h('div', { style: styles.islandHint },
            '观察目标：绑定会话，或从会话建筑接入「会话引用」线（连线即配置）'));
        }
        if (target.placed.typeId === 'probe.model') {
          if (cfg.result) {
            body.push(h('div', { style: styles.islandHint },
              '上次探测：' + cfg.result + (cfg.resultAt ? ' · ' + new Date(cfg.resultAt).toLocaleTimeString() : '')));
          }
          body.push(h('div', { style: styles.islandHint },
            '接入 ⚡ 模型建筑被测；信号线送来完成边沿即自动探测，也可点按钮手动探测'));
          addFooterButton('🔍 立即探测', function () {
            if (props.onProbeModel) props.onProbeModel(target.placed.id);
          }, null, '对照模型目录探测可用性', 'primary');
        }
        if (target.placed.typeId === 'logic.switch2') {
          const condMode = (cfg.mode || '信号顺序') === '条件电平';
          body.push(h('div', { style: styles.islandHint },
            condMode
              ? '条件电平模式（实时 if/else）：第 1 根信号线为条件，电平高放行上口、低放行下口；条件翻转时自动应用到下游'
              : '顺序模式：两根内容线接上/下任意口；第 1 根信号线放行上口内容，第 2 根放行下口；输出接会话建筑'));
          if (cfg.lastPass != null) {
            body.push(h('div', { style: styles.sessionMeta },
              (cfg.lastPass === 0 ? '🟢 当前放行：上口（内容 1）' : '🟡 当前放行：下口（内容 2）')
              + (cfg.lastPassAt ? ' · ' + new Date(cfg.lastPassAt).toLocaleTimeString() : '')));
          }
        }
        if (target.placed.typeId === 'container.subagentSlot') {
          const childId = cfg.childId;
          if (childId) {
            const child = props.childrenIdx
              ? Object.values(props.childrenIdx).flat().find(function (c) { return c.sessionId === childId; })
              : null;
            body.push(h('div', { style: styles.sessionMeta },
              child
                ? (child.running ? '🔵 子代理运行中' : '⚪ 子代理空闲/已完成')
                : '⚪ 子代理已离线/归档'));
            addFooterButton('💬 对话界面', function () {
              props.onOpenDialog && props.onOpenDialog(childId);
            });
            addFooterButton('解除认领', function () {
              props.onUnclaimSlot && props.onUnclaimSlot(target.placed.id);
            });
          } else {
            body.push(h('div', { style: styles.islandHint },
              '未认领子代理：接入会话建筑（子代理槽线），其模型派生子代理时自动认领到这里'));
          }
        }
        if (def && def.category === 'processor') {
          const inputs = (props.wires || []).filter(function (w) { return w.to === target.placed.id; });
          const texts = inputs.map(function (w) {
            const src = props.buildingsById ? props.buildingsById[w.from] : null;
            const raw = src && props.placedById ? props.placedById[src.id] : null;
            if (src && src.typeId === 'resource.prompt' && raw) {
              return (raw.config && raw.config.text) || '';
            }
            return null;
          }).filter(function (t) { return t !== null && t !== ''; });
          let preview = '';
          if (target.placed.typeId === 'processor.promptList') {
            const fmt = cfg.format || '1. 2. 3.';
            preview = texts.map(function (t, i) {
              if (fmt === '① ② ③') return '①②③④⑤⑥⑦⑧⑨'.charAt(i) + ' ' + t;
              if (fmt === 'A. B. C.') return String.fromCharCode(65 + i) + '. ' + t;
              return (i + 1) + '. ' + t;
            }).join('\n');
          } else if (target.placed.typeId === 'processor.direct') {
            preview = texts.join(String(cfg.sep || '\\n').replace('\\n', '\n'));
          } else if (target.placed.typeId === 'processor.template') {
            preview = String(cfg.template || '{1}').replace(/\{(\d+)\}/g, function (m, n) {
              return texts[Number(n) - 1] || '';
            });
          } else if (target.placed.typeId === 'processor.section') {
            const heads = String(cfg.sections || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
            preview = heads.map(function (h2, i) {
              return '【' + h2 + '】' + (texts[i] || '');
            }).join('\n');
          }
          body.push(h('div', { style: styles.configLabel }, '合成预览（' + inputs.length + ' 项输入）'));
          body.push(h('pre', { style: styles.rawPre },
            preview || '（尚无提示词输入：放置提示词建筑、填写内容并连线至此）'));
        }
        if (def && def.bindable && def.category === 'session') {
          addFooterButton(
            bid ? '▶ 向绑定会话重发' : '🚀 启动（创建真实会话）',
            function () { props.onStartPlaced && props.onStartPlaced(target.placed.id); },
            null, null, 'primary');
        }
        if (bid && def && def.category === 'session') {
          addFooterButton('💬 对话界面', function () {
            props.onOpenDialog && props.onOpenDialog(bid);
          });
          if (boundRow) {
            addFooterButton('打开会话 ↗', function () {
              props.onOpenSession && props.onOpenSession(boundRow);
            });
          }
          addFooterButton('🗄 归档', function () {
            archiveSessionRobust(bid, false).then(function () {
              setHint('会话已归档（可在 DSH 侧栏恢复；建筑保留为休眠壳）');
            }).catch(function (err) {
              setHint('归档失败：' + String((err && err.message) || err));
            });
          }, null, '归档会话（可在 DSH 侧栏恢复）');
        }
        const ownsSession = isSessionB && Boolean(bid);
        addFooterButton(
          ownsSession ? '🗑 拆除（真删除会话文件）' : '🗑 拆除',
          function () { props.onDemolish(target.placed.id); },
          { color: 'var(--dsw-alias-state-error-primary)' },
          ownsSession ? '删除本地会话文件并拆除本建筑（不可恢复）' : '移除建筑与相连管线',
        );
      } else if (target.mode === 'session') {
        const badge = statusBadge(target.row);
        body.push(h('div', { style: styles.sessionMeta },
          h('span', { style: { color: badge[1], fontSize: 11 } }, badge[0])));
        if (target.row.runningSubagentCount > 0) {
          body.push(h('div', { style: styles.islandHint }, '🤖 子代理 ×' + target.row.runningSubagentCount));
        }
        const scfg = (props.sessionConfigs || {})[target.row.id] || {};
        SESSION_CONFIG_FIELDS.forEach(function (f) {
          body.push(renderField(f, scfg[f.key], function (value) {
            props.onSessionConfig(target.row.id, f.key, value);
          }));
        });
        body.push(h('div', { style: styles.islandHint }, '配置随存档保存；接入 Host 数据桥后生效。'));
        addFooterButton('💬 对话界面', function () { props.onOpenDialog(target.row.id); });
        addFooterButton('🚀 启动 / 重发', function () {
          props.onSendSession && props.onSendSession(target.row.id);
        });
        addFooterButton('🗄 归档', function () {
          archiveSessionRobust(target.row.id, false).then(function () {
            setHint('会话已归档（可在 DSH 侧栏恢复）');
          }).catch(function (err) {
            setHint('归档失败：' + String((err && err.message) || err));
          });
        }, null, '归档会话（可在 DSH 侧栏恢复）');
        addFooterButton('🗑 真删除（删本地会话文件）', function () {
          if (!props.onPurgeSession) return;
          props.onPurgeSession(target.row.id);
        }, { color: 'var(--dsw-alias-state-error-primary)' }, '归档后删除本地会话文件（不可恢复）');
        body.push(h('button', {
          style: [styles.buildBtn, { marginTop: 6 }],
          onClick: function () { props.onOpenSession(target.row); },
        }, '打开会话 ↗'));
      } else if (target.mode === 'colony') {
        body.push(h('div', { style: styles.islandHint },
          '本存档殖民地 · 💬 会话 ' + target.sessionCount + ' · 🏗 建筑 ' + target.placedCount));
      } else if (target.mode === 'wire') {
        const wire = target.wire;
        const isPromptWire = wire.kind === 'prompt';
        const isSessionRefWire = wire.kind === 'sessionRef';
        body.push(h('div', { style: styles.sessionMeta },
          h('span', { style: { color: target.kind.color, marginRight: 6 } }, '⬤'),
          target.kind.label));
        body.push(h('div', { style: styles.islandHint },
          ((target.fromB && target.fromB.title) || '?') + '  →  ' + ((target.toB && target.toB.title) || '?')));
        // 当前传输内容（所有种类）：打开面板即读一次实际值
        const wireContent = props.wireContentOf ? props.wireContentOf(wire) : '';
        body.push(h('div', { style: styles.configSection }, '当前传输内容'));
        body.push(h('pre', { style: styles.rawPre },
          wireContent ? (wireContent.length > 400 ? wireContent.slice(0, 400) + '…' : wireContent) : '（无）'));
        const srcB = target.fromB;
        if (isPromptWire || isSessionRefWire) {
          const custom = isPromptWire
            ? (typeof wire.text === 'string' && wire.text.trim() ? wire.text : '')
            : (typeof wire.template === 'string' && wire.template.trim() ? wire.template : '');
          const defaultTpl = isSessionRefWire
            ? '存在一个并行会话:{sessionId}({status}),意图:{intent},最近改动:{files}'
            : '';
          const prefill = custom || wireContent;
          body.push(h('div', { style: styles.configSection },
            isSessionRefWire ? '注入模板（可直接修改优化，{占位符} 组装时填充）' : '本线提示词（可直接修改优化）'));
          body.push(h('textarea', {
            style: [styles.configInput, { minHeight: isSessionRefWire ? 76 : 72 }],
            value: prefill,
            placeholder: isSessionRefWire
              ? '留空=默认模板。可用占位符:{sessionId} {status} {intent} {files}'
              : '留空=透传上游内容。可改写为本线专用格式',
            onChange: function (event) {
              const v = event.target.value;
              // 编辑后与默认一致时视为回退（清覆盖）
              if (isSessionRefWire && v === defaultTpl) {
                if (props.onUpdateWire) props.onUpdateWire(wire.id, { template: '' });
                return;
              }
              if (isPromptWire && v === wireContent) {
                if (props.onUpdateWire) props.onUpdateWire(wire.id, { text: '' });
                return;
              }
              if (props.onUpdateWire) props.onUpdateWire(wire.id, isSessionRefWire
                ? { template: v }
                : { text: v });
            },
          }));
          if (custom) {
            addFooterButton(isSessionRefWire ? '↺ 恢复默认模板' : '↺ 恢复透传上游', function () {
              if (props.onUpdateWire) props.onUpdateWire(wire.id, isSessionRefWire
                ? { template: '' }
                : { text: '' });
            });
          }
        } else {
          body.push(h('div', { style: styles.islandHint },
            '该线为状态/引用类连接：上方「当前传输内容」即其实时载荷'));
        }
        addFooterButton('📍 定位源', function () {
          if (target.fromB && props.onFocusBuilding) props.onFocusBuilding(target.fromB.id);
        });
        addFooterButton('📍 定位目标', function () {
          if (target.toB && props.onFocusBuilding) props.onFocusBuilding(target.toB.id);
        });
        addFooterButton('✂ 断开管线', function () { props.onCutWire(target.wire.id); },
          { color: 'var(--dsw-alias-state-error-primary)' });
      }
      return h('div', { ref: panelRef, style: panelStyle },
        header,
        h('div', { style: styles.infoScroll }, body),
        footerButtons.length ? h('div', { style: styles.infoFooter }, footerButtons) : null,
      );
    }
export { InfoPanel };

