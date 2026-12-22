// @ts-nocheck
// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。
/** Body 编排层（V7.1 L2846-5095 移植；D2c 将移除页面内信号执行器、接入运行态镜像与手动路由）。 */
import React from 'react';
const h = React.createElement;
import { styles } from '../styles/styles';
import { CanvasView } from '../canvas/CanvasView';
import { InfoPanel } from '../components/info-panel';
import { BuildBar, WireColumn } from '../components/build-bar';
import { HudOverlay, AlertsOverlay, SavesScreen, SessionOverlay } from '../components/overlays';
import { ColonyFixedChatView, ColonyConversationStage } from '../components/chat';
import { DialogErrorBoundary } from '../components/shell';
import { REGISTRY, WIRE_KINDS, CONFIG_FIELDS, SESSION_CONFIG_FIELDS, typesOfCategory, searchTypes, defOfBuilding } from '../game/registry-glue';
import { useClock, asArray, snippet, sessionRowsOf, pendingKindLabel, refineSessionRows, sessionsInColony, statusColor, statusBadge, formatTokenCount, ColonyIcon, computeLayout, defOfBuilding as defOfBuildingHelper } from '../game/helpers';
import { tr } from '../i18n/dict';
import { clientState as state } from '../runtime/state';
import { LS_DEMO_KEY as DEMO_KEY } from '../../shared/contract';
import { BRIDGE, uuid } from '../runtime/bridge';
import { buildDemoBucketV2, planDemoSeed } from '../../shared/seed';
import { normalizeSaves, workspaceKey, EMPTY_BUCKET } from '../../shared/bucket';
import { readViewOverlay, adoptHostSaves, writeViewOverlay } from '../state/view-overlay';
import { apiGetState, apiPostState, apiGetPresets, apiPostPurge, apiGetRuntime, apiManual } from '../runtime/api';
import { assignSlotClaims } from '../../shared/claims';
import { aggregateTokenStats, stepTokenRate, tokenRateDisplay } from '../../shared/stats';
import { canConnect } from '../../shared/definitions/connect';
import { effectivePorts, resolvePortsConfig } from '../../shared/definitions/ports';
import { isBusy } from '../../shared/status';
import { computePreview, collectPromptTexts, parseModelSpec, connectedModelSpec, placedPromptText, wireContentOf } from '../../shared/content';
    function Body(props) {
      const ws = props.useWorkspaces(function (s) { return s; });
      const sessions = props.useSessions(function (s) { return s; });
      const statusMap = typeof props.useSessionStatus === 'function'
        ? props.useSessionStatus(function (s) { return s; })
        : null;

      const colonies = (ws && asArray(ws.items)) || [];
      const rowsAll = refineSessionRows(sessionRowsOf(sessions), sessions, statusMap);
      const archived = ws && Array.isArray(ws.archivedSessionIds) ? ws.archivedSessionIds.length : 0;

      const [savesState, setSavesState] = React.useState(null); // null = 尚未读档
      const setSaves = function (updater) {
        setSavesState(function (prev) { return updater(prev || {}); });
      };
      const saves = savesState || {};
      const savesLoaded = savesState !== null;
      const [currentEntry, setCurrentEntry] = React.useState(null);
      const currentWs = currentEntry ? currentEntry.ws : null;
      const currentKey = currentEntry ? currentEntry.key : null;

      const dismissed = (currentKey && saves[currentKey] && saves[currentKey].dismissedSessionIds) || [];
      const rows = rowsAll.filter(function (r) {
        return dismissed.indexOf(r.id) === -1;
      });

      const bucket = (currentKey && saves[currentKey]) || EMPTY_BUCKET;
      const cameraRef = React.useRef(bucket.camera);

      React.useEffect(function () {
        if (currentKey) {
          cameraRef.current = ((saves[currentKey] || EMPTY_BUCKET).camera) || EMPTY_BUCKET.camera;
        }
      }, [currentKey]);

      // 🔄 存档生命周期（用户拍板，ADR-0044）：
      // 未进档：内存镜像跟随 Host（存档列表保持新鲜）；
      // 进档：内存为准 + 定时落盘（轮询停止跟随，外部写档在退档重进后生效）；
      // 重进：从磁盘重读。
      const inColonyRef = React.useRef(false);
      const flushingRef = React.useRef(false);
      function fetchState(force) {
        if (!force && (inColonyRef.current || flushingRef.current
          || Date.now() - BRIDGE.lastWrite < 1200)) return;
        fetch('/api/colony/state').then(function (r) {
          return r.ok ? r.json() : null;
        }).then(function (data) {
          if (!data || typeof data.rev !== 'number' || !data.saves) return;
          BRIDGE.rev = data.rev;
          const adopted = adoptHostSaves(data.saves);
          syncedRef.current = JSON.stringify(adopted);
          setSavesState(adopted);
        }).catch(function () {});
      }

      React.useEffect(function () {
        fetchState();
        const timer = setInterval(function () { fetchState(); }, 2000);
        return function () { clearInterval(timer); };
      }, []);

      // 🌱 实战示例一次性写入（V7.6，客户端权威写入，ADR-0043）：
      // 读档完成后判断，只替换旧演示状态（seed-*/demo-*），
      // 含有真实建筑的殖民地绝不触碰（default-workspace 靶场除外）。
      React.useEffect(function () {
        if (!savesLoaded) return undefined; // 尚未读档
        let done = null;
        try { done = window.localStorage.getItem(DEMO_KEY); } catch (e) { done = '1'; }
        if (done) return undefined;
        const items = (ws && asArray(ws.items)) || [];
        if (!items.length) return undefined;
        let target = null;
        items.forEach(function (w2) {
          if (!target && w2.path && String(w2.path).indexOf('default-workspace') !== -1) target = w2;
        });
        if (!target) target = items[0];
        const key = workspaceKey(target, 0);
        // default-workspace 是示例靶场（ADR-0043）：允许覆盖旧演示/手搭链；
        // 其余工作区仍受"真实建筑绝不触碰"守卫保护
        const isDemoPlayground = target.path
          && String(target.path).indexOf('default-workspace') !== -1;
        const bucket0 = saves[key];
        const placedIds = bucket0 && Array.isArray(bucket0.placed)
          ? bucket0.placed.map(function (p) { return String(p.id); })
          : [];
        const hasDemoState = placedIds.some(function (id) {
          return id.indexOf('seed-') === 0 || id.indexOf('demo-') === 0;
        });
        if (placedIds.length && !hasDemoState && !isDemoPlayground) {
          try { window.localStorage.setItem(DEMO_KEY, 'skip-real'); } catch (e) { /* ignore */ }
          return undefined;
        }
        setSaves(function (prev) {
          const b = prev[key];
          const ids = b && Array.isArray(b.placed) ? b.placed.map(function (p) { return String(p.id); }) : [];
          const foreign = ids.some(function (id) {
            return id.indexOf('seed-') !== 0 && id.indexOf('demo-') !== 0;
          });
          if (ids.length && foreign && !isDemoPlayground) return prev;
          return Object.assign({}, prev, { [key]: buildDemoBucketV2() });
        });
        try { window.localStorage.setItem(DEMO_KEY, String(Date.now())); } catch (e) { /* ignore */ }
        setHint('🌱 默认工作区已写入切换器版「自动切换模型」链路');
        return undefined;
      }, [ws, saves, savesLoaded]);

      // 🟡 脏写回（计划 E）：只有用户修改（与最近一次磁盘快照不一致）才写回。
      // 轮询镜像、外部写档都不再触发 POST——“读旧值覆盖外部修改”竞态消除。
      const syncedRef = React.useRef('');
      React.useEffect(function () {
        if (!savesLoaded) return undefined;
        writeViewOverlay(saves);
        const snapshot = JSON.stringify(saves);
        if (snapshot === syncedRef.current) return undefined;
        BRIDGE.lastWrite = Date.now();
        if (BRIDGE.writeTimer) clearTimeout(BRIDGE.writeTimer);
        BRIDGE.writeTimer = setTimeout(function () {
          apiPostState(saves).then(function (data) {
            if (data && typeof data.rev === 'number') {
              BRIDGE.rev = data.rev;
              syncedRef.current = snapshot;
            } else {
              setHint('⚠️ 存档写回失败，稍后自动重试');
            }
          }).catch(function () { setHint('⚠️ 存档写回失败，稍后自动重试'); });
        }, 400);
        return function () { if (BRIDGE.writeTimer) clearTimeout(BRIDGE.writeTimer); };
      }, [saves]);

      // ⏱ 定时落盘（进档期间每 8 秒安全落盘一次当前殖民地）
      const savesRef = React.useRef(savesState);
      savesRef.current = savesState;
      React.useEffect(function () {
        if (!currentKey) return undefined;
        const timer = setInterval(function () {
          if (!inColonyRef.current || flushingRef.current) return;
          const current = savesRef.current;
          if (!current || !current[currentKey]) return;
          const snapshot = JSON.stringify(current);
          if (snapshot === syncedRef.current) return; // 未修改不写
          apiPostState(current).then(function (data) {
            if (data && typeof data.rev === 'number') {
              BRIDGE.rev = data.rev;
              syncedRef.current = snapshot;
            } else {
              setHint('⚠️ 定时落盘失败');
            }
          }).catch(function () { setHint('⚠️ 定时落盘失败'); });
        }, 8000);
        return function () { clearInterval(timer); };
      }, [currentKey]);

      React.useEffect(function () {
        let attempts = 0;
        function loadCatalog() {
          attempts += 1;
          const remote = state.remote;
          if (remote && remote.models && remote.models.catalog) {
            remote.models.catalog().then(function (res) {
              if (res && res.ok && res.value && Array.isArray(res.value.groups)) {
                const opts = [];
                res.value.groups.forEach(function (g) {
                  (g.models || []).forEach(function (m) {
                    if (m && m.id) opts.push({ provider: g.id, model: m.id, label: g.id + ' · ' + m.id });
                  });
                });
                setModelOptions(opts);
                try {
                  window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, { modelCount: opts.length });
                } catch (e) { /* ignore */ }
              }
            }).catch(function () {});
          } else if (attempts < 30) {
            setTimeout(loadCatalog, 1000);
          }
        }
        loadCatalog();
      }, []);

      React.useEffect(function () {
        fetch('/api/colony/presets').then(function (r) {
          return r.ok ? r.json() : null;
        }).then(function (data) {
          if (data && Array.isArray(data.presets)) setPresets(data.presets);
        }).catch(function () {});
      }, []);

      React.useEffect(function () {
        let attempts = 0;
        function loadProviders() {
          attempts += 1;
          const remote = state.remote;
          try {
            window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, {
              llmPresent: Boolean(remote && remote.llm),
              llmKeys: (remote && remote.llm) ? Object.keys(remote.llm).slice(0, 12) : null,
              remoteKeys: remote ? Object.keys(remote).slice(0, 20) : null,
            });
          } catch (e) { /* ignore */ }
          if (remote && remote.llm && remote.llm.listProviders) {
            remote.llm.listProviders().then(function (raw) {
              try {
                window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, {
                  providersRawType: Array.isArray(raw) ? 'array' : typeof raw,
                  providersRawKeys: (raw && typeof raw === 'object' && !Array.isArray(raw)) ? Object.keys(raw).slice(0, 10) : null,
                });
              } catch (e) { /* ignore */ }
              let list = null;
              if (Array.isArray(raw)) list = raw;
              else if (raw && Array.isArray(raw.providers)) list = raw.providers;
              else if (raw && Array.isArray(raw.items)) list = raw.items;
              if (list) {
                setProvidersState(list.filter(function (p) { return p && (p.id || p.providerId); }).map(function (p) {
                  return { id: p.id || p.providerId, name: p.name };
                }));
              }
            }).catch(function (err) {
              try {
                window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, {
                  providersError: String((err && err.message) || err),
                });
              } catch (e) { /* ignore */ }
            });
          } else if (attempts < 30) {
            setTimeout(loadProviders, 1000);
          }
        }
        loadProviders();
      }, []);

      const currentColony = currentWs;
      const rowsFor = currentColony
        ? rows.filter(function (r) { return sessionsInColony(r, currentColony.path); })
        : [];

      const counts = {
        running: rows.filter(function (r) { return r.running && !r.pendingInteraction; }).length,
        pending: rows.filter(function (r) { return Boolean(r.pendingInteraction); }).length,
        failed: rows.filter(function (r) { return r.failed; }).length,
        done: rows.filter(function (r) { return r.completed && !r.running; }).length,
      };

      const [placing, setPlacing] = React.useState(false);
      const [placeType, setPlaceType] = React.useState('session.building');
      const [wires, setWires] = React.useState(bucket.wires);
      const [connectKind, setConnectKind] = React.useState(null);
      const [connectFrom, setConnectFrom] = React.useState(null);
      const [selectedId, setSelectedId] = React.useState(null);
      const [selectedWireId, setSelectedWireId] = React.useState(null);
      const [dialogSessionId, setDialogSessionId] = React.useState(null);
      const [dialogMessages, setDialogMessages] = React.useState([]);
      // 原生会话窗口（V7.2）：sessionId -> SessionReference（retain facets:{conversation:true}）
      const [dialogRefs, setDialogRefs] = React.useState({});
      const dialogRefsRef = React.useRef(dialogRefs);
      dialogRefsRef.current = dialogRefs;
      const [tokenStats, setTokenStats] = React.useState(null);
      const [credits, setCredits] = React.useState(null);
      const [presets, setPresets] = React.useState([]);
      const [providersState, setProvidersState] = React.useState([]);
      const [modelOptions, setModelOptions] = React.useState([]);
      const [hint, setHint] = React.useState('');
      const [sideVisible, setSideVisible] = React.useState(true);
      const [alertsOpen, setAlertsOpen] = React.useState(false);
      const [focus, setFocus] = React.useState(null);
      const [focusSeq, setFocusSeq] = React.useState(0);
      const [tool, setTool] = React.useState('none');
      const [selectedIds, setSelectedIds] = React.useState([]);
      const [blueprintRequest, setBlueprintRequest] = React.useState(null);
      const sensorPrevRef = React.useRef({});
      const [childrenIdx, setChildrenIdx] = React.useState({});

      // 子代理索引：拉会话清单，按 parentSessionId 建立父→子映射（供槽位认领与外观）
      React.useEffect(function () {
        const listApi = state.remote && state.remote.session && state.remote.session.list;
        if (!listApi) return undefined;
        let alive = true;
        function pollChildren() {
          Promise.resolve()
            .then(function () { return listApi({}); })
            .then(function (res) {
              if (!alive) return;
              const base = res && res.ok !== false ? (res.value || res) : null;
              const items = base && Array.isArray(base.items) ? base.items : [];
              const idx = {};
              items.forEach(function (s) {
                if (!s || !s.parentSessionId) return;
                const pid = String(s.parentSessionId);
                const entry = idx[pid] = idx[pid] || [];
                entry.push({
                  sessionId: String(s.sessionId),
                  running: Boolean(s.running),
                  updatedAt: s.updatedAt || 0,
                });
              });
              setChildrenIdx(idx);
            })
            .catch(function () { /* 清单不可用时保持上次结果 */ });
        }
        pollChildren();
        const timer = setInterval(pollChildren, 6000);
        return function () {
          alive = false;
          clearInterval(timer);
        };
      }, []);

      // 槽位认领（shared 修复版：同父双槽不认领同一子代理）
      React.useEffect(function () {
        const r = assignSlotClaims({ childrenIdx: childrenIdx, placed: bucket.placed || [], wires: bucket.wires || [] });
        if (!r.changes.length) return;
        const bySlot = {};
        r.changes.forEach(function (c) { bySlot[c.slotId] = c.childId; });
        updateBucket({
          placed: (bucket.placed || []).map(function (b) {
            if (!(b.id in bySlot)) return b;
            return Object.assign({}, b, { config: Object.assign({}, b.config, { childId: bySlot[b.id] }) });
          }),
        });
      }, [childrenIdx, bucket.placed, bucket.wires]);
      const switchOnRef = React.useRef({});
      const sensorFileRef = React.useRef({});

      React.useEffect(function () {
        if (!dialogSessionId) return undefined;
        // 原生视图可用时跳过简易消息轮询（消息流由 conversation facet 实时供给）
        if (props.SessionProvider && props.renderSlot) return undefined;
        let alive = true;
        function extractText(message) {
          if (!message) return '';
          if (typeof message.text === 'string') return message.text;
          const blocks = message.content || message.blocks;
          if (!Array.isArray(blocks)) return '';
          return blocks
            .filter(function (b) { return b && b.type === 'text' && typeof b.text === 'string'; })
            .map(function (b) { return b.text; })
            .join('');
        }
        function fetchMessages() {
          const remote = state.remote;
          const eventsApi = remote && remote.session && remote.session.events;
          if (!eventsApi) {
            if (alive) setDialogMessages([{ type: 'error', text: '消息通道不可用（ctx.remote.session.events 未挂载）' }]);
            return;
          }
          Promise.resolve()
            .then(function () {
              return eventsApi({
                address: { kind: 'session', sessionId: dialogSessionId },
                maxMessages: 30,
              });
            })
            .then(function (res) {
              if (!alive) return;
              const failed = res && res.ok === false;
              const page = !failed && res ? (res.value || res) : null;
              const records = page && Array.isArray(page.records) ? page.records : null;
              if (!records) {
                setDialogMessages([{ type: 'error', text: '消息读取失败：' + snippet(res, 200) }]);
                return;
              }
              const out = [];
              records.forEach(function (rec) {
                const ev = rec && rec.event;
                if (!ev || !ev.data) return;
                const data = ev.data;
                if (ev.type === 'user/message') {
                  const text = extractText(data.message);
                  if (text) out.push({ type: 'user', text: text });
                } else if (ev.type === 'assistant/message') {
                  const text = extractText(data.message);
                  const usage = data.usage;
                  const tok = usage && typeof usage.totalTokens === 'number'
                    ? usage.totalTokens
                    : (usage && typeof usage.outputTokens === 'number' ? usage.outputTokens : null);
                  if (text || tok !== null) {
                    out.push({ type: 'assistant', text: text + (tok !== null ? '\n\n〔token ' + tok + '〕' : '') });
                  }
                } else if (ev.type === 'tool/call') {
                  out.push({ type: 'tool', text: '🔧 ' + (data.name || 'tool') + (data.arguments ? ' · ' + String(data.arguments).slice(0, 120) : '') });
                } else if (ev.type === 'tool/result' && data.error) {
                  out.push({ type: 'tool', text: '🔧✖ 工具错误：' + String(data.error.name || '') + ' ' + String(data.error.code || '') });
                }
              });
              setDialogMessages(out);
            })
            .catch(function (err) {
              if (alive) setDialogMessages([{ type: 'error', text: '消息读取失败：' + String((err && err.message) || err) }]);
            });
        }
        fetchMessages();
        const timer = setInterval(fetchMessages, 2000);
        return function () {
          alive = false;
          clearInterval(timer);
        };
      }, [dialogSessionId]);

      // 原生会话窗口接线（V7.2）：打开窗口即 retain（facets:{conversation:true}），
      // reference 交给 SessionProvider 解析作用域绑定（官方 sidebar-chat 先例）。
      React.useEffect(function () {
        if (!dialogSessionId) return undefined;
        if (dialogRefsRef.current[dialogSessionId]) return undefined;
        const svc = state.sessionsSvc;
        if (!svc || !svc.retain) {
          setHint('会话体保留不可用（sessions.retain 缺失），使用简易消息视图');
          return undefined;
        }
        let ref = null;
        try {
          ref = svc.retain(dialogSessionId, { source: 'colonyDialog', facets: { conversation: true } });
        } catch (error) {
          setHint('会话体保留失败：' + String((error && error.message) || error));
          return undefined;
        }
        if (ref && ref.ready && ref.ready.catch) {
          ref.ready.catch(function (err) {
            setHint('会话体连接失败：' + String((err && err.message) || err));
          });
        }
        setDialogRefs(function (prev) {
          return prev[dialogSessionId] ? prev : Object.assign({}, prev, { [dialogSessionId]: ref });
        });
        return undefined;
      }, [dialogSessionId]);

      // 关闭窗口 = 释放本窗口的会话引用（retain 计数归零，不干扰主视图）
      function closeDialog() {
        const id = dialogSessionId;
        setDialogSessionId(null);
        setDialogMessages([]);
        if (!id) return;
        const ref = dialogRefsRef.current[id];
        if (ref && ref.release) {
          try { ref.release(); } catch (e) { /* ignore */ }
        }
        setDialogRefs(function (prev) {
          const next = Object.assign({}, prev);
          delete next[id];
          return next;
        });
      }

      // 卸载兜底：释放所有仍挂着的会话引用
      React.useEffect(function () {
        return function () {
          const store = dialogRefsRef.current;
          Object.keys(store).forEach(function (id) {
            try { if (store[id] && store[id].release) store[id].release(); } catch (e) { /* ignore */ }
          });
          dialogRefsRef.current = {};
        };
      }, []);

      // HUD token：聚合 sessionStats（轮/步/解码速度）+ tokenUsage（计费桶）+
      // contextPressure（上下文占用），全部为全量日志折叠投影，不受分页影响。
      React.useEffect(function () {
        const projApi = state.remote && state.remote.session && state.remote.session.projections;
        if (!projApi) return undefined;
        let alive = true;
        function pollTokens() {
          const claimed = (bucket.placed || [])
            .map(function (b) { return b.boundSessionId; })
            .filter(function (id, i, all) { return Boolean(id) && all.indexOf(id) === i; });
          if (!claimed.length) {
            if (alive) setTokenStats(null);
            return;
          }
          Promise.all(claimed.map(function (id) {
            return Promise.resolve()
              .then(function () { return projApi({ sessionId: id }); })
              .then(function (res) {
                const base = res && res.ok !== false ? (res.value || res) : null;
                return { id: id, values: (base && base.values) || {} };
              })
              .catch(function () { return { id: id, values: {} }; });
          })).then(function (rows2) {
            if (!alive) return;
            let turns = 0;
            let steps = 0;
            let decodeMs = 0;
            let decodeTokens = 0;
            let uncached = 0;
            let out = 0;
            let cacheRead = 0;
            let cacheWrite = 0;
            let contextPct = null;
            const contextBySession = {};
            const perSession = {};
            rows2.forEach(function (item) {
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
              const tpsS = st && st.decodeMs > 0 ? Math.round((st.decodeTokens || 0) / (st.decodeMs / 1000)) : null;
              let ctxS = null;
              const cp = values.contextPressure;
              if (cp && typeof cp.projectedTokens === 'number' && typeof cp.contextWindow === 'number' && cp.contextWindow > 0) {
                ctxS = Math.min(100, Math.round(cp.projectedTokens / cp.contextWindow * 100));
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
            });
            const billed = uncached + cacheRead + cacheWrite;
            const total = billed + out;
            const tokPerSec = decodeMs > 0 ? Math.round(decodeTokens / (decodeMs / 1000)) : null;
            const cacheHit = billed > 0 ? Math.round(cacheRead / billed * 100) : null;
            setTokenStats({
              turns: turns,
              steps: steps,
              tokPerSec: tokPerSec,
              totalText: formatTokenCount(total),
              cacheHit: cacheHit,
              contextPct: contextPct,
              contextBySession: contextBySession,
              perSession: perSession,
              sum: total,
            });
          }).catch(function () { /* keep last */ });
        }
        pollTokens();
        const timer = setInterval(pollTokens, 5000);
        return function () {
          alive = false;
          clearInterval(timer);
        };
      }, [bucket.placed]);

      // credits：ctx.remote.account.getBalance（客户端元数据：版本/语言/时区偏移）
      React.useEffect(function () {
        const api = state.remote && state.remote.account;
        if (!api || !api.getBalance) return undefined;
        let alive = true;
        function pollCredits() {
          const client = {
            version: undefined,
            locale: (typeof navigator !== 'undefined' && navigator.language) || 'zh-CN',
            timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
          };
          Promise.resolve()
            .then(function () { return api.getBalance(client); })
            .then(function (res) {
              if (!alive) return;
              const details = res && res.ok !== false ? (res.value || res) : null;
              const balance = details && details.balance;
              if (balance && balance.status === 'ready' && Array.isArray(balance.value)) {
                const cny = balance.value
                  .filter(function (w) { return w && w.currency === 'CNY'; })
                  .reduce(function (a, w) {
                    const n = parseFloat(w.balance);
                    return isNaN(n) ? a : a + n;
                  }, 0);
                setCredits('¥' + (Math.round(cny * 100) / 100));
              } else if (balance && balance.status === 'failed') {
                setCredits(null);
              }
            })
            .catch(function () { if (alive) setCredits(null); });
        }
        pollCredits();
        const timer = setInterval(pollCredits, 30000);
        return function () {
          alive = false;
          clearInterval(timer);
        };
      }, []);

      // reset transient state when switching saves
      React.useEffect(function () {
        setWires(bucket.wires);
        setPlacing(false);
        setConnectKind(null);
        setConnectFrom(null);
        setSelectedId(null);
        setFocus(null);
      }, [currentKey]);

      function updateBucket(patch) {
        if (!currentKey) return;
        setSaves(function (prev) {
          const base = prev[currentKey] || EMPTY_BUCKET;
          const next = Object.assign({}, base, patch);
          const out = Object.assign({}, prev);
          out[currentKey] = next;
          return out;
        });
      }

      // 🔄 存档生命周期（ADR-0044）：进档 = 立即读档；退档 = 立即落盘 + 清内存。
      // 内存永远只是 Host 的镜像——外部写档（写文件/域重开）后重新进档即读到最新。
      function enterColony(entry) {
        inColonyRef.current = true; // 进档：内存为准，轮询停止跟随 Host
        setCurrentEntry(entry);
        fetchState(true); // 读档：从磁盘拉最新
      }

      function exitColony() {
        if (dialogSessionId) closeDialog();
        setCurrentEntry(null);
        setSelectedId(null);
        setSelectedIds([]);
        setSelectedWireId(null);
        setPlacing(false);
        setTool('none');
        setConnectKind(null);
        setConnectFrom(null);
        setFocus(null);
        if (!currentKey || !savesState || !savesState[currentKey]) {
          inColonyRef.current = false;
          setSavesState(null);
          fetchState();
          return;
        }
        // 落盘：立即 POST 当前殖民地的 bucket（不等 400ms 防抖），落完清内存重读
        flushingRef.current = true;
        const b = savesState[currentKey];
        const payload = { saves: {} };
        payload.saves[currentKey] = b;
        BRIDGE.lastWrite = Date.now();
        apiPostState(payload.saves).then(function (data) {
          if (!data || typeof data.rev !== 'number') {
            setHint('⚠️ 退档落盘失败——重进殖民地核对你的修改');
          } else {
            BRIDGE.rev = data.rev;
          }
        }).catch(function () {
          setHint('⚠️ 退档落盘失败——重进殖民地核对你的修改');
        }).then(function () {
          flushingRef.current = false;
          inColonyRef.current = false;
          syncedRef.current = '';
          setSavesState(null); // 清内存
          setTimeout(function () { fetchState(true); }, 200); // 重新读档，列表跟随最新
        });
      }

      function persistCamera(cam) {
        cameraRef.current = { x: cam.x, y: cam.y, zoom: cam.zoom };
        updateBucket({ camera: cameraRef.current });
      }

      const buildings = React.useMemo(
        function () {
          const childStatusById = {};
          Object.keys(childrenIdx).forEach(function (pid) {
            (childrenIdx[pid] || []).forEach(function (c) { childStatusById[c.sessionId] = c; });
          });
          return computeLayout(currentColony, currentKey, rowsFor, bucket.placed, bucket.overrides,
            tokenStats ? tokenStats.contextBySession : null, childStatusById);
        },
        [currentColony, currentKey, rowsFor, bucket.placed, bucket.overrides, tokenStats, childrenIdx],
      );

      function moveBuilding(id, x, y) {
        // 按 placed 成员资格分流（不认 id 前缀——种子建筑 seed-* 也要能拖）
        const inPlaced = bucket.placed.some(function (b) { return b.id === id; });
        if (inPlaced) {
          updateBucket({
            placed: bucket.placed.map(function (b) {
              return b.id === id ? Object.assign({}, b, { x: x, y: y }) : b;
            }),
          });
        } else {
          const next = Object.assign({}, bucket.overrides);
          next[id] = { x: x, y: y };
          updateBucket({ overrides: next });
        }
      }

      function focusSession(row) {
        let b = buildings.find(function (x) { return x.id === row.id; });
        if (!b) {
          // 会话不再自动生成建筑：定位到认领它的建筑（若有）
          const anchor = (bucket.placed || []).find(function (p) { return p.boundSessionId === row.id; });
          if (anchor) b = buildings.find(function (x) { return x.id === anchor.id; });
        }
        if (!b) {
          setHint('该会话尚无建筑');
          return;
        }
        setFocus({ x: b.x + b.w / 2, y: b.y + b.h / 2, zoom: 40 });
        setFocusSeq(function (n) { return n + 1; });
        setSelectedId(b.id);
        setAlertsOpen(false);
      }

      function focusBuildingById(id) {
        const b = buildings.find(function (x) { return x.id === id; });
        if (!b) {
          setHint('该目标尚无建筑');
          return;
        }
        setFocus({ x: b.x + b.w / 2, y: b.y + b.h / 2, zoom: 40 });
        setFocusSeq(function (n) { return n + 1; });
        setSelectedId(b.id);
        setAlertsOpen(false);
      }

      function archiveSessionRobust(sessionId, stopActivity) {
        const candidates = [];
        const ui = state.uiWorkspace;
        if (ui && ui.archiveSession) {
          candidates.push(function () { return ui.archiveSession(sessionId, { stopActivity: stopActivity }); });
        }
        const wsFace = state.workspaces;
        if (wsFace && wsFace.archiveSession) {
          candidates.push(function () { return wsFace.archiveSession(sessionId, { stopActivity: stopActivity }); });
        }
        let index = 0;
        function run() {
          if (index >= candidates.length) {
            return Promise.reject(new Error('没有可用的归档通道'));
          }
          let call;
          try {
            call = Promise.resolve(candidates[index]());
          } catch (err) {
            return Promise.reject(err);
          }
          index += 1;
          return call.catch(function (err) {
            if (index < candidates.length) return run();
            return Promise.reject(err);
          });
        }
        return run();
      }

      function openSessionRow(row) {
        const ui = state.uiWorkspace;
        if (!ui || !ui.openSession) {
          setHint('uiWorkspace 服务不可用，无法跳转');
          return;
        }
        try {
          ui.openSession(row.id);
        } catch (error) {
          try {
            ui.openSession({ sessionId: row.id });
          } catch (error2) {
            setHint('打开会话失败：' + String((error2 && error2.message) || error2));
            return;
          }
        }
        if (state.layout && state.layout.selectPanel) {
          try { state.layout.selectPanel(null); } catch (error3) { /* keep panel */ }
        }
      }

      function computePreview(typeId, cfg2, texts) {
        if (typeId === 'processor.promptList') {
          const fmt = cfg2.format || '1. 2. 3.';
          return texts.map(function (t, i) {
            if (fmt === '① ② ③') return '①②③④⑤⑥⑦⑧⑨'.charAt(i) + ' ' + t;
            if (fmt === 'A. B. C.') return String.fromCharCode(65 + i) + '. ' + t;
            return (i + 1) + '. ' + t;
          }).join('\n');
        }
        if (typeId === 'processor.direct') return texts.join(String(cfg2.sep || '\\n').replace('\\n', '\n'));
        if (typeId === 'processor.template') {
          return String(cfg2.template || '{1}').replace(/\{(\d+)\}/g, function (m, n) {
            return texts[Number(n) - 1] || '';
          });
        }
        if (typeId === 'processor.section') {
          const heads = String(cfg2.sections || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
          return heads.map(function (h2, i) { return '【' + h2 + '】' + (texts[i] || ''); }).join('\n');
        }
        return texts.join('\n');
      }

      function collectPromptTexts(placedRaw, depth) {
        const inputs = (bucket.wires || []).filter(function (w) {
          return w.to === placedRaw.id && w.kind === 'prompt';
        });
        const texts = [];
        inputs.forEach(function (w) {
          // 线覆盖优先：该线自带提示词文本时直接使用（每线独立优化）
          if (typeof w.text === 'string' && w.text.trim()) {
            texts.push(w.text);
            return;
          }
          const src = buildingsById[w.from];
          if (!src) return;
          if (src.typeId === 'resource.prompt') {
            const raw = placedById[src.id];
            const t = raw && raw.config && raw.config.text;
            if (t) texts.push(t);
            return;
          }
          if (src.typeId && src.typeId.indexOf('processor.') === 0 && depth < 2) {
            const raw = placedById[src.id];
            if (!raw) return;
            const sub = collectPromptTexts(raw, depth + 1);
            if (sub.length) texts.push(computePreview(src.typeId, raw.config || {}, sub));
          }
        });
        return texts;
      }

      function placedPromptText(placedRaw) {
        const direct = collectPromptTexts(placedRaw, 0);
        if (direct.length) return direct.join('\n');
        return (placedRaw.config && placedRaw.config.prompt) || '';
      }

      // 线的当前传输内容（所有种类）：点选管线面板与编辑栏共用
      function wireContentOf(wire) {
        if (!wire) return '';
        // 切换器输出线：内容随放行路动态切换，静态预览显示当前选中路
        const swSrc = placedById[wire.from];
        if (swSrc && swSrc.typeId === 'logic.switch2' && (wire.kind === 'model' || wire.kind === 'prompt')) {
          const rt = runtimeSnap;
          const sp = rt && rt.switchPass ? rt.switchPass[swSrc.id] : null;
          const contentWires = (bucket.wires || []).filter(function (w2) { return w2.to === swSrc.id && w2.kind !== 'signal'; });
          const cfg2 = (swSrc.config || {});
          const selected = sp ? sp.pass ^ (cfg2.pass === '交叉' ? 1 : 0) : 0;
          const cw = contentWires[Math.min(selected, Math.max(0, contentWires.length - 1))];
          if (cw) {
            const inner = wireContentOf(cw);
            return '🔀 随放行路切换（当前第 ' + (selected + 1) + ' 路）：' + inner;
          }
          return '🔀 随放行路切换（暂无内容输入）';
        }
        if (wire.kind === 'prompt') {
          if (typeof wire.text === 'string' && wire.text.trim()) return wire.text;
          const src = placedById[wire.from];
          if (!src) return '';
          if (src.typeId === 'resource.prompt') return (src.config && src.config.text) || '';
          if (src.typeId && src.typeId.indexOf('processor.') === 0) {
            const folded = collectPromptTexts(src, 0).join('\n');
            return folded || '（处理器暂无输入，输出为空）';
          }
          return '';
        }
        if (wire.kind === 'model') {
          const src = placedById[wire.from];
          return (src && src.config && src.config.model) || '（未配置模型）';
        }
        if (wire.kind === 'subagentSlot') {
          const src = placedById[wire.from];
          if (!src) return '';
          const m = src.config && src.config.model;
          const p = src.config && src.config.prompt;
          const parts = [];
          if (m) parts.push('模型=' + m);
          if (p) parts.push('附加指令=' + p);
          return parts.length ? parts.join(' · ') : '（槽位未配置，继承当前选择）';
        }
        if (wire.kind === 'sessionRef') {
          return wire.template || '存在一个并行会话:{sessionId}({status}),意图:{intent},最近改动:{files}';
        }
        if (wire.kind === 'signal') {
          const src = placedById[wire.from];
          const row = src && src.boundSessionId
            ? rows.find(function (r) { return r.id === src.boundSessionId; })
            : null;
          return row && row.running ? '高电平（源运行中）' : '低电平（源空闲/未激活）';
        }
        if (wire.kind === 'sessionRef' && false) return '';
        return '';
      }

      function parseModelSpec(modelStr) {
        if (!modelStr || modelStr.indexOf('/') === -1) return null;
        const idx = modelStr.indexOf('/');
        return { provider: modelStr.slice(0, idx), model: modelStr.slice(idx + 1) };
      }

      // 手动启动/激活 → Host 执行器（单一执行方；已认领重发、未认领创建由 Host 判断；
      // 一次性耗尽由 Host 拦截，手动复原走 reset 路由）。
      function activatePlaced(raw) {
        if (!raw || !currentKey) return;
        setHint('⏳ 已请求 Host 激活…');
        apiManual('activate', currentKey, raw.id).then(function (res) {
          if (res && res.ok) setHint('✅ 已激活');
          else setHint('激活失败：' + String((res && res.hint) || ''));
          fetchState(true);
        });
      }

      // 🛰 Host 运行态镜像（只读）：电平/脉冲/耗尽/探测结果/切换器选中。
      const [runtimeSnap, setRuntimeSnap] = React.useState(null);
      React.useEffect(function () {
        if (!currentKey) { setRuntimeSnap(null); return undefined; }
        let alive = true;
        function poll() {
          apiGetRuntime().then(function (snap) {
            if (!alive || !snap) return;
            const st = snap.runtime && snap.runtime[currentKey];
            const pulseIds = {};
            const list = (snap.pulseListByWs && snap.pulseListByWs[currentKey]) || [];
            list.forEach(function (p) { pulseIds[p] = Date.now(); });
            setRuntimeSnap(Object.assign({}, st || {}, { pulseIds: pulseIds, snapAt: Date.now() }));
          }).catch(function () {});
        }
        poll();
        const timer = setInterval(poll, 2000);
        return function () { alive = false; clearInterval(timer); };
      }, [currentKey]);

      // 拆除语义（ADR-0034）：拆除 = 真删除。
      // 未认领 → 仅拆建筑与管线；已认领 → 归档（停止活动）+ 删除会话文件 + 拆建筑与管线。
      // 不变量：纯殖民地使用下，网格里看不到的会话绝无对应本地文件。
      // 文件删除失败时建筑保留（休眠壳或原态）供重试，网格与文件状态保持一致。
      function demolishPlaced(placedId) {
        const raw = placedById[placedId];
        if (!raw) return;
        const wiresLeft = (bucket.wires || []).filter(function (w) {
          return w.from !== placedId && w.to !== placedId;
        });
        const dropBuilding = function () {
          updateBucket({
            placed: bucket.placed.filter(function (b) { return b.id !== placedId; }),
            wires: wiresLeft,
          });
          setWires(wiresLeft);
          setSelectedId(null);
        };
        if (!raw.boundSessionId || raw.typeId !== 'session.building') {
          // 只有会话建筑「拥有」其认领的会话；传感器等建筑拆除不碰会话文件
          dropBuilding();
          setHint(raw.boundSessionId ? '建筑已拆除（绑定会话保留）' : '建筑已拆除');
          return;
        }
        const sessionId = raw.boundSessionId;
        archiveSessionRobust(sessionId, true).catch(function () {});
        fetch('/api/colony/purge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: sessionId }),
        }).then(function (r) {
          return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status));
        }).then(function (data) {
          if (data && data.purged) {
            const cur = (currentKey && saves[currentKey]) || EMPTY_BUCKET;
            dropBuilding();
            updateBucket({
              dismissedSessionIds: (cur.dismissedSessionIds || []).concat([sessionId]),
            });
            setHint(data.already ? '已拆除；会话文件本就不存在' : '已拆除；会话文件已删除');
          } else {
            setHint('拆除未完成：文件删除失败（' + String((data && data.reason) || '') + '）；建筑保留，可重试');
          }
        }).catch(function (err) {
          setHint('拆除未完成：真删除失败（' + String((err && err.message) || err) + '）；建筑保留，可重试');
        });
      }

      // 批量拆除（🟡 统一 ADR-0034 不变量：文件删除成功才拆建筑；
      // 失败的建筑保留可重试，成功的记入已忽略）。
      function deconstructIds(ids) {
        const purgeJobs = [];
        ids.forEach(function (id) {
          const raw = placedById[id];
          if (raw && raw.typeId === 'session.building' && raw.boundSessionId) {
            purgeJobs.push({ id: id, sessionId: raw.boundSessionId });
          }
        });
        const purgeById = {};
        purgeJobs.forEach(function (p) { purgeById[p.id] = p.sessionId; });
        let done = 0;
        const dropNext = function () {
          if (done >= purgeJobs.length) {
            finish();
            return;
          }
          const job = purgeJobs[done];
          done += 1;
          archiveSessionRobust(job.sessionId, true).catch(function () {}).then(function () {
            apiPostPurge(job.sessionId).then(function (data) {
              if (data && data.purged) {
                dropSet[job.id] = true;
                const cur = (currentKey && saves[currentKey]) || EMPTY_BUCKET;
                dismissedAdd.push(job.sessionId);
                void cur;
              }
              dropNext();
            });
          });
        };
        const dropSet = {};
        const dismissedAdd = [];
        let failedCount = 0;
        const finish = function () {
          const failed = purgeJobs.filter(function (p) { return !dropSet[p.id]; });
          failedCount = failed.length;
          if (Object.keys(dropSet).length) {
            const nextWires = bucket.wires.filter(function (w) {
              return !dropSet[w.from] && !dropSet[w.to];
            });
            updateBucket({
              placed: bucket.placed.filter(function (b) { return !dropSet[b.id]; }),
              wires: nextWires,
            });
            if (dismissedAdd.length) {
              const cur = (currentKey && saves[currentKey]) || EMPTY_BUCKET;
              updateBucket({
                dismissedSessionIds: (cur.dismissedSessionIds || []).concat(dismissedAdd),
              });
            }
            setWires(nextWires);
            setSelectedId(null);
            setSelectedIds([]);
          }
          setHint(failedCount
            ? '已拆除 ' + Object.keys(dropSet).length + ' 座；' + failedCount + ' 座文件删除失败（建筑保留，可重试）'
            : '已拆除 ' + ids.length + ' 座建筑' + (purgeJobs.length ? '；会话文件已清理' : ''));
        };
        dropNext();
      }

      function handleConnectClick(b) {
        const def = defOfBuilding(b);
        if (!def) {
          setHint('殖民地不是管线端点');
          return;
        }
        // 选源：校验出口（含概览隐藏口拦截）
        if (!connectFrom) {
          const srcRaw = placedById[b.id];
          const r = canConnect({
            srcPorts: effectivePorts(b.typeId, def.ports, srcRaw && srcRaw.config),
            dstPorts: { in: [], out: [] },
            wires: bucket.wires,
            attempt: { kind: connectKind, from: b.id, to: b.id },
          });
          void r;
          const outPorts = (def.ports && def.ports.out) || [];
          const visibleOut = outPorts.filter(function (p) { return p.visible !== false; });
          if (!visibleOut.some(function (p) { return p.kind === connectKind || p.kind === 'any'; })) {
            setHint('该建筑不能输出「' + WIRE_KINDS[connectKind].label + '」（或该口已在概览接口中隐藏）');
            return;
          }
          setConnectFrom(b.id);
          setHint('');
          return;
        }
        if (connectFrom === b.id) {
          setConnectFrom(null);
          return;
        }
        // 统一校验（shared canConnect）：隐藏口 / 脉冲→电平口 / 重复 / 单入口占用
        const srcRaw = placedById[connectFrom];
        const dstRaw = placedById[b.id];
        const srcDef2 = defOfBuilding(srcRaw ? srcRaw.typeId : null);
        const rejection = canConnect({
          srcPorts: effectivePorts(srcRaw ? srcRaw.typeId : '', srcDef2 && srcDef2.ports, srcRaw && srcRaw.config),
          dstPorts: effectivePorts(b.typeId, def.ports, dstRaw && dstRaw.config),
          wires: bucket.wires,
          attempt: { kind: connectKind, from: connectFrom, to: b.id },
        });
        const rejectionHint = {
          'self-loop': '不能连到自己',
          'no-source-port': '源建筑没有可用的「' + WIRE_KINDS[connectKind].label + '」出口',
          'no-target-port': '「' + b.title + '」不接受「' + WIRE_KINDS[connectKind].label + '」输入',
          'port-hidden': '该端口已在概览「接口」中隐藏——切换模式后重新接线',
          'pulse-to-level': '脉冲不能直接驱动电平输入，请接入锁存器转换',
          'duplicate': '该连线已存在，不必重复接入',
          'input-occupied': '「' + b.title + '」的该入端口已占用（一入口一内容；合成/槽位/任意类入口支持多线）',
          'ok': '',
        }[rejection] || '';
        if (rejection !== 'ok') {
          setHint(rejectionHint);
          return;
        }
        const matchedPort = (def.ports && def.ports.in || []).filter(function (p) {
          return (p.kind === connectKind || p.kind === 'any') && p.visible !== false;
        })[0] || null;
        const sameKindCount = bucket.wires.filter(function (w) {
          return w.kind === connectKind && w.to === b.id;
        }).length;
        // V7.3：存档与本地状态共用同一条线对象（两次 Date.now() 可能不同 id → 分叉）
        const wire = {
          id: 'wire-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          kind: connectKind,
          from: connectFrom,
          to: b.id,
        };
        updateBucket({ wires: bucket.wires.concat([wire]) });
        setWires(bucket.wires.concat([wire]));
        setConnectFrom(null);
        setHint(matchedPort && matchedPort.kind === 'any'
          ? '已接入「任意输入」第 ' + (sameKindCount + 1) + ' 路'
          : '');
      }

      React.useEffect(function () {
        const onKey = function (event) {
          if (event.key !== 'Escape') return;
          if (connectKind) {
            setConnectKind(null);
            setConnectFrom(null);
          } else if (placing) {
            setPlacing(false);
          } else if (tool !== 'none') {
            setTool('none');
            setSelectedIds([]);
          } else if (selectedId) {
            setSelectedId(null);
          }
        };
        window.addEventListener('keydown', onKey);
        return function () { window.removeEventListener('keydown', onKey); };
      }, [connectKind, placing, selectedId, selectedWireId, tool]);

      const buildingsById = {};
      buildings.forEach(function (b) { buildingsById[b.id] = b; });
      const placedById = {};
      bucket.placed.forEach(function (b) { placedById[b.id] = b; });
      const selectedBuilding = selectedId ? buildingsById[selectedId] : null;
      const selWires = selectedId
        ? bucket.wires.filter(function (w) { return w.from === selectedId || w.to === selectedId; })
        : [];
      const pendingRows = rows.filter(function (r) { return Boolean(r.pendingInteraction); });
      const dialogRow = dialogSessionId
        ? rows.find(function (r) { return r.id === dialogSessionId; })
        : null;
      const tokenRateRef = React.useRef({ lastSum: null, lastTs: 0, rate: null });
      const rowsForRef = React.useRef([]);
      React.useEffect(function () { rowsForRef.current = rowsFor; }, [rowsFor]);
      React.useEffect(function () {
        const curSum = tokenStats ? tokenStats.sum : null;
        if (curSum === null) return;
        const now = Date.now();
        const rt = tokenRateRef.current;
        if (rt.lastSum !== null && now > rt.lastTs) {
          const perMin = (curSum - rt.lastSum) / ((now - rt.lastTs) / 60000);
          rt.rate = rt.rate === null ? perMin : rt.rate * 0.5 + perMin * 0.5;
        }
        rt.lastSum = curSum;
        rt.lastTs = now;
      }, [tokenStats]);
      const tokenRate = tokenRateRef.current.rate === null
        ? null
        : Math.max(0, Math.round(tokenRateRef.current.rate));
      const tokenTri = tokenRate === null
        ? ''
        : (tokenRate <= 0 ? '' : tokenRate < 500 ? '▼' : tokenRate < 2000 ? '▼▼' : '▼▼▼');
      // V7.6 电平判定（显示与切换器「条件电平」模式共用）：
      // 手动开关 ON=持续高；探针输出=上次判活结果保持（可用=高/不可用=低，未探测=低）；
      // 会话源=running/决策中；其余瞬时器件平时低（放电走脉冲）
      // 电平/脉冲显示面（Host 运行态镜像，只读；V7.1 本地计算已下线）
      const signalLevelByWire = {};
      (bucket.wires || []).forEach(function (w) {
        if (w.kind !== 'signal') return;
        const lv = runtimeSnap && runtimeSnap.levels ? runtimeSnap.levels[w.id] : false;
        signalLevelByWire[w.id] = lv ? 'high' : 'low';
      });
      const signalPulseRef = runtimeSnap && runtimeSnap.pulseIds ? runtimeSnap.pulseIds : {};
      const [signalPulseVersion] = React.useState(0);
      void signalPulseVersion;
      const selectedWire = selectedWireId
        ? bucket.wires.find(function (w) { return w.id === selectedWireId; })
        : null;

      // floating info panel target (context-sensitive)
      let infoTarget = null;
      if (selectedWire) {
        const kind = WIRE_KINDS[selectedWire.kind] || WIRE_KINDS.prompt;
        infoTarget = {
          mode: 'wire',
          emoji: '🔗',
          title: kind.label + ' 管线',
          wire: selectedWire,
          kind: kind,
          fromB: buildingsById[selectedWire.from] || null,
          toB: buildingsById[selectedWire.to] || null,
        };
      } else if (placing) {
        const def = REGISTRY.types[placeType];
        infoTarget = {
          mode: 'placing',
          emoji: def ? def.emoji : '🏗',
          title: def ? def.label : '建造',
          defLabel: def ? def.label : '',
        };
      } else if (tool === 'select' && selectedIds.length > 0) {
        const grouped = {};
        let claimedCount = 0;
        selectedIds.forEach(function (id) {
          const raw = placedById[id];
          if (!raw) return;
          const label = (REGISTRY.types[raw.typeId] || {}).label || raw.typeId;
          grouped[label] = (grouped[label] || 0) + 1;
          if (raw.typeId === 'session.building' && raw.boundSessionId) claimedCount += 1;
        });
        const countText = Object.keys(grouped).map(function (label2) {
          return label2 + ' ×' + grouped[label2];
        }).join(' · ');
        infoTarget = {
          mode: 'selection',
          emoji: '🧾',
          title: '已选 ' + selectedIds.length + ' 座建筑',
          countText: countText || '—',
          claimed: claimedCount,
        };
      } else if (selectedBuilding) {
        if (selectedBuilding.kind === 'colony') {
          infoTarget = {
            mode: 'colony',
            emoji: selectedBuilding.emoji,
            title: selectedBuilding.title,
            sessionCount: rowsFor.length,
            placedCount: bucket.placed.length,
          };
        } else if (selectedBuilding.kind === 'session') {
          infoTarget = {
            mode: 'session',
            emoji: selectedBuilding.emoji,
            title: selectedBuilding.title,
            row: selectedBuilding.row,
          };
        } else {
          const placedRaw = bucket.placed.find(function (b) { return b.id === selectedId; });
          infoTarget = {
            mode: 'placed',
            emoji: selectedBuilding.emoji,
            title: selectedBuilding.title,
            def: defOfBuilding(selectedBuilding),
            placed: placedRaw,
          };
        }
      }

      return h('div', { style: styles.content },
        h('div', { style: styles.main },
          h('div', { style: styles.colonyTopbar },
            currentColony ? h('button', {
              style: styles.backBtn,
              onClick: function () { setCurrentEntry(null); },
              title: '返回存档选择',
            }, '← 存档') : null,
            h('span', { style: styles.colonyName },
              (currentColony ? '🪐 ' + (currentColony.title || currentColony.name || '殖民地') : '🗂 存档')),
          ),
          currentColony ? h(CanvasView, {
            key: currentKey,
            buildings: buildings,
            wires: bucket.wires,
            signalLevels: signalLevelByWire,
            runtimeState: runtimeSnap,
            signalPulses: signalPulseRef.current,
            signalPulseVersion: signalPulseVersion,
            placing: placing,
            placeType: placeType,
            connectKind: connectKind,
            connectFrom: connectFrom,
            selectedId: selectedId,
            selectedWireId: selectedWireId,
            initialCamera: bucket.camera || EMPTY_BUCKET.camera,
            focus: focus,
            focusSeq: focusSeq,
            onTogglePlacing: function () { setPlacing(false); },
            onPlace: function (tile) {
              const def = REGISTRY.types[placeType] || REGISTRY.types['session.building'];
              const overlap = buildings.some(function (b) {
                return tile.x < b.x + b.w && tile.x + def.w > b.x
                  && tile.y < b.y + b.h && tile.y + def.h > b.y;
              });
              if (overlap) {
                setHint('❌ 位置被占用（红色占位），换个格子再放');
                return;
              }
              updateBucket({
                placed: bucket.placed.concat([{
                  id: 'placed-' + Date.now(),
                  typeId: placeType,
                  x: tile.x, y: tile.y, w: def.w, h: def.h,
                }]),
              });
            },
            onSelect: function (id) { setSelectedId(id); setSelectedWireId(null); },
            onSelectWire: function (id) { setSelectedWireId(id); setSelectedId(null); },
            onSelectMany: function (ids) { setSelectedIds(ids); if (ids.length === 0) setSelectedId(null); },
            tool: tool,
            selectedIds: selectedIds,
            blueprintRequest: blueprintRequest,
            onCancelTool: function () { setTool('none'); setSelectedIds([]); },
            onMoveBlocked: function () { setHint('❌ 目标位置被占用，建筑留在原位'); },
            onBuildingMove: moveBuilding,
            onBuildingMoveMany: function (entries) {
              updateBucket({
                placed: bucket.placed.map(function (b) {
                  const e = entries.filter(function (en) { return en.id === b.id; })[0];
                  return e ? Object.assign({}, b, { x: e.x, y: e.y }) : b;
                }),
              });
            },
            onCutWireIds: function (ids) {
              const drop = {};
              ids.forEach(function (id) { drop[id] = true; });
              const next = bucket.wires.filter(function (w) { return !drop[w.id]; });
              updateBucket({ wires: next });
              setWires(next);
              if (selectedWireId && drop[selectedWireId]) setSelectedWireId(null);
            },
            onDeconstruct: function (ids) { deconstructIds(ids); },
            onDeployBlueprint: function (bp) {
              const stamp = Date.now();
              const idMap = {};
              const newPlaced = bp.buildings.map(function (b, i) {
                const id = 'placed-' + stamp + '-' + i;
                idMap[i] = id;
                return {
                  id: id,
                  typeId: b.typeId,
                  x: bp.ox + b.dx,
                  y: bp.oy + b.dy,
                  w: b.w,
                  h: b.h,
                  config: b.config ? Object.assign({}, b.config) : undefined,
                };
              });
              const newWires = bp.wires.map(function (w, i) {
                return { id: 'wire-' + stamp + '-' + i, kind: w.kind, from: idMap[w.fromIdx], to: idMap[w.toIdx] };
              });
              updateBucket({
                placed: bucket.placed.concat(newPlaced),
                wires: bucket.wires.concat(newWires),
              });
              setWires(bucket.wires.concat(newWires));
              setHint('蓝图已部署：' + newPlaced.length + ' 座建筑 · ' + newWires.length + ' 条管线');
            },
            onCameraChange: persistCamera,
            onConnectClick: handleConnectClick,
            onConnectCancelFrom: function () { setConnectFrom(null); },
            onConnectCancel: function () { setConnectKind(null); setConnectFrom(null); },
            onBuildingDoubleClick: function (b) {
              // V7.2：双击 = 打开殖民地原生对话窗口（不再跳转 DSH 主视图；
              // 显式跳转保留在弹窗底部按钮 / 概览面板）
              if (b.row) setDialogSessionId(b.row.id);
              else setHint('该建筑未绑定会话');
            },
          },
           h('div', { style: styles.quickMenu },
              h('button', {
                style: styles.quickBtn,
                onClick: function () {
                  if (pendingRows.length) focusSession(pendingRows[0]);
                  else setHint('当前没有待决策会话');
                },
                title: '待决策会话：定位第一个',
              }, '🚨 决策' + (counts.pending ? ' ' + counts.pending : '')),
              h('button', {
                style: styles.quickBtn,
                onClick: function () { setSideVisible(function (v) { return !v; }); },
                title: '显示 / 隐藏右上概览',
              }, sideVisible ? '👁 概览 ✓' : '👁 概览'),
            ),
            h('div', { style: styles.hudStack },
              h(HudOverlay, {
                colonyName: currentColony ? (currentColony.title || currentColony.name || '殖民地') : '',
                counts: {
                  sessions: rowsFor.length,
                  running: rowsFor.filter(function (r) { return r.running && !r.pendingInteraction; }).length,
                  pending: rowsFor.filter(function (r) { return Boolean(r.pendingInteraction); }).length,
                  failed: rowsFor.filter(function (r) { return r.failed; }).length,
                  done: rowsFor.filter(function (r) { return r.completed && !r.running; }).length,
                  archived: archived,
                },
                token: Object.assign({}, tokenStats, { rate: tokenRate, tri: tokenTri }),
                credits: credits,
              }),
              h(AlertsOverlay, {
                items: pendingRows.map(function (r) { return { row: r, kind: 'pending' }; })
                  .concat(rowsFor.filter(function (r) { return r.failed; })
                    .map(function (r) { return { row: r, kind: 'failed' }; })),
                onFocus: focusSession,
              }),
            ),
            h(WireColumn, {
              connectKind: connectKind,
              onPickWire: function (kind) {
                setConnectKind(function (prev) { return prev === kind ? null : kind; });
                setConnectFrom(null);
                setPlacing(false);
                setSelectedId(null);
              },
            }),
            h(BuildBar, {
              placeType: placeType,
              placing: placing,
              connectKind: connectKind,
              onExitPlacing: function () { setPlacing(false); },
              onPickType: function (typeId) {
                setPlaceType(typeId);
                setPlacing(true);
                setConnectKind(null);
                setConnectFrom(null);
                setSelectedId(null);
              },
              onPickWire: function (kind) {
                setConnectKind(function (prev) { return prev === kind ? null : kind; });
                setConnectFrom(null);
                setPlacing(false);
                setSelectedId(null);
              },
            }),
            h('div', { style: styles.toolBar },
              [
                { id: 'select', icon: '⬚', label: '框选', hint: '拖框多选建筑，可群移' },
                { id: 'deconstruct', icon: '⛏', label: '拆除', hint: '框选批量拆除（已认领会话连文件真删除）' },
                { id: 'cutwire', icon: '✂', label: '剪线', hint: '划过即断，适配所有管线图层' },
                { id: 'blueprint', icon: '📋', label: '蓝图', hint: '框选复制 → 挪位 → 点击部署' },
              ].map(function (t) {
                const active = tool === t.id;
                return h('button', {
                  key: t.id,
                  title: t.hint + (active ? '（ESC / 右键退出）' : ''),
                  style: active ? [styles.toolBtn, styles.toolBtnActive] : styles.toolBtn,
                  onClick: function () {
                    setTool(function (prev) { return prev === t.id ? 'none' : t.id; });
                    setSelectedIds([]);
                    setPlacing(false);
                    setConnectKind(null);
                    setConnectFrom(null);
                    setSelectedId(null);
                    setSelectedWireId(null);
                  },
                },
                  h('span', { style: styles.toolBtnIcon }, t.icon),
                  h('span', { style: styles.toolBtnLabel }, t.label),
                );
              }),
            ),
            h(InfoPanel, {
              target: infoTarget,
              rows: rowsFor,
              statsBySession: tokenStats ? tokenStats.perSession : null,
              onClose: function () { setSelectedId(null); setPlacing(false); },
              onBind: function (placedId, sessionId) {
                updateBucket({
                  placed: bucket.placed.map(function (b) {
                    return b.id === placedId
                      ? Object.assign({}, b, { boundSessionId: sessionId })
                      : b;
                  }),
                });
              },
              onDemolish: function (placedId) { demolishPlaced(placedId); },
              onConfig: function (placedId, key, value) {
                updateBucket({
                  placed: bucket.placed.map(function (b) {
                    if (b.id !== placedId) return b;
                    const cfg = Object.assign({}, b.config || {});
                    if (value === '' || value === undefined) delete cfg[key]; else cfg[key] = value;
                    return Object.assign({}, b, { config: cfg });
                  }),
                });
              },
              sessionConfigs: bucket.sessionConfigs || {},
              wires: bucket.wires,
              buildingsById: buildingsById,
              placedById: placedById,
              onSessionConfig: function (sessionId, key, value) {
                const cur = (bucket.sessionConfigs || {})[sessionId] || {};
                updateBucket({
                  sessionConfigs: Object.assign({}, bucket.sessionConfigs, {
                    [sessionId]: Object.assign({}, cur, { [key]: value }),
                  }),
                });
              },
              presets: presets,
              providers: providersState,
              modelOptions: modelOptions,
              onArchiveSession: function (sessionId) {
                const ui = state.uiWorkspace;
                if (!ui || !ui.archiveSession) { setHint('归档服务不可用'); return; }
                Promise.resolve(ui.archiveSession(sessionId)).then(function () {
                  setHint('会话已归档（可在 DSH 侧栏恢复）');
                }).catch(function (err) {
                  setHint('归档失败：' + String((err && err.message) || err));
                });
              },
              onDeleteSession: function (sessionId) {
                const ui = state.uiWorkspace;
                if (!ui || !ui.archiveSession) { setHint('归档服务不可用'); return; }
                Promise.resolve(ui.archiveSession(sessionId, { stopActivity: true })).then(function () {
                  setHint('会话已删除（归档制：可在 DSH 侧栏恢复）');
                }).catch(function (err) {
                  setHint('删除失败：' + String((err && err.message) || err));
                });
              },
              onSendSession: function (sessionId) {
                const scfg = (bucket.sessionConfigs || {})[sessionId] || {};
                const text = scfg.prompt;
                if (!text) { setHint('未配置输入提示词（会话配置里填写）'); return; }
                sendPrompt(sessionId, text, parseModelSpec(scfg.model) || connectedModelSpec(sessionId));
              },
              onStartPlaced: function (placedId) {
                activatePlaced(placedById[placedId]);
              },
              onFocusBuilding: function (id) { focusBuildingById(id); },
              onDismissSession: function (sessionId) {
                const cur = (currentKey && saves[currentKey]) || EMPTY_BUCKET;
                updateBucket({
                  dismissedSessionIds: (cur.dismissedSessionIds || []).concat([sessionId]),
                });
                setSelectedId(null);
              },
              onOpenDialog: function (id) { setDialogSessionId(id); },
              onProbeModel: function (placedId) {
                apiManual('probe', currentKey, placedId).then(function (res) {
                  setHint(res && res.ok ? '🛰 探测已请求（结果经运行态返回）' : '探测失败：' + String((res && res.hint) || ''));
                  fetchState(true);
                });
              },
              onResetRunMode: function (placedId) {
                apiManual('reset', currentKey, placedId).then(function (res) {
                  setHint(res && res.ok ? '♻️ 已复原（自动化可再次激活）' : '复原失败');
                  fetchState(true);
                });
              },
              runtimeState: runtimeSnap,
              onPortConfig: function (placedId, patchMap) {
                updateBucket({
                  placed: bucket.placed.map(function (bb) {
                    if (bb.id !== placedId) return bb;
                    const cfg = Object.assign({}, bb.config);
                    const ports = Object.assign({}, cfg.ports);
                    Object.keys(patchMap).forEach(function (portId) {
                      ports[portId] = Object.assign({}, ports[portId] || {}, patchMap[portId]);
                    });
                    cfg.ports = ports;
                    return Object.assign({}, bb, { config: cfg });
                  }),
                });
              },
              onUpdateWire: function (wireId, patch) {
                updateBucket({
                  wires: bucket.wires.map(function (w) {
                    return w.id === wireId ? Object.assign({}, w, patch) : w;
                  }),
                });
                setWires(bucket.wires.map(function (w) {
                  return w.id === wireId ? Object.assign({}, w, patch) : w;
                }));
              },
              wireContentOf: wireContentOf,
              onEditPromptSource: function (srcId, text) {
                updateBucket({
                  placed: bucket.placed.map(function (b) {
                    return b.id === srcId
                      ? Object.assign({}, b, { config: Object.assign({}, b.config, { text: text }) })
                      : b;
                  }),
                });
              },
              childrenIdx: childrenIdx,
              onUnclaimSlot: function (slotId) {
                updateBucket({
                  placed: bucket.placed.map(function (b) {
                    if (b.id !== slotId || !b.config) return b;
                    const cfg = Object.assign({}, b.config, { childId: undefined });
                    return Object.assign({}, b, { config: cfg });
                  }),
                });
                setHint('槽位已解除认领');
              },
              onBlueprintFromSelection: function () {
                setTool('blueprint');
                setBlueprintRequest({ ids: selectedIds.slice(), nonce: Date.now() });
              },
              onDeconstructSelection: function () { deconstructIds(selectedIds.slice()); },
              onClearSelection: function () { setSelectedIds([]); },
              onCutWire: function (wireId) {
                const next = bucket.wires.filter(function (w) { return w.id !== wireId; });
                updateBucket({ wires: next });
                setSelectedWireId(null);
              },
              onOpenSession: openSessionRow,
            }),
            h(SessionOverlay, {
              visible: sideVisible,
              rows: rowsFor,
              wires: bucket.wires,
              selectedId: selectedId,
              onPick: focusSession,
              hint: hint,
            }),
            dialogSessionId && dialogRow ? (function () {
              const nativeReady = Boolean(props.SessionProvider && props.renderSlot);
              const dialogRef = dialogRefs[dialogSessionId] || null;
              return h('div', { style: styles.dialogBackdrop },
                h('div', { style: styles.dialogPanel },
                  h('div', { style: styles.dialogHeader },
                    h('span', { style: styles.infoTitle },
                      '💬 ' + (dialogRow.title || '(未命名会话)')),
                    h('button', {
                      style: styles.buildClose,
                      onClick: closeDialog,
                    }, '✕')),
                  nativeReady
                    ? h('div', { style: styles.dialogNativeBody },
                        dialogRef
                          ? h(DialogErrorBoundary, null,
                              h(props.SessionProvider, { session: dialogRef },
                                props.renderSlot('colony.session.stage', {})))
                          : h('div', { style: styles.islandHint },
                              '正在连接会话体…（retain + conversation facet）'))
                    : h('div', { style: styles.dialogBody },
                        dialogMessages.length === 0
                          ? h('div', { style: styles.islandHint }, '（暂无消息记录）')
                          : dialogMessages.map(function (m, i) {
                              const isUser = m.type === 'user';
                              const isTool = m.type === 'tool';
                              const isError = m.type === 'error';
                              return h('div', {
                                key: i,
                                style: isUser ? styles.dialogMsgUser : styles.dialogMsgAssistant,
                              },
                                h('div', { style: styles.dialogMsgRole },
                                  isUser ? '用户' : isError ? '⚠' : isTool ? '🔧 工具' : '助手'),
                                h('div', {
                                  style: [styles.dialogMsgText, isTool || isError ? { opacity: 0.75, fontSize: 12 } : null],
                                }, m.text));
                            })),
                  h('div', { style: styles.dialogFooter },
                    h('span', { style: styles.islandHint },
                      nativeReady
                        ? '原生会话视图（embedded）· 完整输入 / 审批 / 提问卡片'
                        : '当前状态：' + statusBadge(dialogRow)[0] + ' · 每 2 秒刷新'),
                    h('button', {
                      style: styles.buildBtn,
                      onClick: function () { openSessionRow(dialogRow); },
                    }, '在 DSH 中打开完整会话 ↗')),
                ));
            })() : null,
          ) : h(SavesScreen, {
            onSyncDisk: function () {
              fetchState(true);
              setHint('🔄 已从磁盘重读存档');
            },
            colonies: colonies,
            rows: rows,
            onEnter: function (ws, key) { setCurrentEntry({ ws: ws, key: key }); },
          }),
        ),
      );
    }
export { Body };

