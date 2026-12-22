/** DSH殖民地 V7.1 — saves screen → colony page; pop-up build menu; floating context info panel.
 *  V7.1 会话探测细化：useSessions 的 byId 行是 SessionSummary，只含 Host 清单的 running；
 *  pendingInteraction（approval / plan-review / question）/ completionUnread / completionFailed /
 *  runningSubagentCount 分别在 useSessionStatus 快照与 projectionsBySession.subagentCatalog
 *  里（官方 tree.ts 的 sessionNode 同款口径），合并后才算"看得见决策态"。
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-colony',
  factory(require) {
    try {
      window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, { loaded: true });
    } catch (e) { /* ignore */ }
    const React = require('react');
    const h = React.createElement;

    const state = { services: [], uiWorkspace: null, layout: null, t: null, remote: null, sessionsSvc: null, workspaces: null, providers: [] };

    const DICT = {
      zh: {
        'hud.sessions': '会话总数', 'hud.done': '已完成', 'hud.unfinished': '未完成', 'hud.aborted': '中止',
        'hud.running': '运行中',
        'cat.session': '会话', 'cat.processor': '处理器', 'cat.resource': '资源', 'cat.logic': '逻辑', 'cat.container': '容器',
        'quick.side': '概览',
      },
      en: {
        'hud.sessions': 'Sessions', 'hud.done': 'Completed', 'hud.unfinished': 'In progress', 'hud.aborted': 'Aborted',
        'hud.running': 'Running',
        'cat.session': 'Sessions', 'cat.processor': 'Processors', 'cat.resource': 'Resources', 'cat.logic': 'Logic', 'cat.container': 'Containers',
        'quick.side': 'Overview',
      },
    };

    function tr(key, fallback) {
      try {
        const t = state.t;
        if (!t) return fallback;
        const s = t(key);
        return typeof s === 'string' && s ? s : fallback;
      } catch (error) {
        return fallback;
      }
    }

    const BRIDGE = { rev: 0, lastWrite: 0, writeTimer: 0 };

    function uuid() {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      });
    }

    /* ---------- persistent layout (per-save buckets) ---------- */

    const LS_KEY = 'dsh.colony.layout.v2';
    const EMPTY_BUCKET = { placed: [], overrides: {}, wires: [], sessionConfigs: {}, dismissedSessionIds: [], camera: { x: 3, y: 2, zoom: 28 } };
    const DEMO_KEY = 'dsh.colony.demo.v3';

    /** 🌱 实战示例 v3（条件电平 if/else，ADR-0045）：客户端权威写入。
     *  🚦手动开关⚡ / 💬主会话完成⚡ → 🛰 探测主模型A（判定电平保持：可用=高/不可用=低）
     *  → ⚡条件线 → 🔀 切换器(条件电平)：高=放行上口(模型A)，低=放行下口(模型B)
     *  → 下游主会话 selectModel 原地切模型。 */
    function buildDemoBucketV2() {
      return Object.assign({}, EMPTY_BUCKET, {
        placed: [
          { id: 'demo-model-a', typeId: 'resource.model', x: 1, y: 0, w: 1, h: 1, config: { model: 'deepseek/deepseek-chat' } },
          { id: 'demo-model-b', typeId: 'resource.model', x: 1, y: 6, w: 1, h: 1, config: { model: 'deepseek/deepseek-reasoner' } },
          { id: 'demo-switch-manual', typeId: 'logic.switch', x: 1, y: 3, w: 1, h: 1, config: {} },
          { id: 'demo-probe', typeId: 'probe.model', x: 4, y: 2, w: 1, h: 1, config: { trigger: '不可用时' } },
          { id: 'demo-switch2', typeId: 'logic.switch2', x: 7, y: 2, w: 2, h: 2, config: { mode: '条件电平' } },
          { id: 'demo-session-main', typeId: 'session.building', x: 12, y: 2, w: 2, h: 2, config: { prompt: '请用一句话报告你当前使用的模型。', model: 'deepseek/deepseek-chat' } },
        ],
        overrides: {},
        wires: [
          { id: 'demo-w01', kind: 'signal', from: 'demo-switch-manual', to: 'demo-probe' },
          { id: 'demo-w02', kind: 'signal', from: 'demo-session-main', to: 'demo-probe' },
          { id: 'demo-w03', kind: 'model', from: 'demo-model-a', to: 'demo-probe' },
          { id: 'demo-w04', kind: 'signal', from: 'demo-probe', to: 'demo-switch2' },
          { id: 'demo-w05', kind: 'model', from: 'demo-model-a', to: 'demo-switch2' },
          { id: 'demo-w06', kind: 'model', from: 'demo-model-b', to: 'demo-switch2' },
          { id: 'demo-w07', kind: 'model', from: 'demo-switch2', to: 'demo-session-main' },
          { id: 'demo-w08', kind: 'model', from: 'demo-model-a', to: 'demo-session-main' },
        ],
        sessionConfigs: {},
      });
    }

    function normalizeSaves(raw) {
      const out = {};
      const src = (raw && typeof raw === 'object') ? raw : {};
      Object.keys(src).forEach(function (wsId) {
        const b = src[wsId] || {};
        out[wsId] = {
          placed: Array.isArray(b.placed) ? b.placed : [],
          overrides: (b.overrides && typeof b.overrides === 'object' && !Array.isArray(b.overrides)) ? b.overrides : {},
          wires: Array.isArray(b.wires) ? b.wires : [],
          sessionConfigs: (b.sessionConfigs && typeof b.sessionConfigs === 'object' && !Array.isArray(b.sessionConfigs)) ? b.sessionConfigs : {},
          dismissedSessionIds: Array.isArray(b.dismissedSessionIds) ? b.dismissedSessionIds : [],
          camera: (b.camera && typeof b.camera.zoom === 'number') ? b.camera : EMPTY_BUCKET.camera,
        };
      });
      return out;
    }

    const VIEW_KEY = 'dsh.colony.view.v1';

    /** 纯视图态（相机 / 已忽略会话）：Host schema 不收，按浏览器本地保存 */
    function readViewOverlay() {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(VIEW_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch (error) { return {}; }
    }

    /** Host 存档 + 视图态叠加 = 客户端工作副本（内存只是 Host 的镜像） */
    function adoptHostSaves(hostSaves) {
      const overlay = readViewOverlay();
      const out = {};
      Object.keys(hostSaves || {}).forEach(function (k) {
        const b = hostSaves[k] || {};
        const ov = overlay[k] || {};
        const camera = (ov.camera && typeof ov.camera.zoom === 'number')
          ? ov.camera
          : ((b.camera && typeof b.camera.zoom === 'number') ? b.camera : EMPTY_BUCKET.camera);
        out[k] = Object.assign({}, b, {
          dismissedSessionIds: Array.isArray(ov.dismissedSessionIds)
            ? ov.dismissedSessionIds
            : (Array.isArray(b.dismissedSessionIds) ? b.dismissedSessionIds : []),
          camera: camera,
        });
      });
      return out;
    }

    function writeViewOverlay(savesMap) {
      const overlay = {};
      Object.keys(savesMap).forEach(function (k) {
        const b = savesMap[k] || {};
        overlay[k] = {
          dismissedSessionIds: Array.isArray(b.dismissedSessionIds) ? b.dismissedSessionIds : [],
          camera: (b.camera && typeof b.camera.zoom === 'number') ? b.camera : EMPTY_BUCKET.camera,
        };
      });
      try { window.localStorage.setItem(VIEW_KEY, JSON.stringify(overlay)); } catch (error) { /* ignore */ }
    }

    /* ---------- object registry ---------- */

    const REGISTRY = {
      categories: [
        { id: 'session', label: '会话', icon: '💬' },
        { id: 'processor', label: '处理器', icon: '⚗️' },
        { id: 'resource', label: '资源', icon: '📦' },
        { id: 'logic', label: '逻辑', icon: '🔌' },
        { id: 'container', label: '容器', icon: '🗄' },
      ],
      types: {
        'session.building': { category: 'session', label: '会话建筑', desc: '会话的化身。启动即创建真实会话并认领，连线装配提示词与模型。', emoji: '💬', w: 2, h: 2, color: '#6fa3d8', fillTop: '#152a3d', fill: '#10202f', bindable: true, ports: { in: [{ kind: 'prompt', label: '提示词消费' }, { kind: 'skill', label: 'Skill接入' }, { kind: 'model', label: '模型接入' }, { kind: 'preset', label: '预设接入' }, { kind: 'sessionRef', label: '并行感知', inject: true, defaultTemplate: '存在一个并行会话:{sessionId}({status}),意图:{intent},最近改动:{files}', placeholders: ['sessionId', 'status', 'intent', 'files'] }, { kind: 'subagentSlot', label: '子代理槽' }, { kind: 'signal', label: '触发信号' }], out: [{ kind: 'signal', label: '完成信号' }, { kind: 'sessionRef', label: '会话引用' }] }, multiIn: ['prompt', 'subagentSlot'] },
        'processor.promptList': { category: 'processor', label: '清单合成', desc: '把多路提示词按连线顺序折叠成编号清单。', emoji: '⚗️', w: 2, h: 2, color: '#b07fd8', fillTop: '#2a1d3f', fill: '#1f1632', ports: { in: ['prompt'], out: ['prompt'] }, multiIn: ['prompt'] },
        'processor.direct': { category: 'processor', label: '直接拼接', desc: '把多路提示词按连线顺序直接拼成一段。', emoji: '🔗', w: 2, h: 2, color: '#b07fd8', fillTop: '#2a1d3f', fill: '#1f1632', ports: { in: ['prompt'], out: ['prompt'] }, multiIn: ['prompt'] },
        'processor.template': { category: 'processor', label: '模板插槽', desc: '按 {1} {2} 占位把多路提示词填进模板。', emoji: '🗂️', w: 2, h: 2, color: '#b07fd8', fillTop: '#2a1d3f', fill: '#1f1632', ports: { in: ['prompt'], out: ['prompt'] }, multiIn: ['prompt'] },
        'processor.section': { category: 'processor', label: '分节合成', desc: '给每路输入配一个分节标题，合成带小节的文稿。', emoji: '🧩', w: 2, h: 2, color: '#b07fd8', fillTop: '#2a1d3f', fill: '#1f1632', ports: { in: ['prompt'], out: ['prompt'] }, multiIn: ['prompt'] },
        'resource.prompt': { category: 'resource', label: '提示词', desc: '存放一段提示词文本，经连线供下游取用。', emoji: '📝', w: 1, h: 1, color: '#7fd8a8', fillTop: '#1d3f2f', fill: '#16322a', ports: { in: ['prompt'], out: ['prompt'] } },
        'resource.skill': { category: 'resource', label: 'Skill', desc: '声明一个 Skill 名称，连线供会话建筑接入。', emoji: '🎯', w: 1, h: 1, color: '#d8c07f', fillTop: '#3f351d', fill: '#322b16', ports: { out: ['skill'] } },
        'resource.model': { category: 'resource', label: '模型', desc: '在配置中选定模型，连线供会话与探测建筑取用。', emoji: '⚡', w: 1, h: 1, color: '#e0a63c', fillTop: '#3f2f1d', fill: '#322616', ports: { out: ['model'] } },
        'resource.preset': { category: 'resource', label: '预设', desc: '声明 agentPreset 预设 ID，连线供会话建筑接入。', emoji: '🧬', w: 1, h: 1, color: '#7fb8d8', fillTop: '#1d2f3f', fill: '#162832', ports: { out: ['preset'] } },
        'logic.and': { category: 'logic', label: '与门', desc: '全部信号输入同为高电平时才放电。', emoji: '∧', w: 1, h: 1, color: '#58c470', fillTop: '#1d3f24', fill: '#16321e', ports: { in: [{ kind: 'signal', label: '信号入' }], out: [{ kind: 'signal', label: '信号出' }] }, multiIn: ['signal'] },
        'logic.or': { category: 'logic', label: '或门', desc: '任一信号输入为高电平即放电。', emoji: '∨', w: 1, h: 1, color: '#58c470', fillTop: '#1d3f24', fill: '#16321e', ports: { in: [{ kind: 'signal', label: '信号入' }], out: [{ kind: 'signal', label: '信号出' }] }, multiIn: ['signal'] },
        'logic.not': { category: 'logic', label: '非门', desc: '信号输入为低电平时放电，取反放行。', emoji: '¬', w: 1, h: 1, color: '#58c470', fillTop: '#1d3f24', fill: '#16321e', ports: { in: [{ kind: 'signal', label: '信号入' }], out: [{ kind: 'signal', label: '信号出' }] }, multiIn: ['signal'] },
        'logic.delay': { category: 'logic', label: '延时器', desc: '信号到达后按配置延时数秒再放电。', emoji: '⏱️', w: 1, h: 1, color: '#58c470', fillTop: '#1d3f24', fill: '#16321e', ports: { in: [{ kind: 'signal', label: '信号入' }], out: [{ kind: 'signal', label: '信号出' }] }, multiIn: ['signal'] },
        'logic.counter': { category: 'logic', label: '计数器', desc: '累计信号边沿，数到目标计数放电一次。', emoji: '🔢', w: 1, h: 1, color: '#58c470', fillTop: '#1d3f24', fill: '#16321e', ports: { in: [{ kind: 'signal', label: '信号入' }], out: [{ kind: 'signal', label: '信号出' }] }, multiIn: ['signal'] },
        'logic.switch': { category: 'logic', label: '手动开关', desc: '手动拨动开关，决定是否向信号线放电。', emoji: '🎚️', w: 1, h: 1, color: '#58c470', fillTop: '#1d3f24', fill: '#16321e', ports: { out: ['signal'] } },
        'logic.switch2': { category: 'logic', label: '切换器', desc: '两路内容任选其一放行：第 N 根信号线放行第 N 路。', emoji: '🔀', w: 2, h: 2, color: '#58c470', fillTop: '#1d3f24', fill: '#16321e', ports: {
          in: [
            { kind: 'any', x: 0, y: 0.25, label: '内容 1' },
            { kind: 'any', x: 0, y: 0.75, label: '内容 2' },
            { kind: 'signal', x: 0, y: 0.5, label: '触发信号' },
          ],
          out: [{ kind: 'any', x: 1, y: 0.5, label: '放行输出' }],
        }, multiIn: ['prompt', 'signal', 'any'] },
        'probe.model': { category: 'logic', label: '模型可用探测', desc: '信号边沿或手动按钮启动探测，对照模型目录判活；判定结果保持为电平（可用=高/不可用=低）供条件线实时读取。', emoji: '🛰', w: 1, h: 1, color: '#8fb4d8', fillTop: '#1d2a3f', fill: '#162032', ports: { in: [{ kind: 'model', label: '被测模型' }, { kind: 'signal', label: '启动探测' }], out: [{ kind: 'signal', label: '判定电平' }] }, multiIn: ['signal'] },
        'sensor.file': { category: 'logic', label: '文件变更传感器', desc: '轮询观察会话的文件快照，变更即放电。', emoji: '📄', w: 1, h: 1, color: '#8fb4d8', fillTop: '#1d2a3f', fill: '#162032', bindable: true, ports: { out: [{ kind: 'signal', label: '触发信号' }] } },
        'sensor.test': { category: 'logic', label: '测试失败传感器', desc: '捕获测试失败事件，失败即向信号线放电。', emoji: '❌', w: 1, h: 1, color: '#8fb4d8', fillTop: '#1d2a3f', fill: '#162032', bindable: true, ports: { out: [{ kind: 'signal', label: '触发信号' }] } },
        'sensor.session': { category: 'logic', label: '会话状态传感器', desc: '观察会话状态，达成触发条件即放电。', emoji: '📡', w: 1, h: 1, color: '#8fb4d8', fillTop: '#1d2a3f', fill: '#162032', bindable: true, ports: { in: ['sessionRef'], out: [{ kind: 'signal', label: '触发信号' }] } },
        'container.subagentSlot': { category: 'session', label: '子代理槽', desc: '规定会话可派生的子代理：配模型与附加指令；派生的子代理会认领到这里。', emoji: '🤖', w: 1, h: 1, color: '#6fd8d8', fillTop: '#1d3f3f', fill: '#163232', ports: {
          in: [
            { kind: 'prompt', label: '任务指令' },
            { kind: 'model', label: '模型接入' },
            { kind: 'signal', label: '派生信号' },
          ],
          out: [
            { kind: 'subagentSlot', label: '接入会话' },
            { kind: 'signal', label: '完成信号' },
          ],
        }, multiIn: ['prompt', 'model', 'signal'] },
        'container.config': { category: 'container', label: '配置器', desc: '按变量名保存一份配置，供下游装配取用。', emoji: '🎛️', w: 1, h: 1, color: '#6fd8d8', fillTop: '#1d3f3f', fill: '#163232', ports: { in: ['prompt', 'signal'], out: ['prompt'] } },
        'container.reader': { category: 'container', label: '读取器', desc: '按变量名读取配置值，连线供下游装配。', emoji: '📤', w: 1, h: 1, color: '#6fd8d8', fillTop: '#1d3f3f', fill: '#163232', ports: { in: ['prompt', 'signal'], out: ['prompt'] } },
        'container.globalSkill': { category: 'container', label: '全局 Skill', desc: '引用全局可用 Skill，连线供会话建筑接入。', emoji: '🌐', w: 1, h: 1, color: '#6fd8d8', fillTop: '#1d3f3f', fill: '#163232', ports: { out: ['skill'] } },
      },
    };

    // 端口声明归一化：字符串 → {kind, x, y}（x/y 为建筑内分数坐标；缺省自动均布）
    Object.keys(REGISTRY.types).forEach(function (tid) {
      const t = REGISTRY.types[tid];
      if (!t.ports) return;
      ['in', 'out'].forEach(function (side) {
        const arr = (t.ports[side] || []).map(function (p) {
          return typeof p === 'string'
            ? { kind: p }
            : Object.assign({}, p);
        });
        const n = Math.max(arr.length, 1);
        arr.forEach(function (p, i) {
          if (typeof p.x !== 'number') p.x = side === 'out' ? 1 : 0;
          if (typeof p.y !== 'number') p.y = (i + 1) / (n + 1);
        });
        t.ports[side] = arr;
        if (side === 'in') t.portsIn = arr;
        else t.portsOut = arr;
      });
    });

    const WIRE_KINDS = {
      prompt: { label: '提示词', color: '#7fd8a8', dash: [], width: 2 },
      skill: { label: 'Skill', color: '#d8c07f', dash: [], width: 2 },
      model: { label: '模型', color: '#e0a63c', dash: [], width: 3 },
      preset: { label: '预设', color: '#7fb8d8', dash: [], width: 2 },
      sessionRef: { label: '会话引用', color: '#b07fd8', dash: [4, 4], width: 1.5 },
      subagentSlot: { label: '子代理槽', color: '#6fd8d8', dash: [], width: 3 },
      signal: { label: '信号', color: '#58c470', dash: [6, 4], width: 1.5 },
    };

    const CONFIG_FIELDS = {
      'resource.prompt': [{ key: 'text', label: '提示词内容', type: 'textarea' }],
      'processor.promptList': [{ key: 'format', label: '编号格式', type: 'select', options: ['1. 2. 3.', '① ② ③', 'A. B. C.'] }],
      'processor.direct': [{ key: 'sep', label: '拼接分隔符', type: 'text', placeholder: '如：\\n' }],
      'processor.template': [{ key: 'template', label: '模板（{1} {2} 占位）', type: 'textarea' }],
      'processor.section': [{ key: 'sections', label: '分节标题（每行一个）', type: 'textarea' }],
      'resource.skill': [{ key: 'name', label: 'Skill 名称', type: 'text' }],
      'resource.model': [{ key: 'model', label: '模型（提供商枚举）', type: 'modelSelect' }],
      'resource.preset': [{ key: 'preset', label: '预设 ID', type: 'text' }],
      'logic.delay': [{ key: 'seconds', label: '延时（秒）', type: 'number' }],
      'logic.counter': [{ key: 'target', label: '目标计数', type: 'number' }],
      'logic.switch': [{ key: 'on', label: '输出', type: 'toggle' }],
      'container.config': [{ key: 'var', label: '变量名', type: 'text' }],
      'container.reader': [{ key: 'var', label: '变量名', type: 'text' }],
      'sensor.session': [{ key: 'trigger', label: '触发条件', type: 'select', options: ['完成', '失败', '待决策'] }],
      'sensor.file': [{ key: 'watchPath', label: '监视路径（留空=会话工作区根，工作区相对路径）', type: 'text' }],
      'container.subagentSlot': [
        { key: 'model', label: '子代理模型（派生时选用）', type: 'modelSelect' },
        { key: 'prompt', label: '附加指令（派生时转达给子代理）', type: 'textarea' },
      ],
      'probe.model': [{ key: 'trigger', label: '触发条件', type: 'select', options: ['可用时', '不可用时'] }],
      'logic.switch2': [{ key: 'mode', label: '切换模式', type: 'select', options: ['信号顺序', '条件电平'] }],
    };

    const SESSION_CONFIG_FIELDS = [
      { key: 'prompt', label: '输入提示词（覆盖模板）', type: 'textarea' },
      { key: 'model', label: '模型（提供商枚举）', type: 'modelSelect' },
      { key: 'preset', label: 'agentPreset', type: 'presetSelect' },
      { key: 'runMode', label: '运行制', type: 'select', options: ['一次性', '多次性'] },
      { key: 'portMode', label: '激活端口输入', type: 'select', options: ['边沿触发', '电平：高=运行 低=停止'] },
      { key: 'trigger', label: '信号到达时', type: 'select', options: ['启动', '解锁'] },
      { key: 'awareness', label: '并行感知（与 sessionRef 连线互认）', type: 'toggle' },
    ];

    function typesOfCategory(categoryId) {
      return Object.keys(REGISTRY.types).filter(function (typeId) {
        return REGISTRY.types[typeId].category === categoryId;
      });
    }

    function searchTypes(query) {
      const q = (query || '').trim().toLowerCase();
      if (!q) return null;
      return Object.keys(REGISTRY.types).filter(function (typeId) {
        return REGISTRY.types[typeId].label.toLowerCase().indexOf(q) !== -1;
      });
    }

    function defOfBuilding(b) {
      if (!b) return null;
      if (b.kind === 'session') return REGISTRY.types['session.building'];
      if (b.kind === 'colony') return null;
      return REGISTRY.types[b.typeId] || null;
    }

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

    /* ---------- canvas scene (unchanged core from V2.5) ---------- */

    const Z_MIN = 10;
    const Z_MAX = 96;

    function roundRectPath(ctx, x, y, w, hh, r) {
      const rr = Math.min(r, w / 2, hh / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + hh, rr);
      ctx.arcTo(x + w, y + hh, x, y + hh, rr);
      ctx.arcTo(x, y + hh, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    function hash2(x, y) {
      let n = (x | 0) * 374761393 + (y | 0) * 668265263;
      n = (n ^ (n >> 13)) * 1274126177;
      return ((n ^ (n >> 16)) >>> 0) / 4294967295;
    }

    function CanvasView(props) {
      const wrapRef = React.useRef(null);
      const canvasRef = React.useRef(null);
      const cam = React.useRef({
        x: props.initialCamera.x, y: props.initialCamera.y, zoom: props.initialCamera.zoom,
      });
      const sizeRef = React.useRef({ w: 0, h: 0, dpr: 1 });
      const dirtyRef = React.useRef(true);
      const rafRef = React.useRef(0);
      const frameRef = React.useRef(0);
      const dragRef = React.useRef({ mode: 'none', id: null, grabX: 0, grabY: 0, moved: 0, lastX: 0, lastY: 0, button: 0 });
      const cursorRef = React.useRef(null);
      const cursorWorldRef = React.useRef(null);
      const placingRef = React.useRef(false);
      const placeTypeRef = React.useRef(props.placeType || 'session.building');
      const connectRef = React.useRef({ kind: props.connectKind || null, from: props.connectFrom || null });
      const dataRef = React.useRef({ buildings: [], wires: [], hasRunning: false });
      const selectedRef = React.useRef(null);
      const focusRef = React.useRef(props.focus || null);
      const [drawError, setDrawError] = React.useState(null);
      const toolRef = React.useRef('none');
      const selectedIdsRef = React.useRef([]);
      const boxRef = React.useRef(null);
      const cutPathRef = React.useRef([]);
      const cutHitRef = React.useRef({});
      const bpGhostRef = React.useRef(null);
      const pendingRef = React.useRef([]);
      const [pendingDeconstruct, setPendingDeconstruct] = React.useState([]);

      React.useEffect(function () {
        toolRef.current = props.tool || 'none';
        boxRef.current = null;
        cutPathRef.current = [];
        cutHitRef.current = {};
        bpGhostRef.current = null;
        pendingRef.current = [];
        setPendingDeconstruct([]);
        dirtyRef.current = true;
      }, [props.tool]);

      React.useEffect(function () {
        selectedIdsRef.current = props.selectedIds || [];
        dirtyRef.current = true;
      }, [props.selectedIds]);

      React.useEffect(function () {
        const req = props.blueprintRequest;
        if (!req || !req.ids || !req.ids.length) return;
        const picked = dataRef.current.buildings.filter(function (b) {
          return req.ids.indexOf(b.id) !== -1;
        });
        if (!picked.length) return;
        const ox0 = Math.min.apply(null, picked.map(function (b) { return b.x; }));
        const oy0 = Math.min.apply(null, picked.map(function (b) { return b.y; }));
        const idx = {};
        picked.forEach(function (b, i) { idx[b.id] = i; });
        const ghostW = picked.reduce(function (acc, b) { return Math.max(acc, b.x + b.w - ox0); }, 0);
        const ghostH = picked.reduce(function (acc, b) { return Math.max(acc, b.y + b.h - oy0); }, 0);
        bpGhostRef.current = {
          buildings: picked.map(function (b) {
            return { typeId: b.typeId, dx: b.x - ox0, dy: b.y - oy0, w: b.w, h: b.h, config: b.config ? Object.assign({}, b.config) : undefined };
          }),
          wires: dataRef.current.wires
            .filter(function (w) { return idx[w.from] !== undefined && idx[w.to] !== undefined; })
            .map(function (w) { return { kind: w.kind, fromIdx: idx[w.from], toIdx: idx[w.to] }; }),
          ox: ox0,
          oy: oy0,
          grabDx: ghostW / 2,
          grabDy: ghostH / 2,
          valid: true,
        };
        dirtyRef.current = true;
      }, [props.blueprintRequest]);

      React.useEffect(function () {
        placingRef.current = Boolean(props.placing);
        placeTypeRef.current = props.placeType || 'session.building';
        dirtyRef.current = true;
      }, [props.placing, props.placeType]);

      React.useEffect(function () {
        connectRef.current = { kind: props.connectKind || null, from: props.connectFrom || null };
        dirtyRef.current = true;
      }, [props.connectKind, props.connectFrom]);

      React.useEffect(function () {
        selectedRef.current = props.selectedId || null;
        dirtyRef.current = true;
      }, [props.selectedId]);

      const wireSelRef = React.useRef(null);
      React.useEffect(function () {
        wireSelRef.current = props.selectedWireId || null;
        dirtyRef.current = true;
      }, [props.selectedWireId]);

      // V7.4 信号外观：电平表 + 放电脉冲（过期时间戳表），版本号触发脏重绘与到期重绘
      const signalLevelsRef = React.useRef({});
      const signalPulsesRef = React.useRef({});
      const pulseTimerRef = React.useRef(0);
      React.useEffect(function () {
        signalLevelsRef.current = props.signalLevels || {};
        signalPulsesRef.current = props.signalPulses || {};
        dirtyRef.current = true;
        if (pulseTimerRef.current) {
          clearTimeout(pulseTimerRef.current);
          pulseTimerRef.current = 0;
        }
        let maxExp = 0;
        const pulses = signalPulsesRef.current;
        Object.keys(pulses).forEach(function (id) {
          const exp = pulses[id] || 0;
          if (exp > Date.now() && exp > maxExp) maxExp = exp;
        });
        if (maxExp) {
          pulseTimerRef.current = setTimeout(function () {
            pulseTimerRef.current = 0;
            dirtyRef.current = true;
          }, Math.max(60, maxExp - Date.now() + 80));
        }
        return undefined;
      }, [props.signalLevels, props.signalPulseVersion]);

      React.useEffect(function () {
        const levels = props.signalLevels || {};
        const pulses = props.signalPulses || {};
        dataRef.current = {
          buildings: props.buildings || [],
          wires: props.wires || [],
          hasRunning: (props.buildings || []).some(function (b) {
            return b.row && b.row.running;
          }),
          signalLevels: levels,
          hasLiveSignal: (props.wires || []).some(function (w) {
            if (w.kind !== 'signal') return false;
            if (levels[w.id] === 'high') return true;
            return (pulses[w.id] || 0) > Date.now();
          }),
        };
        dirtyRef.current = true;
      }, [props.buildings, props.wires, props.signalLevels, props.signalPulseVersion]);

      React.useEffect(function () {
        focusRef.current = props.focus || null;
      }, [props.focus]);

      React.useEffect(function () {
        const f = focusRef.current;
        if (!f) return undefined;
        const start = { x: cam.current.x, y: cam.current.y, zoom: cam.current.zoom };
        const t0 = performance.now();
        let raf = 0;
        const step = function (t) {
          const k = Math.min(1, (t - t0) / 380);
          const e = 1 - Math.pow(1 - k, 3);
          cam.current.x = start.x + (f.x - start.x) * e;
          cam.current.y = start.y + (f.y - start.y) * e;
          cam.current.zoom = start.zoom + (f.zoom - start.zoom) * e;
          dirtyRef.current = true;
          if (k < 1) {
            raf = requestAnimationFrame(step);
          } else if (props.onCameraChange) {
            props.onCameraChange(cam.current);
          }
        };
        raf = requestAnimationFrame(step);
        return function () { cancelAnimationFrame(raf); };
      }, [props.focusSeq]);

      React.useEffect(function () {
        const el = wrapRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(function () { dirtyRef.current = true; });
        ro.observe(el);
        return function () { ro.disconnect(); };
      }, []);

      React.useEffect(function () {
        const el = canvasRef.current;
        if (!el) return undefined;
        const onWheel = function (event) {
          event.preventDefault();
          const camv = cam.current;
          const size = sizeRef.current;
          const rect = el.getBoundingClientRect();
          const mx = event.clientX - rect.left;
          const my = event.clientY - rect.top;
          const wx = (mx - size.w / 2) / camv.zoom + camv.x;
          const wy = (my - size.h / 2) / camv.zoom + camv.y;
          const next = Math.min(Z_MAX, Math.max(Z_MIN, camv.zoom * Math.exp(-event.deltaY * 0.0015)));
          camv.zoom = next;
          camv.x = wx - (mx - size.w / 2) / next;
          camv.y = wy - (my - size.h / 2) / next;
          dirtyRef.current = true;
          if (props.onCameraChange) props.onCameraChange(camv);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return function () { el.removeEventListener('wheel', onWheel); };
      }, [props.onCameraChange]);

      React.useEffect(function () {
        let alive = true;
        const loop = function () {
          if (!alive) return;
          frameRef.current += 1;
          if ((dataRef.current.hasRunning || dataRef.current.hasLiveSignal)
            && frameRef.current % 4 === 0) dirtyRef.current = true;
          if (dirtyRef.current) {
            try {
              draw();
              if (drawError) setDrawError(null);
            } catch (error) {
              const msg = String((error && error.message) || error);
              try { console.error('[dsh-colony] draw failed:', msg, '\n', error && error.stack); } catch (e) { /* ignore */ }
              setDrawError(function (prev) { return prev === msg ? prev : msg; });
            }
            dirtyRef.current = false;
          }
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
        return function () {
          alive = false;
          cancelAnimationFrame(rafRef.current);
        };
      }, [drawError]);

      function toWorld(event) {
        const el = canvasRef.current;
        const size = sizeRef.current;
        const camv = cam.current;
        const rect = el.getBoundingClientRect();
        return {
          x: (event.clientX - rect.left - size.w / 2) / camv.zoom + camv.x,
          y: (event.clientY - rect.top - size.h / 2) / camv.zoom + camv.y,
        };
      }

      function hitTest(wx, wy) {
        const buildings = dataRef.current.buildings;
        for (let i = buildings.length - 1; i >= 0; i--) {
          const b = buildings[i];
          const cxw = b.x + b.w / 2;
          const cyw = b.y + b.h / 2;
          const rw = Math.min(b.w, b.h) / 2;
          const dist = Math.hypot(wx - cxw, wy - cyw);
          if (dist <= rw + 0.25) return b;
          if (wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h) return b;
        }
        return null;
      }

      function segDist(px, py, ax, ay, bx, by) {
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      }

      function hitTestWire(wx, wy) {
        const byId = {};
        dataRef.current.buildings.forEach(function (b) { byId[b.id] = b; });
        const z = cam.current.zoom;
        const camv = cam.current;
        const W = sizeRef.current.w;
        const H = sizeRef.current.h;
        const sx = (wx - camv.x) * z + W / 2;
        const sy = (wy - camv.y) * z + H / 2;
        const threshold = 6;
        const wires = dataRef.current.wires;
        for (let i = wires.length - 1; i >= 0; i--) {
          const wire = wires[i];
          const from = byId[wire.from];
          const to = byId[wire.to];
          if (!from || !to) continue;
          const anchors = wireAnchors(wire, byId, wires);
          if (!anchors) continue;
          const a = anchors.a;
          const c = anchors.c;
          const ax = (a.x - camv.x) * z + W / 2;
          const ay = (a.y - camv.y) * z + H / 2;
          const cx = (c.x - camv.x) * z + W / 2;
          const cy = (c.y - camv.y) * z + H / 2;
          const dx = Math.max(40, Math.abs(cx - ax) * 0.45);
          const c1x = ax + dx + (wire.ch || 0) * 0.4 * z;
          const c2x = cx - dx;
          let prevX = ax;
          let prevY = ay;
          for (let s = 1; s <= 24; s++) {
            const t = s / 24;
            const mt = 1 - t;
            const px = mt * mt * mt * ax + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * cx;
            const py = mt * mt * mt * ay + 3 * mt * mt * t * ay + 3 * mt * t * t * cy + t * t * t * cy;
            if (segDist(sx, sy, prevX, prevY, px, py) <= threshold) return wire;
            prevX = px;
            prevY = py;
          }
        }
        return null;
      }

      /** 管线的世界坐标折线（与 hitTestWire 同一贝塞尔采样） */
      function wirePolylineWorld(wire, byId) {
        const anchors = wireAnchors(wire, byId, dataRef.current.wires);
        if (!anchors) return null;
        const a = anchors.a;
        const c = anchors.c;
        const dx = Math.max(40, Math.abs(c.x - a.x) * 0.45);
        const pts = [];
        for (let s = 0; s <= 24; s++) {
          const t = s / 24;
          const mt = 1 - t;
          pts.push({
            x: mt * mt * mt * a.x + 3 * mt * mt * t * (a.x + dx) + 3 * mt * t * t * (c.x - dx) + t * t * t * c.x,
            y: mt * mt * mt * a.y + 3 * mt * mt * t * a.y + 3 * mt * t * t * c.y + t * t * t * c.y,
          });
        }
        return { pts: pts, a: a, c: c };
      }

      /** 线段相交测试 */
      function segSegIntersect(p1, p2, p3, p4) {
        function cross(ox, oy, ax, ay, bx, by) {
          return (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
        }
        const d1 = cross(p3.x, p3.y, p4.x, p4.y, p1.x, p1.y);
        const d2 = cross(p3.x, p3.y, p4.x, p4.y, p2.x, p2.y);
        const d3 = cross(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
        const d4 = cross(p1.x, p1.y, p2.x, p2.y, p4.x, p4.y);
        return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
      }

      /** 线段交点（平行返回 null） */
      function segIntersectionPoint(p1, p2, p3, p4) {
        const d1x = p2.x - p1.x;
        const d1y = p2.y - p1.y;
        const d2x = p4.x - p3.x;
        const d2y = p4.y - p3.y;
        const denom = d1x * d2y - d1y * d2x;
        if (denom === 0) return null;
        const t = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / denom;
        return { x: p1.x + t * d1x, y: p1.y + t * d1y };
      }

      function measure() {
        const el = canvasRef.current;
        const wrap = wrapRef.current;
        if (!el || !wrap) return null;
        const w = wrap.clientWidth;
        const hh = wrap.clientHeight;
        const dpr = window.devicePixelRatio || 1;
        if (el.width !== Math.round(w * dpr) || el.height !== Math.round(hh * dpr)) {
          el.width = Math.round(w * dpr);
          el.height = Math.round(hh * dpr);
          el.style.width = w + 'px';
          el.style.height = hh + 'px';
        }
        sizeRef.current = { w: w, h: hh, dpr: dpr };
        return { w: w, h: hh, dpr: dpr };
      }

      /** 按端口声明的分数坐标取锚点（occIdx：同种端口的第几条线） */
      function portAnchor(b, side, kind, occIdx) {
        const def = b.kind === 'session'
          ? REGISTRY.types['session.building']
          : (REGISTRY.types[b.typeId] || REGISTRY.types['session.building']);
        const list = def && def.ports ? (def.ports[side] || []) : [];
        let matches = list.filter(function (p) { return p.kind === kind; });
        if (!matches.length) {
          matches = list.filter(function (p) { return p.kind === 'any'; });
        }
        if (!matches.length) {
          return side === 'out'
            ? { x: b.x + b.w, y: b.y + b.h / 2 }
            : { x: b.x, y: b.y + b.h / 2 };
        }
        const idx = occIdx != null ? Math.min(Math.max(occIdx, 0), matches.length - 1) : 0;
        const p = matches[idx];
        return { x: b.x + p.x * b.w, y: b.y + p.y * b.h };
      }
      /** 线在其端点同种线束中的序号（决定使用哪个同名端口） */
      function wireOccurrence(wires, wire, key) {
        let n = 0;
        for (let i = 0; i < wires.length; i++) {
          const w = wires[i];
          if (w.kind !== wire.kind) continue;
          const endpoint = key === 'from' ? w.from : w.to;
          const mine = key === 'from' ? wire.from : wire.to;
          if (endpoint !== mine) continue;
          if (w.id === wire.id) return n;
          n++;
        }
        return n;
      }
      function wireAnchors(wire, byId, wires) {
        const from = byId[wire.from];
        const to = byId[wire.to];
        if (!from || !to) return null;
        return {
          a: portAnchor(from, 'out', wire.kind, wireOccurrence(wires, wire, 'from')),
          c: portAnchor(to, 'in', wire.kind, wireOccurrence(wires, wire, 'to')),
        };
      }

      function drawWire(ctx, wire, byId, z, selectedId, selectedWireId, camv, W, H, forceHighlight, faint) {
        const from = byId[wire.from];
        const to = byId[wire.to];
        if (!from || !to) return;
        const anchors = wireAnchors(wire, byId, dataRef.current.wires);
        if (!anchors) return;
        const a = anchors.a;
        const c = anchors.c;
        const kind = WIRE_KINDS[wire.kind] || WIRE_KINDS.prompt;
        const ch = wire.ch || 0;
        const ax = (a.x - camv.x) * z + W / 2;
        const ay = (a.y - camv.y) * z + H / 2;
        const cx = (c.x - camv.x) * z + W / 2;
        const cy = (c.y - camv.y) * z + H / 2;
        const highlighted = forceHighlight || selectedId === wire.from || selectedId === wire.to
          || selectedWireId === wire.id;
        // V7.4 信号线外观即状态：高电平=亮绿流动虚线；低电平=暗绿半透明；
        // 放电脉冲（完成边沿/传感器触发后 ~1.5s）=更亮的绿色加粗快流
        let strokeColor = kind.color;
        let lineWidth = (kind.width || 2) + (highlighted ? 1 : 0);
        let strokeAlpha = highlighted ? 1 : 0.78;
        let dash = kind.dash || [];
        let dashOffset = 0;
        if (wire.kind === 'signal' && !faint) {
          const pulsing = (signalPulsesRef.current[wire.id] || 0) > Date.now();
          const high = signalLevelsRef.current[wire.id] === 'high';
          if (pulsing) {
            strokeColor = '#96ffc0';
            lineWidth += 1.5;
            strokeAlpha = 1;
            dashOffset = -((frameRef.current % 2000) * 1.1);
          } else if (high) {
            strokeColor = '#71e893';
            strokeAlpha = highlighted ? 1 : 0.95;
            dashOffset = -((frameRef.current % 2000) * 0.55);
          } else {
            strokeColor = '#c14b4b'; // 低电平：红色（与高电平亮绿明显区分）
            strokeAlpha = highlighted ? 0.9 : 0.55;
          }
        }
        if (faint) {
          lineWidth = 1;
          strokeAlpha = 0.15;
        }
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineWidth;
        ctx.globalAlpha = strokeAlpha;
        ctx.setLineDash(dash);
        ctx.lineDashOffset = dashOffset;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        const dx = Math.max(40, Math.abs(cx - ax) * 0.45);
        const c1x = ax + dx + ch * 0.4 * z;
        ctx.bezierCurveTo(c1x, ay, cx - dx, cy, cx, cy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
        ctx.fillStyle = strokeColor;
        ctx.beginPath();
        ctx.moveTo(cx + 6, cy);
        ctx.lineTo(cx - 5, cy - 4);
        ctx.lineTo(cx - 5, cy + 4);
        ctx.closePath();
        ctx.fill();
        // 自定义提示词装置（线中）：该线携带玩家改写的提示词/模板
        const customPrompt = (wire.kind === 'prompt' && wire.text)
          || (wire.kind === 'sessionRef' && wire.template);
        if (customPrompt && z >= 14) {
          const mx2 = (ax + cx) / 2;
          const my2 = (ay + cy) / 2;
          const lbl = wire.kind === 'prompt' ? '✎' : '✎T';
          ctx.font = Math.max(10, Math.round(z * 0.28)) + 'px "Segoe UI", sans-serif';
          const tw2 = ctx.measureText(lbl).width + 10;
          const th2 = Math.max(14, Math.round(z * 0.32));
          ctx.fillStyle = 'rgba(10, 15, 26, 0.82)';
          roundRectPath(ctx, mx2 - tw2 / 2, my2 - th2 / 2, tw2, th2, 5);
          ctx.fill();
          ctx.strokeStyle = '#c9a0ff';
          ctx.lineWidth = 1;
          roundRectPath(ctx, mx2 - tw2 / 2, my2 - th2 / 2, tw2, th2, 5);
          ctx.stroke();
          ctx.fillStyle = '#e6d5ff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, mx2, my2 + 0.5);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }
        ctx.globalAlpha = 1;
      }

      function drawBuilding(ctx, b, z, selected, frame, posOverride, connect) {
        const size = sizeRef.current;
        const camv = cam.current;
        const W = size.w;
        const H = size.h;
        const px = posOverride ? posOverride.x : b.x;
        const py = posOverride ? posOverride.y : b.y;
        const sx = (px - camv.x) * z + W / 2;
        const sy = (py - camv.y) * z + H / 2;
        const pw = b.w * z;
        const ph = b.h * z;
        const cx = sx + pw / 2;
        const cy = sy + ph / 2;
        const r = Math.max(6, Math.min(pw, ph) / 2 - 4);
        const running = Boolean(b.row && b.row.running);
        const connecting = Boolean(connect && connect.kind);
        const def = defOfBuilding(b);
        const hasKindPort = connecting && def && def.ports
          && ((def.ports.out || []).some(function (p) { return p.kind === connect.kind; })
            || (def.ports.in || []).some(function (p) { return p.kind === connect.kind; }));
        const dimmed = connecting && !hasKindPort && b.kind !== 'colony';
        const baseAlpha = dimmed ? 0.4 : (connecting && hasKindPort ? 0.7 : 1);
        ctx.globalAlpha = baseAlpha;

        ctx.globalAlpha = dimmed ? 0.4 : 1;

        // footprint border（微弱虚线框：标示占地与端口方位）
        ctx.strokeStyle = 'rgba(160, 190, 235, 0.16)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(sx + 0.5, sy + 0.5, pw - 1, ph - 1);
        ctx.setLineDash([]);

        // ground shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.beginPath();
        ctx.ellipse(cx + 2, cy + 3, r, r * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();

        const ringColor = selected ? '#f0f6ff' : b.color;
        const slotClaimed = b.typeId === 'container.subagentSlot' && b.childId;
        const slotRunning = slotClaimed && b.childRunning;

        // outer magic ring (dashed while unbound; slot 认领后实心并按子代理状态着色)
        ctx.strokeStyle = slotRunning ? '#4f9cf0' : ringColor;
        ctx.lineWidth = selected ? 2.5 : 1.5;
        if (b.unbound && !slotClaimed) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // rotating tick ring + inner sigil polygon (per building family)
        ctx.save();
        ctx.translate(cx, cy);
        if (running) ctx.rotate(frame * 0.02);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = baseAlpha * 0.8;
        ctx.setLineDash([3, 7]);
        ctx.beginPath();
        ctx.arc(0, 0, r - 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        const sides = b.kind === 'colony' ? 6
          : b.kind === 'session' ? 5
          : b.kind === 'processor' ? 6
          : b.kind === 'resource' ? 3
          : b.kind === 'logic' ? 4
          : b.kind === 'container' ? 8 : 5;
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
          const ang = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
          const px2 = Math.cos(ang) * (r - 7);
          const py2 = Math.sin(ang) * (r - 7);
          if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
        }
        ctx.closePath();
        ctx.stroke();
        // rune dots on the outer ring (stable per building)
        const seed = b.id.length * 17 + b.title.length * 31;
        ctx.fillStyle = b.color;
        for (let i = 0; i < 5; i++) {
          const ang = ((seed + i * 73) % 360) * Math.PI / 180;
          const px3 = Math.cos(ang) * r;
          const py3 = Math.sin(ang) * r;
          ctx.fillRect(px3 - 1, py3 - 1, 2, 2);
        }
        ctx.restore();
        ctx.globalAlpha = baseAlpha;

        // input / output ports at declared anchor positions (per-port nubs;
        // 非连线视图也常显半透明；connecting 时仅匹配种类亮起)
        if (z >= 16 && def && (def.portsIn || def.portsOut)) {
          const kindColor = connecting && connect.kind
            ? (WIRE_KINDS[connect.kind] || WIRE_KINDS.prompt).color
            : 'rgba(160, 180, 205, 0.9)';
          const drawNub = function (x, y, side, k, portLabel) {
            const isAny = k === 'any';
            const lit = connecting && (connect.kind === k || isAny);
            if (connecting && !lit) {
              // 连线模式下非匹配孔以暗点常显——所有端口永远可见
              ctx.globalAlpha = baseAlpha * 0.3;
              ctx.fillStyle = 'rgba(160, 180, 205, 0.4)';
              ctx.beginPath();
              ctx.arc(x, y, 2.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = baseAlpha;
              return;
            }
            if (connecting) {
              ctx.globalAlpha = baseAlpha * 0.25;
              ctx.fillStyle = isAny ? '#f0f6ff' : kindColor;
              ctx.beginPath();
              ctx.arc(x, y, 10, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = baseAlpha;
              if (side === 'out') {
                ctx.beginPath();
                ctx.moveTo(x + 8, y);
                ctx.lineTo(x - 6, y - 7);
                ctx.lineTo(x - 6, y + 7);
                ctx.closePath();
                ctx.fill();
              } else {
                ctx.strokeStyle = isAny ? '#f0f6ff' : kindColor;
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(x, y, 6, 0, Math.PI * 2);
                ctx.stroke();
              }
              if (z >= 26) {
                ctx.font = '9px "Segoe UI", sans-serif';
                ctx.textAlign = side === 'out' ? 'left' : 'right';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = isAny ? '#f0f6ff' : kindColor;
                const nubText = portLabel
                  || (isAny ? '任意输入' : (WIRE_KINDS[k] || WIRE_KINDS.prompt).label);
                ctx.fillText(nubText
                  + (side === 'out' ? ' 出' : ' 入'),
                  side === 'out' ? x + 10 : x - 10, y);
                ctx.textAlign = 'left';
              }
            } else {
              ctx.globalAlpha = baseAlpha * 0.55;
              if (isAny) {
                ctx.strokeStyle = 'rgba(240, 244, 252, 0.6)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(x, y, 3.5, 0, Math.PI * 2);
                ctx.stroke();
              } else {
                ctx.fillStyle = 'rgba(160, 180, 205, 0.55)';
                ctx.beginPath();
                ctx.arc(x, y, 3, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.globalAlpha = baseAlpha;
            }
          };
          (def.portsIn || []).forEach(function (p) {
            drawNub(sx + p.x * pw, sy + p.y * ph, 'in', p.kind, p.label);
          });
          (def.portsOut || []).forEach(function (p) {
            drawNub(sx + p.x * pw, sy + p.y * ph, 'out', p.kind, p.label);
          });
        }

        // 切换器选中态：上次放行的入口画发光环 + 「放行N」徽标
        if (b.typeId === 'logic.switch2' && b.config && b.config.lastPass != null && z >= 16) {
          const selY = b.config.lastPass === 0 ? 0.25 : 0.75;
          const nx = sx;
          const ny = sy + selY * ph;
          const selColor = b.config.lastPass === 0 ? '#4fc47a' : '#e0a63c';
          ctx.strokeStyle = selColor;
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.95;
          ctx.beginPath();
          ctx.arc(nx, ny, 6.5, 0, Math.PI * 2);
          ctx.stroke();
          // 徽标
          const tag = '放行' + (b.config.lastPass === 0 ? '1' : '2');
          ctx.font = '9px "Segoe UI", sans-serif';
          const tagW = ctx.measureText(tag).width + 6;
          ctx.fillStyle = 'rgba(10, 15, 26, 0.85)';
          roundRectPath(ctx, nx - tagW - 8, ny - 7, tagW, 14, 4);
          ctx.fill();
          ctx.strokeStyle = selColor;
          ctx.lineWidth = 1;
          roundRectPath(ctx, nx - tagW - 8, ny - 7, tagW, 14, 4);
          ctx.stroke();
          ctx.fillStyle = selColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, nx - 8 - tagW / 2, ny + 0.5);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.globalAlpha = 1;
        }

        // status badge (ONI-style corner marker)
        let badge = null;
        if (b.row) {
          if (b.row.pendingInteraction) badge = '🚨';
          else if (b.row.failed) badge = '⚠';
          else if (b.row.completed) badge = '✅';
        }
        if (badge && z >= 14) {
          const bx = cx + r * 0.74;
          const by = cy - r * 0.74;
          ctx.fillStyle = '#0a0f1a';
          ctx.beginPath();
          ctx.arc(bx, by, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = b.color;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.font = '10px "Segoe UI Emoji", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, bx, by);
          ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        }

        // context occupancy pill (bottom-right corner, claimed session buildings)
        if (b.ctxPct != null && z >= 14) {
          const pctLabel = b.ctxPct + '%';
          ctx.font = '9px "Segoe UI", sans-serif';
          const pctW = ctx.measureText(pctLabel).width + 8;
          const pctH = 13;
          const pctCx = cx + r * 0.85;
          const pctCy = cy + r * 0.85;
          const pctStroke = b.ctxPct >= 80 ? '#e05555' : b.ctxPct >= 50 ? '#e0a63c' : '#4fc47a';
          ctx.fillStyle = 'rgba(10, 15, 26, 0.85)';
          roundRectPath(ctx, pctCx - pctW / 2, pctCy - pctH / 2, pctW, pctH, 6);
          ctx.fill();
          ctx.strokeStyle = pctStroke;
          ctx.lineWidth = 1;
          roundRectPath(ctx, pctCx - pctW / 2, pctCy - pctH / 2, pctW, pctH, 6);
          ctx.stroke();
          ctx.fillStyle = b.ctxPct >= 80 ? '#ffd0d0' : '#dfe9f2';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pctLabel, pctCx, pctCy + 0.5);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }

        // glyph at the center
        if (b.emoji) {
          ctx.font = Math.round(r * 0.9) + 'px "Segoe UI Emoji", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#e8eef5';
          ctx.fillText(b.emoji, cx, cy);
        }

        // name label under the circle
        if (z >= 16) {
          ctx.font = '10px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = selected ? '#f0f6ff' : '#e8eef5';
          let label = b.title;
          const maxW = Math.max(pw, r * 2.6);
          if (ctx.measureText(label).width > maxW) {
            while (label.length > 1 && ctx.measureText(label + '…').width > maxW) {
              label = label.slice(0, -1);
            }
            label = label + '…';
          }
          ctx.fillText(label, cx, cy + r + 3);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }
        ctx.globalAlpha = 1;
      }

      function draw() {
        const el = canvasRef.current;
        if (!el) return;
        const size = measure();
        if (!size || size.w === 0 || size.h === 0) return;
        const ctx = el.getContext('2d');
        const camv = cam.current;
        const z = camv.zoom;
        const W = size.w;
        const H = size.h;
        const frame = frameRef.current;

        ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
        ctx.fillStyle = '#0a0f1a';
        ctx.fillRect(0, 0, W, H);

        const tx0 = Math.floor(camv.x - W / 2 / z) - 1;
        const tx1 = Math.floor(camv.x + W / 2 / z) + 1;
        const ty0 = Math.floor(camv.y - H / 2 / z) - 1;
        const ty1 = Math.floor(camv.y + H / 2 / z) + 1;
        ctx.fillStyle = 'rgba(200, 220, 255, 0.16)';
        for (let ty = ty0; ty <= ty1; ty++) {
          for (let tx = tx0; tx <= tx1; tx++) {
            if (hash2(tx, ty) > 0.86) {
              ctx.fillRect((tx - camv.x) * z + W / 2, (ty - camv.y) * z + H / 2, 1.5, 1.5);
            }
          }
        }

        const byId = {};
        dataRef.current.buildings.forEach(function (b) { byId[b.id] = b; });
        const chCount = {};
        dataRef.current.wires.forEach(function (wire) {
          wire.ch = chCount[wire.from] || 0;
          chCount[wire.from] = (chCount[wire.from] || 0) + 1;
        });
        dataRef.current.wires.forEach(function (wire) {
          const matching = !connectRef.current.kind || wire.kind === connectRef.current.kind;
          drawWire(ctx, wire, byId, z, selectedRef.current, wireSelRef.current, camv, W, H,
            matching && Boolean(connectRef.current.kind), !matching);
        });

        const connect = connectRef.current;
        if (connect.kind && connect.from && byId[connect.from]) {
          const fromCount = dataRef.current.wires.filter(function (w) {
            return w.kind === connect.kind && w.from === connect.from;
          }).length;
          const a = portAnchor(byId[connect.from], 'out', connect.kind, fromCount);
          const ax = (a.x - camv.x) * z + W / 2;
          const ay = (a.y - camv.y) * z + H / 2;
          const kind = WIRE_KINDS[connect.kind] || WIRE_KINDS.prompt;
          const curW = cursorWorldRef.current;
          let gx = curW ? (curW.x - camv.x) * z + W / 2 : ax + 60;
          let gy = curW ? (curW.y - camv.y) * z + H / 2 : ay;
          let snapTarget = null;
          if (curW) {
            const hit = hitTest(curW.x, curW.y);
            if (hit && hit.id !== connect.from) {
              const defT = defOfBuilding(hit);
              if (defT && (defT.ports.in || []).some(function (p) { return p.kind === connect.kind; })) snapTarget = hit;
            }
          }
          if (snapTarget) {
            const toCount = dataRef.current.wires.filter(function (w) {
              return w.kind === connect.kind && w.to === snapTarget.id;
            }).length;
            const anchor = portAnchor(snapTarget, 'in', connect.kind, toCount);
            gx = (anchor.x - camv.x) * z + W / 2;
            gy = (anchor.y - camv.y) * z + H / 2;
            const tcx = (snapTarget.x + snapTarget.w / 2 - camv.x) * z + W / 2;
            const tcy = (snapTarget.y + snapTarget.h / 2 - camv.y) * z + H / 2;
            const tr = Math.max(6, Math.min(snapTarget.w, snapTarget.h) * z / 2 - 4) + 6;
            ctx.strokeStyle = kind.color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(tcx, tcy, tr, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.strokeStyle = kind.color;
          ctx.lineWidth = kind.width || 2;
          ctx.globalAlpha = 0.5;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          const dx = Math.max(40, Math.abs(gx - ax) * 0.45);
          ctx.bezierCurveTo(ax + dx, ay, gx - dx, gy, gx, gy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }

        const cur = cursorRef.current;
        const gridOn = placingRef.current || dragRef.current.mode === 'building'
          || dragRef.current.mode === 'groupmove' || Boolean(bpGhostRef.current);
        if (gridOn && cur) {
          const radius = 7;
          ctx.strokeStyle = 'rgba(150, 190, 235, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let gx = cur.x - radius; gx <= cur.x + radius + 1; gx++) {
            const sx = Math.round((gx - camv.x) * z + W / 2) + 0.5;
            ctx.moveTo(sx, (cur.y - radius - camv.y) * z + H / 2);
            ctx.lineTo(sx, (cur.y + radius + 1 - camv.y) * z + H / 2);
          }
          for (let gy = cur.y - radius; gy <= cur.y + radius + 1; gy++) {
            const sy = Math.round((gy - camv.y) * z + H / 2) + 0.5;
            ctx.moveTo((cur.x - radius - camv.x) * z + W / 2, sy);
            ctx.lineTo((cur.x + radius + 1 - camv.x) * z + W / 2, sy);
          }
          ctx.stroke();
          ctx.fillStyle = 'rgba(111, 163, 216, 0.18)';
          ctx.fillRect((cur.x - camv.x) * z + W / 2, (cur.y - camv.y) * z + H / 2, z, z);

          if (placingRef.current) {
            const def = REGISTRY.types[placeTypeRef.current] || REGISTRY.types['session.building'];
            const gx = (cur.x - camv.x) * z + W / 2;
            const gy = (cur.y - camv.y) * z + H / 2;
            ctx.globalAlpha = 0.45;
            roundRectPath(ctx, gx + 1, gy + 1, def.w * z - 2, def.h * z - 2, 5);
            ctx.fillStyle = def.fill;
            ctx.fill();
            ctx.strokeStyle = def.color;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }

        // footprint cell fill while dragging / placing (red on overlap)
        if (gridOn) {
          let fb = null;
          if (dragRef.current.mode === 'building') {
            const bs = dataRef.current.buildings;
            for (let i = 0; i < bs.length; i++) {
              if (bs[i].id === dragRef.current.id) {
                fb = bs[i];
                if (dragRef.current.targetX !== undefined) {
                  fb = Object.assign({}, fb, { x: dragRef.current.targetX, y: dragRef.current.targetY });
                }
                break;
              }
            }
          } else if (placingRef.current && cur) {
            const def = REGISTRY.types[placeTypeRef.current] || REGISTRY.types['session.building'];
            fb = { id: '_ghost', x: cur.x, y: cur.y, w: def.w, h: def.h };
          }
          if (fb) {
            const bs = dataRef.current.buildings;
            let overlap = false;
            for (let i = 0; i < bs.length; i++) {
              const o = bs[i];
              if (o.id === fb.id) continue;
              if (fb.x < o.x + o.w && fb.x + fb.w > o.x && fb.y < o.y + o.h && fb.y + fb.h > o.y) {
                overlap = true;
                break;
              }
            }
            ctx.fillStyle = overlap ? 'rgba(224, 85, 85, 0.4)' : 'rgba(111, 163, 216, 0.22)';
            for (let gx = fb.x; gx < fb.x + fb.w; gx++) {
              for (let gy = fb.y; gy < fb.y + fb.h; gy++) {
                ctx.fillRect((gx - camv.x) * z + W / 2, (gy - camv.y) * z + H / 2, z - 1, z - 1);
              }
            }
          }
        }

        const worldL = camv.x - W / 2 / z - 2;
        const worldR = camv.x + W / 2 / z + 2;
        const worldT = camv.y - H / 2 / z - 2;
        const worldB = camv.y + H / 2 / z + 2;
        const buildings = dataRef.current.buildings;
        const connectNow = connectRef.current;
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (b.x + b.w < worldL || b.x > worldR || b.y + b.h < worldT || b.y > worldB) continue;
          let posOverride = null;
          if (dragRef.current.mode === 'building' && dragRef.current.id === b.id && cursorWorldRef.current) {
            posOverride = {
              x: cursorWorldRef.current.x - dragRef.current.grabX,
              y: cursorWorldRef.current.y - dragRef.current.grabY,
            };
          } else if (dragRef.current.mode === 'groupmove' && dragRef.current.members) {
            const mm = dragRef.current.members.filter(function (m) { return m.id === b.id; })[0];
            if (mm) posOverride = { x: mm.targetX, y: mm.targetY };
          }
          const isSel = selectedRef.current === b.id || selectedIdsRef.current.indexOf(b.id) !== -1;
          drawBuilding(ctx, b, z, isSel, frame, posOverride, connectNow);
          if (pendingRef.current.indexOf(b.id) !== -1) {
            ctx.strokeStyle = 'rgba(224, 85, 85, 0.9)';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 4]);
            ctx.strokeRect((b.x - camv.x) * z + W / 2, (b.y - camv.y) * z + H / 2, b.w * z, b.h * z);
            ctx.setLineDash([]);
          }
        }

        // 工具叠加：框选矩形 / 割线笔迹 / 蓝图幽灵
        const toolBox = boxRef.current;
        if (toolBox) {
          const bx0 = Math.min(toolBox.sx0, toolBox.sx1);
          const by0 = Math.min(toolBox.sy0, toolBox.sy1);
          const bw = Math.abs(toolBox.sx1 - toolBox.sx0);
          const bh = Math.abs(toolBox.sy1 - toolBox.sy0);
          const color = toolBox.kind === 'deconstruct' ? 'rgba(224, 85, 85, 0.85)'
            : toolBox.kind === 'blueprint' ? 'rgba(88, 196, 216, 0.85)'
            : 'rgba(160, 190, 235, 0.8)';
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(bx0 + 0.5, by0 + 0.5, bw, bh);
          ctx.setLineDash([]);
          ctx.fillStyle = toolBox.kind === 'deconstruct' ? 'rgba(224, 85, 85, 0.10)'
            : toolBox.kind === 'blueprint' ? 'rgba(88, 196, 216, 0.08)'
            : 'rgba(160, 190, 235, 0.08)';
          ctx.fillRect(bx0 + 0.5, by0 + 0.5, bw, bh);
        }
        const cutPts = cutPathRef.current;
        if (cutPts.length > 1) {
          ctx.strokeStyle = 'rgba(240, 244, 252, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          for (let i = 0; i < cutPts.length; i++) {
            const sx = (cutPts[i].x - camv.x) * z + W / 2;
            const sy = (cutPts[i].y - camv.y) * z + H / 2;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
        const bpGhostDraw = bpGhostRef.current;
        if (bpGhostDraw) {
          bpGhostDraw.buildings.forEach(function (gb) {
            const def = REGISTRY.types[gb.typeId] || REGISTRY.types['session.building'];
            const gx = (bpGhostDraw.ox + gb.dx - camv.x) * z + W / 2;
            const gy = (bpGhostDraw.oy + gb.dy - camv.y) * z + H / 2;
            ctx.globalAlpha = bpGhostDraw.valid ? 0.5 : 0.3;
            roundRectPath(ctx, gx + 1, gy + 1, gb.w * z - 2, gb.h * z - 2, 5);
            ctx.fillStyle = def.fill;
            ctx.fill();
            ctx.strokeStyle = bpGhostDraw.valid ? '#58c4d8' : '#e05555';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.globalAlpha = 1;
          });
          bpGhostDraw.wires.forEach(function (gw) {
            const ga = bpGhostDraw.buildings[gw.fromIdx];
            const gc = bpGhostDraw.buildings[gw.toIdx];
            if (!ga || !gc) return;
            const gdefA = REGISTRY.types[ga.typeId] || REGISTRY.types['session.building'];
            const gdefC = REGISTRY.types[gc.typeId] || REGISTRY.types['session.building'];
            const pa = (gdefA.portsOut || []).filter(function (p) { return p.kind === gw.kind; })[0]
              || { x: 1, y: 0.5 };
            const pc = (gdefC.portsIn || []).filter(function (p) { return p.kind === gw.kind; })[0]
              || { x: 0, y: 0.5 };
            const ax = (bpGhostDraw.ox + ga.dx + pa.x * ga.w - camv.x) * z + W / 2;
            const ay = (bpGhostDraw.oy + ga.dy + pa.y * ga.h - camv.y) * z + H / 2;
            const cx2 = (bpGhostDraw.ox + gc.dx + pc.x * gc.w - camv.x) * z + W / 2;
            const cy2 = (bpGhostDraw.oy + gc.dy + pc.y * gc.h - camv.y) * z + H / 2;
            ctx.globalAlpha = bpGhostDraw.valid ? 0.45 : 0.25;
            ctx.strokeStyle = '#58c4d8';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            const ddx = Math.max(40, Math.abs(cx2 - ax) * 0.45);
            ctx.bezierCurveTo(ax + ddx, ay, cx2 - ddx, cy2, cx2, cy2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
          });
          if (!bpGhostDraw.valid && cur) {
            ctx.fillStyle = '#ffb0b0';
            ctx.font = '11px "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('位置被占用，换个位置部署', (cur.x - camv.x) * z + W / 2, (cur.y - camv.y) * z + H / 2 - 14);
            ctx.textAlign = 'left';
          }
        }

        ctx.fillStyle = 'rgba(200, 220, 255, 0.45)';
        ctx.font = '10px "Segoe UI", sans-serif';
        ctx.textBaseline = 'bottom';
        const cur2 = cursorRef.current;
        const coordText = cur2 ? '(' + cur2.x + ', ' + cur2.y + ')  ' : '';
        let modeText = '右键拖拽=平移 / 拖建筑=挪位（多选可群移）  滚轮=缩放  双击会话建筑=打开会话';
        if (placingRef.current) modeText = '点击=放置  ESC=退出建造';
        else if (connect.kind && !connect.from) modeText = '连线：点击源建筑（输出 ' + (WIRE_KINDS[connect.kind] || {}).label + '）';
        else if (connect.kind && connect.from) modeText = '连线：点击目标建筑（ESC 取消）';
        ctx.textAlign = 'center';
        ctx.fillText(coordText + modeText, W / 2, H - 8);
        ctx.textAlign = 'left';
      }

      function onPointerDown(event) {
        const el = canvasRef.current;
        if (!el) return;
        el.setPointerCapture(event.pointerId);
        if (event.button === 2) {
          dragRef.current = { mode: 'pan', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 2 };
          return;
        }
        if (placingRef.current || connectRef.current.kind) {
          dragRef.current = { mode: 'none', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY };
          return;
        }
        const el2 = el;
        const rectNow = el2.getBoundingClientRect();
        const mxNow = event.clientX - rectNow.left;
        const myNow = event.clientY - rectNow.top;
        const world = toWorld(event);
        const toolNow = toolRef.current;
        if (toolNow === 'cutwire') {
          cutPathRef.current = [{ x: world.x, y: world.y }];
          cutHitRef.current = {};
          dragRef.current = { mode: 'toolcut', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0, prevWx: world.x, prevWy: world.y };
          dirtyRef.current = true;
          return;
        }
        if (toolNow === 'blueprint' && bpGhostRef.current) {
          dragRef.current = { mode: 'bp-paste', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0, downX: event.clientX, downY: event.clientY };
          return;
        }
        if (toolNow === 'deconstruct' || (toolNow === 'blueprint' && !bpGhostRef.current)) {
          dragRef.current = { mode: 'toolbox', tool: toolNow, id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0, downX: event.clientX, downY: event.clientY, sx0: mxNow, sy0: myNow, wx0: world.x, wy0: world.y };
          boxRef.current = { sx0: mxNow, sy0: myNow, sx1: mxNow, sy1: myNow, kind: toolNow };
          if (toolNow === 'deconstruct') {
            pendingRef.current = [];
            setPendingDeconstruct([]);
          }
          dirtyRef.current = true;
          return;
        }
        const hit = hitTest(world.x, world.y);
        if (hit) {
          const groupSel = selectedIdsRef.current.length > 1 && selectedIdsRef.current.indexOf(hit.id) !== -1;
          dragRef.current = {
            mode: groupSel ? 'groupmove' : 'building', id: hit.id,
            grabX: world.x - hit.x, grabY: world.y - hit.y,
            targetX: hit.x, targetY: hit.y,
            moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0,
            downX: event.clientX, downY: event.clientY,
            members: groupSel ? selectedIdsRef.current.map(function (mid) {
              const mb = dataRef.current.buildings.filter(function (o) { return o.id === mid; })[0];
              return mb ? { id: mid, grabX: world.x - mb.x, grabY: world.y - mb.y, targetX: mb.x, targetY: mb.y, w: mb.w, h: mb.h } : null;
            }).filter(Boolean) : null,
          };
        } else {
          if (toolNow === 'select') {
            dragRef.current = { mode: 'box', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0, downX: event.clientX, downY: event.clientY, sx0: mxNow, sy0: myNow, wx0: world.x, wy0: world.y };
            boxRef.current = { sx0: mxNow, sy0: myNow, sx1: mxNow, sy1: myNow, kind: 'select' };
          } else {
            dragRef.current = { mode: 'pan', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY };
          }
        }
        dirtyRef.current = true;
      }

      function onPointerMove(event) {
        const el = canvasRef.current;
        if (!el) return;
        const size = sizeRef.current;
        const camv = cam.current;
        const rect = el.getBoundingClientRect();
        const mx = event.clientX - rect.left;
        const my = event.clientY - rect.top;
        const d = dragRef.current;

        if (d.mode === 'pan') {
          const dx = event.clientX - d.lastX;
          const dy = event.clientY - d.lastY;
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          d.moved += Math.abs(dx) + Math.abs(dy);
          camv.x -= dx / camv.zoom;
          camv.y -= dy / camv.zoom;
          dirtyRef.current = true;
        } else if (d.mode === 'building') {
          const dx = event.clientX - d.lastX;
          const dy = event.clientY - d.lastY;
          d.moved += Math.abs(dx) + Math.abs(dy);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          if (props.onBuildingMove) {
            const world = toWorld(event);
            d.targetX = Math.round(world.x - d.grabX);
            d.targetY = Math.round(world.y - d.grabY);
          }
          dirtyRef.current = true;
        } else if (d.mode === 'groupmove') {
          d.moved += Math.abs(event.clientX - d.lastX) + Math.abs(event.clientY - d.lastY);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          const world = toWorld(event);
          (d.members || []).forEach(function (m) {
            m.targetX = Math.round(world.x - m.grabX);
            m.targetY = Math.round(world.y - m.grabY);
          });
          dirtyRef.current = true;
        } else if (d.mode === 'box' || d.mode === 'toolbox') {
          d.moved += Math.abs(event.clientX - d.lastX) + Math.abs(event.clientY - d.lastY);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          if (boxRef.current) {
            boxRef.current.sx1 = mx;
            boxRef.current.sy1 = my;
            const world = toWorld(event);
            boxRef.current.wx1 = world.x;
            boxRef.current.wy1 = world.y;
          }
          dirtyRef.current = true;
        } else if (d.mode === 'toolcut') {
          d.moved += Math.abs(event.clientX - d.lastX) + Math.abs(event.clientY - d.lastY);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          const world = toWorld(event);
          const path = cutPathRef.current;
          const prevPt = path.length ? path[path.length - 1] : { x: world.x, y: world.y };
          path.push({ x: world.x, y: world.y });
          const byId = {};
          dataRef.current.buildings.forEach(function (b) { byId[b.id] = b; });
          const newHits = [];
          const strokeLen = Math.hypot(world.x - prevPt.x, world.y - prevPt.y);
          if (strokeLen >= 3) {
            dataRef.current.wires.forEach(function (w) {
              if (cutHitRef.current[w.id]) return;
              const poly = wirePolylineWorld(w, byId);
              if (!poly) return;
              for (let i = 1; i < poly.pts.length; i++) {
                const q1 = poly.pts[i - 1];
                const q2 = poly.pts[i];
                if (!segSegIntersect(prevPt, world, q1, q2)) continue;
                // 端口收敛保护：交点贴近任一端口锚点（多线汇流处）不判切，
                // 避免「切 CD 却把汇入同一端口的 AC/BC 一起带走」
                const P = segIntersectionPoint(prevPt, world, q1, q2) || q2;
                if (Math.hypot(P.x - poly.a.x, P.y - poly.a.y) < 1.25) return;
                if (Math.hypot(P.x - poly.c.x, P.y - poly.c.y) < 1.25) return;
                cutHitRef.current[w.id] = true;
                newHits.push(w.id);
                break;
              }
            });
          }
          if (newHits.length && props.onCutWireIds) props.onCutWireIds(newHits);
          dirtyRef.current = true;
        } else if (d.mode === 'bp-paste') {
          d.moved += Math.abs(event.clientX - d.lastX) + Math.abs(event.clientY - d.lastY);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          dirtyRef.current = true;
        }

        // 蓝图幽灵跟随光标（仅蓝图工具激活时；无拖拽或粘贴按住时）
        const bpGhost = bpGhostRef.current;
        if (bpGhost && toolRef.current === 'blueprint' && (d.mode === 'none' || d.mode === 'bp-paste') && !placingRef.current && !connectRef.current.kind) {
          const world = toWorld(event);
          bpGhost.ox = Math.floor(world.x - bpGhost.grabDx);
          bpGhost.oy = Math.floor(world.y - bpGhost.grabDy);
          let overlap = false;
          const bs = dataRef.current.buildings;
          for (let i = 0; i < bpGhost.buildings.length && !overlap; i++) {
            const gb = bpGhost.buildings[i];
            const gx = bpGhost.ox + gb.dx;
            const gy = bpGhost.oy + gb.dy;
            for (let j = 0; j < bs.length; j++) {
              const o = bs[j];
              if (gx < o.x + o.w && gx + gb.w > o.x && gy < o.y + o.h && gy + gb.h > o.y) {
                overlap = true;
                break;
              }
            }
          }
          bpGhost.valid = !overlap;
          dirtyRef.current = true;
        }

        cursorWorldRef.current = {
          x: (mx - size.w / 2) / camv.zoom + camv.x,
          y: (my - size.h / 2) / camv.zoom + camv.y,
        };
        if (placingRef.current || connectRef.current.kind || dragRef.current.mode !== 'none') {
          dirtyRef.current = true;
        }
        const wx = Math.floor((mx - size.w / 2) / camv.zoom + camv.x);
        const wy = Math.floor((my - size.h / 2) / camv.zoom + camv.y);
        if (!cursorRef.current || cursorRef.current.x !== wx || cursorRef.current.y !== wy) {
          cursorRef.current = { x: wx, y: wy };
          dirtyRef.current = true;
        }
      }

      function onPointerUp(event) {
        const el = canvasRef.current;
        if (el && el.hasPointerCapture && el.hasPointerCapture(event.pointerId)) {
          el.releasePointerCapture(event.pointerId);
        }
        const d = dragRef.current;
        dragRef.current = { mode: 'none', id: null, grabX: 0, grabY: 0, moved: 0, lastX: 0, lastY: 0, button: 0 };
        if (d.button === 2) {
          if (d.moved > 5 && props.onCameraChange) props.onCameraChange(cam.current);
          return;
        }
        if (d.mode === 'pan' && d.moved > 5 && props.onCameraChange) {
          props.onCameraChange(cam.current);
          return;
        }
        if (d.mode === 'building') {
          const dist = Math.hypot(
            event.clientX - (d.downX === undefined ? event.clientX : d.downX),
            event.clientY - (d.downY === undefined ? event.clientY : d.downY));
          if (dist <= 5) {
            if (props.onSelect) props.onSelect(d.id);
          } else if (props.onBuildingMove && d.targetX !== undefined) {
            const dragged = dataRef.current.buildings.filter(function (o) {
              return o.id === d.id;
            })[0] || null;
            const overlap = dragged && dataRef.current.buildings.some(function (o) {
              if (o.id === d.id) return false;
              return d.targetX < o.x + o.w && d.targetX + dragged.w > o.x
                && d.targetY < o.y + o.h && d.targetY + dragged.h > o.y;
            });
            if (overlap) {
              if (props.onMoveBlocked) props.onMoveBlocked();
            } else {
              props.onBuildingMove(d.id, d.targetX, d.targetY);
            }
          }
          return;
        }
        if (d.mode === 'groupmove') {
          const dist = Math.hypot(
            event.clientX - (d.downX === undefined ? event.clientX : d.downX),
            event.clientY - (d.downY === undefined ? event.clientY : d.downY));
          if (dist <= 5) {
            if (props.onSelect) props.onSelect(d.id);
            return;
          }
          const valid = [];
          let blocked = false;
          const bs = dataRef.current.buildings;
          const memberIds = (d.members || []).map(function (m) { return m.id; });
          (d.members || []).forEach(function (m) {
            let overlap = false;
            for (let j = 0; j < bs.length; j++) {
              const o = bs[j];
              if (memberIds.indexOf(o.id) !== -1) continue;
              if (m.targetX < o.x + o.w && m.targetX + m.w > o.x && m.targetY < o.y + o.h && m.targetY + m.h > o.y) {
                overlap = true;
                break;
              }
            }
            if (overlap) blocked = true;
            else valid.push({ id: m.id, x: m.targetX, y: m.targetY });
          });
          if (valid.length && props.onBuildingMoveMany) props.onBuildingMoveMany(valid);
          if (blocked && props.onMoveBlocked) props.onMoveBlocked();
          return;
        }
        if (d.mode === 'box') {
          boxRef.current = null;
          if (d.moved <= 5) {
            if (props.onSelectWire) {
              const world = toWorld(event);
              const wire = hitTestWire(world.x, world.y);
              if (wire) {
                props.onSelectWire(wire.id);
                return;
              }
            }
            if (props.onSelect) props.onSelect(null);
            if (props.onSelectWire) props.onSelectWire(null);
            if (props.onSelectMany) props.onSelectMany([]);
            dirtyRef.current = true;
            return;
          }
          const world = toWorld(event);
          const x0 = Math.min(d.wx0, world.x);
          const x1 = Math.max(d.wx0, world.x);
          const y0 = Math.min(d.wy0, world.y);
          const y1 = Math.max(d.wy0, world.y);
          const ids = dataRef.current.buildings.filter(function (b) {
            return b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;
          }).map(function (b) { return b.id; });
          if (props.onSelectMany) props.onSelectMany(ids);
          if (ids.length === 0 && props.onSelect) props.onSelect(null);
          dirtyRef.current = true;
          return;
        }
        if (d.mode === 'toolbox') {
          boxRef.current = null;
          const world = toWorld(event);
          const x0 = Math.min(d.wx0, world.x);
          const x1 = Math.max(d.wx0, world.x);
          const y0 = Math.min(d.wy0, world.y);
          const y1 = Math.max(d.wy0, world.y);
          if (d.tool === 'deconstruct') {
            const ids = dataRef.current.buildings.filter(function (b) {
              if (b.kind !== 'placed') return false;
              const bcx = b.x + b.w / 2;
              const bcy = b.y + b.h / 2;
              return bcx > x0 && bcx < x1 && bcy > y0 && bcy < y1;
            }).map(function (b) { return b.id; });
            pendingRef.current = ids;
            setPendingDeconstruct(ids);
            dirtyRef.current = true;
            return;
          }
          if (d.tool === 'blueprint') {
            const picked = dataRef.current.buildings.filter(function (b) {
              return b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;
            });
            const ox0 = picked.length ? Math.min.apply(null, picked.map(function (b) { return b.x; })) : 0;
            const oy0 = picked.length ? Math.min.apply(null, picked.map(function (b) { return b.y; })) : 0;
            const idx = {};
            picked.forEach(function (b, i) { idx[b.id] = i; });
            const ghostW = picked.reduce(function (acc, b) { return Math.max(acc, b.x + b.w - ox0); }, 0);
            const ghostH = picked.reduce(function (acc, b) { return Math.max(acc, b.y + b.h - oy0); }, 0);
            bpGhostRef.current = {
              buildings: picked.map(function (b) {
                return { typeId: b.typeId, dx: b.x - ox0, dy: b.y - oy0, w: b.w, h: b.h, config: b.config ? Object.assign({}, b.config) : undefined };
              }),
              wires: dataRef.current.wires
                .filter(function (w) { return idx[w.from] !== undefined && idx[w.to] !== undefined; })
                .map(function (w) { return { kind: w.kind, fromIdx: idx[w.from], toIdx: idx[w.to] }; }),
              ox: ox0,
              oy: oy0,
              grabDx: ghostW / 2,
              grabDy: ghostH / 2,
              valid: true,
            };
            dirtyRef.current = true;
            return;
          }
          return;
        }
        if (d.mode === 'toolcut') {
          cutPathRef.current = [];
          cutHitRef.current = {};
          dirtyRef.current = true;
          return;
        }
        if (d.mode === 'bp-paste') {
          const dist = Math.hypot(
            event.clientX - (d.downX === undefined ? event.clientX : d.downX),
            event.clientY - (d.downY === undefined ? event.clientY : d.downY));
          const bp = bpGhostRef.current;
          if (dist <= 5 && bp && props.onDeployBlueprint) {
            if (!bp.valid) {
              if (props.onMoveBlocked) props.onMoveBlocked();
            } else {
              props.onDeployBlueprint({
                ox: bp.ox,
                oy: bp.oy,
                buildings: bp.buildings.map(function (b) { return Object.assign({}, b); }),
                wires: bp.wires.map(function (w) { return Object.assign({}, w); }),
              });
            }
          }
          return;
        }
        if (placingRef.current && d.moved <= 5 && props.onPlace) {
          const world = toWorld(event);
          props.onPlace({ x: Math.floor(world.x), y: Math.floor(world.y) });
          return;
        }
        if (connectRef.current.kind && d.moved <= 5) {
          const world = toWorld(event);
          const hit = hitTest(world.x, world.y);
          if (hit && props.onConnectClick) props.onConnectClick(hit);
          else if (!hit && props.onConnectCancelFrom) props.onConnectCancelFrom();
          return;
        }
        if (d.mode === 'pan' && d.moved <= 5 && props.onSelect) {
          if (props.onSelectWire) {
            const world = toWorld(event);
            const wire = hitTestWire(world.x, world.y);
            if (wire) {
              props.onSelectWire(wire.id);
              return;
            }
          }
          props.onSelect(null);
          if (props.onSelectWire) props.onSelectWire(null);
        }
      }

      function onDoubleClick(event) {
        if (placingRef.current || connectRef.current.kind) return;
        const world = toWorld(event);
        const hit = hitTest(world.x, world.y);
        if (hit && props.onBuildingDoubleClick) props.onBuildingDoubleClick(hit);
      }

      return h('div', { ref: wrapRef, style: styles.canvasWrap },
        h('canvas', {
          ref: canvasRef, style: styles.canvas,
          onPointerDown: onPointerDown,
          onPointerMove: onPointerMove,
          onPointerUp: onPointerUp,
          onDoubleClick: onDoubleClick,
          onContextMenu: function (event) {
            event.preventDefault();
            if (connectRef.current.kind) {
              if (props.onConnectCancel) props.onConnectCancel();
              return;
            }
            if (placingRef.current) {
              if (props.onTogglePlacing) props.onTogglePlacing();
            }
            if (toolRef.current !== 'none') {
              if (props.onCancelTool) props.onCancelTool();
            }
          },
          onPointerLeave: function () {
            cursorRef.current = null;
            if (dragRef.current.mode === 'pan' || dragRef.current.mode === 'building') {
              dragRef.current = { mode: 'none', id: null, grabX: 0, grabY: 0, moved: 0, lastX: 0, lastY: 0, button: 0 };
            }
            dirtyRef.current = true;
          },
        }),
        pendingDeconstruct.length > 0 && props.onDeconstruct ? h('div', { style: styles.toolConfirmRow },
          h('button', {
            style: [styles.toolConfirmBtn, styles.toolConfirmGo],
            onClick: function () {
              if (props.onDeconstruct) props.onDeconstruct(pendingDeconstruct.slice());
              pendingRef.current = [];
              setPendingDeconstruct([]);
              dirtyRef.current = true;
            },
          }, '✓ 拆除 ' + pendingDeconstruct.length),
          h('button', {
            style: styles.toolConfirmBtn,
            onClick: function () {
              pendingRef.current = [];
              setPendingDeconstruct([]);
              dirtyRef.current = true;
            },
          }, '✕'),
        ) : null,
        props.children || null,
        drawError ? h('div', { style: styles.errorCard }, '渲染出错（已隔离）：' + drawError) : null,
      );
    }

    /* ---------- build menu (pop-up panel, ONI-style) ---------- */

    function BuildBar(props) {
      const [open, setOpen] = React.useState(false);
      const [openCategory, setOpenCategory] = React.useState('session');
      const [query, setQuery] = React.useState('');
      const searching = searchTypes(query);
      const list = searching || typesOfCategory(openCategory);
      const openCat = REGISTRY.categories.find(function (c) { return c.id === openCategory; });
      return h('div', { style: styles.buildBar },
        open ? h('div', { style: styles.buildPanel },
          h('div', { style: styles.buildPanelHead },
            h('span', { style: styles.buildPanelTitle },
              searching ? '搜索：' + query : (openCat ? openCat.icon + ' ' + tr('cat.' + openCat.id, openCat.label) : '')),
            h('input', {
              style: styles.buildSearch,
              placeholder: '搜索全部建筑…',
              value: query,
              onChange: function (event) { setQuery(event.target.value); },
            }),
            h('button', {
              style: styles.buildClose,
              onClick: function () { setOpen(false); setQuery(''); },
              title: '关闭',
            }, '✕'),
          ),
          h('div', { style: styles.buildGrid },
            list.map(function (typeId) {
              const def = REGISTRY.types[typeId];
              const active = props.placeType === typeId && props.placing;
              return h('button', {
                key: typeId,
                style: active ? [styles.buildCard, styles.buildCardActive] : styles.buildCard,
                onClick: function () { props.onPickType(typeId); },
                title: def.desc || typeId,
              },
                h('div', { style: styles.buildCardIcon }, def.emoji),
                h('div', { style: styles.buildCardLabel }, def.label),
              );
            }),
            list.length === 0 ? h('div', { style: styles.islandHint }, '（无匹配建筑）') : null,
          ),
        ) : null,
        h('div', { style: styles.buildCategories },
          REGISTRY.categories.map(function (cat) {
            const active = open && openCategory === cat.id && !searching;
            return h('button', {
              key: cat.id,
              style: active ? [styles.catBtn, styles.catBtnActive] : styles.catBtn,
              onClick: function () {
                setOpen(function (prev) { return prev && openCategory === cat.id ? false : true; });
                setOpenCategory(cat.id);
                setQuery('');
              },
              title: cat.label,
            }, cat.icon);
          }),
          props.placing ? h('button', {
            style: [styles.typeBtn, {
              color: 'var(--dsw-alias-state-error-primary)',
              borderColor: 'var(--dsw-alias-state-error-primary)',
            }],
            onClick: function () { props.onExitPlacing && props.onExitPlacing(); },
            title: '退出建造（ESC / 右键）',
          }, '✕ 退出建造') : null,
        ),
      );
    }

    /* ---------- right-edge wire tool column (ONI-style stacked tools) ---------- */

    function WireColumn(props) {
      return h('div', { style: styles.wireColumn },
        h('div', { style: styles.wireColumnTitle }, '🔗 管线'),
        Object.keys(WIRE_KINDS).map(function (kind) {
          const active = props.connectKind === kind;
          const def = WIRE_KINDS[kind];
          return h('button', {
            key: kind,
            style: active ? [styles.wireBtn, styles.wireBtnActive] : styles.wireBtn,
            onClick: function () { props.onPickWire(kind); },
            title: '连线：' + def.label,
          },
            h('span', { style: { color: def.color, marginRight: 6 } }, '▬'),
            h('span', null, def.label),
          );
        }),
      );
    }

    /* ---------- floating context info panel (bottom-right, per selection) ---------- */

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

    /* ---------- quick menu / alerts ---------- */

    function QuickMenu(props) {
      return h('div', { style: styles.quickMenu },
        h('button', {
          style: styles.quickBtn,
          onClick: props.onToggleAlerts,
          title: '待决策会话（点击列出，选中后镜头定位）',
        }, '🚨 决策' + (props.pendingCount ? ' ' + props.pendingCount : '')),
        h('button', {
          style: styles.quickBtn,
          onClick: props.onToggleSide,
          title: '显示 / 隐藏右侧概览',
        }, props.sideVisible ? '👁 概览 ✓' : '👁 概览'),
      );
    }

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

    /* ---------- right island ---------- */

    function sessionCard(row, selectedId) {
      const badge = statusBadge(row);
      const extras = [];
      if (row.runningSubagentCount > 0) extras.push('🤖×' + row.runningSubagentCount);
      if (row.pinned) extras.push('📌');
      const selected = selectedId === row.id;
      return h('div', {
        key: row.id,
        style: selected
          ? [styles.sessionCard, { border: '1px solid var(--dsw-alias-brand-primary)' }]
          : styles.sessionCard,
      },
        h('div', { style: styles.sessionTitle }, row.title || '(未命名会话)'),
        h('div', { style: styles.sessionMeta },
          h('span', { style: { color: badge[1], fontSize: 11, marginRight: 10 } }, badge[0]),
          extras.length ? h('span', { style: styles.sessionExtra }, extras.join('  ')) : null,
        ),
      );
    }

    /* ---------- body ---------- */

    /** 固定 chat 视图选择：对话窗口只要聊天流（官方 sidebar-chat 同款） */
    function ColonyFixedChatView(props) {
      return props.renderSlot('conversation.session', { view: 'chat' });
    }

    /** 殖民地对话窗口的会话舞台（session 作用域条目）：实例化原生 conversation.content Factory。
     *  线路与官方 subagent sidebar-chat / forge ReviewChat 同构：
     *  SessionProvider(session=reference) → session 子槽 → renderFactorySlot('conversation.content', { variant:'embedded' })。
     *  sessionId 由 ui-session 的 session 作用域标准 props 直接提供。 */
    function ColonyConversationStage(props) {
      const session = props.useSession ? props.useSession(function (s) { return s; }) : null;
      const conversation = props.useConversation ? props.useConversation(function (s) { return s; }) : null;
      const sessionId = props.sessionId || (session && session.sessionId) || null;
      const summaryBlank = props.useSessions && sessionId
        ? props.useSessions(function (s) { return s.byId ? s.byId[sessionId] : undefined; })
        : null;
      const blank = summaryBlank ? summaryBlank.blank === true : false;
      const active = !session
        ? true
        : ((conversation && conversation.activeTargets && conversation.activeTargets.size > 0)
          || (!session.blank && !session.awaitingFirstTurn)
          || session.running === true);
      const shellPhase = active ? 'active' : (session && session.promptAttempted) ? 'engaging' : 'blank';
      const settling = shellPhase === 'blank' && session && session.openState === 'loading' && blank !== true;
      const hero = shellPhase === 'blank' && ((session && session.openState === 'open') || blank === true);
      const phase = settling ? 'settling' : (hero ? 'hero' : 'active');
      if (!props.renderFactorySlot) {
        return h('div', { style: styles.islandHint }, 'renderFactorySlot 不可用（槽位装配缺失）');
      }
      return props.renderFactorySlot('conversation.content', {
        variant: 'embedded',
        phase: phase,
        hero: Boolean(hero),
        onWorkspaceSelected: function (workspaceId, adopt) {
          const ui = state.uiWorkspace;
          if (ui && ui.openWorkspace) return ui.openWorkspace(workspaceId, adopt);
          return Promise.reject(new Error('uiWorkspace 不可用'));
        },
      }, { slots: { views: ColonyFixedChatView } });
    }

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
          setSavesState(adoptHostSaves(data.saves));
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

      React.useEffect(function () {
        if (!savesLoaded) return undefined;
        writeViewOverlay(saves);
        BRIDGE.lastWrite = Date.now();
        if (BRIDGE.writeTimer) clearTimeout(BRIDGE.writeTimer);
        BRIDGE.writeTimer = setTimeout(function () {
          fetch('/api/colony/state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ saves: saves }),
          }).then(function (r) {
            return r.ok ? r.json() : null;
          }).then(function (data) {
            if (data && typeof data.rev === 'number') BRIDGE.rev = data.rev;
          }).catch(function () {});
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
          const b = savesRef.current && savesRef.current[currentKey];
          if (!b) return;
          const payload = { saves: {} };
          payload.saves[currentKey] = b;
          fetch('/api/colony/state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }).then(function (r) {
            return r.ok ? r.json() : null;
          }).then(function (data) {
            if (data && typeof data.rev === 'number') BRIDGE.rev = data.rev;
          }).catch(function () {});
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

      // 槽位认领：把父会话新派生的子代理分配给该会话接入的空闲槽位（连线即认领资格）
      React.useEffect(function () {
        const claimed = {};
        (bucket.placed || []).forEach(function (b) {
          if (b.typeId === 'container.subagentSlot' && b.config && b.config.childId) {
            claimed[b.config.childId] = b.id;
          }
        });
        const allChildIds = {};
        Object.keys(childrenIdx).forEach(function (pid) {
          (childrenIdx[pid] || []).forEach(function (c) { allChildIds[c.sessionId] = true; });
        });
        // 释放已消失的子代理认领
        const staleSlots = (bucket.placed || []).filter(function (b) {
          return b.typeId === 'container.subagentSlot' && b.config && b.config.childId
            && !allChildIds[b.config.childId];
        });
        // 分配：每个父会话的新子代理 → 该会话接入的未认领槽位（按连线顺序）
        const want = {};
        (bucket.wires || []).forEach(function (w) {
          if (w.kind !== 'subagentSlot') return;
          const toB = buildingsById[w.to];
          if (!toB || toB.kind !== 'placed' || toB.typeId !== 'session.building') return;
          const parent = toB.boundSessionId;
          if (!parent) return;
          const slotB = placedById[w.from];
          if (!slotB || slotB.config.childId) return;
          const kids = (childrenIdx[parent] || []).filter(function (c) {
            return !claimed[c.sessionId];
          });
          if (!kids.length) return;
          want[slotB.id] = kids[0].sessionId;
        });
        const changes = {};
        staleSlots.forEach(function (b) {
          changes[b.id] = Object.assign({}, b.config, { childId: undefined });
        });
        Object.keys(want).forEach(function (sid) {
          const b = placedById[sid];
          changes[sid] = Object.assign({}, b.config, { childId: want[sid] });
        });
        if (Object.keys(changes).length) {
          updateBucket({
            placed: bucket.placed.map(function (b) {
              return changes[b.id]
                ? Object.assign({}, b, { config: Object.assign({}, b.config, changes[b.id]) })
                : b;
            }),
          });
        }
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
        fetch('/api/colony/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }).then(function (r) {
          return r.ok ? r.json() : null;
        }).then(function (data) {
          if (data && typeof data.rev === 'number') BRIDGE.rev = data.rev;
        }).catch(function () {}).then(function () {
          flushingRef.current = false;
          inColonyRef.current = false;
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

      function sendPrompt(sessionId, text, modelSpec) {
        const remote = state.remote;
        if (!remote || !remote.session || !remote.session.prompt) {
          setHint('消息通道不可用（ctx.remote 未挂载）');
          return false;
        }
        const applyModel = (modelSpec && modelSpec.provider && modelSpec.model && remote.session.selectModel)
          ? remote.session.selectModel({
            sessionId: sessionId,
            provider: modelSpec.provider,
            model: modelSpec.model,
          }).catch(function (err) {
            setHint('模型选择失败（继续默认模型）：' + String((err && err.message) || err));
          })
          : Promise.resolve();
        applyModel.then(function () {
          return remote.session.prompt({
            requestId: uuid(),
            sessionId: sessionId,
            mode: 'queue',
            content: [{ type: 'text', text: text }],
            clientTimeZone: (Intl && Intl.DateTimeFormat
              ? Intl.DateTimeFormat().resolvedOptions().timeZone
              : undefined),
          });
        }).then(function (res) {
          if (!res || res.accepted === false) setHint('消息未被接受');
        }).catch(function (err) {
          setHint('发送失败：' + String((err && err.message) || err));
        });
        return true;
      }

      function bridgePost(path, body) {
        return fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }).then(function (r) {
          if (r.ok) return r.json();
          return r.text().then(function (t) {
            return Promise.reject(new Error('HTTP ' + r.status + (t ? ' ' + t.slice(0, 200) : '')));
          });
        });
      }

      function attemptCreate(attempts, index, onCreated, lastError) {
        if (index >= attempts.length) {
          setHint('创建失败：' + String((lastError && lastError.message) || lastError || '所有方式均被拒绝'));
          return;
        }
        const sess = state.sessionsSvc;
        if (!sess || !sess.create) {
          attemptCreate(attempts, index + 1, onCreated, new Error('sessions.create 不可用'));
          return;
        }
        sess.create(attempts[index]).then(function (sessionId) {
          onCreated(sessionId);
        }).catch(function (err) {
          attemptCreate(attempts, index + 1, onCreated, err);
        });
      }

      function connectedModelSpec(targetId) {
        const wires = (bucket.wires || []).filter(function (w) {
          return w.kind === 'model' && w.to === targetId;
        });
        for (let i = 0; i < wires.length; i++) {
          const src = placedById[wires[i].from];
          const spec = parseModelSpec(src && src.config && src.config.model);
          if (spec) return spec;
        }
        return null;
      }

      function findReusableBlankId() {
        try {
          const byId = sessions && sessions.byId;
          if (!byId) return null;
          const keys = Object.keys(byId);
          for (let i = 0; i < keys.length; i++) {
            const row = byId[keys[i]];
            if (row && row.blank && !row.archived
              && (!row.cwd || sessionsInColony(row, currentColony && currentColony.path))) {
              return keys[i];
            }
          }
        } catch (error) { /* ignore */ }
        return null;
      }

      function startPlacedSession(placedRaw) {
        const cfg = (placedRaw && placedRaw.config) || {};
        const text = placedPromptText(placedRaw);
        const modelSpec = parseModelSpec(cfg.model) || connectedModelSpec(placedRaw.id);
        const blankId = findReusableBlankId();
        const attempts = [];
        const realId = currentWs && (currentWs.id || currentWs.workspaceId);
        const baseAttempt = { agentPreset: cfg.preset || undefined };
        if (blankId) baseAttempt.sessionId = blankId;
        if (realId) attempts.push(Object.assign({ workspaceId: realId }, baseAttempt));
        if (currentWs && currentWs.path) attempts.push(Object.assign({ cwd: currentWs.path }, baseAttempt));
        if (!attempts.length) attempts.push(baseAttempt);
        attemptCreate(attempts, 0, function (sessionId) {
          // 身份模型：建筑身份（placed id）终身不变——启动只把会话“认领”到本建筑
          // （boundSessionId）。位置/连线/配置全挂在建筑 id 上，
          // 因此绑定不会掉线、不会搬家，真删除连建筑一起拆。
          updateBucket({
            placed: bucket.placed.map(function (b) {
              return b.id === placedRaw.id
                ? Object.assign({}, b, { boundSessionId: sessionId })
                : b;
            }),
          });
          if (text) sendPrompt(sessionId, text, modelSpec);
          else setHint('会话已创建，本建筑已认领');
        });
      }

      // 统一激活语义（手动按钮与信号边沿共用）：
      // 已认领 → 向同一会话重发 prompt（多次性复用，绝不另开新会话）；
      // 未认领 → 创建真实会话并认领。
      function activatePlaced(raw) {
        if (!raw) return;
        if (raw.boundSessionId) {
          const text = placedPromptText(raw);
          if (!text) { setHint('未配置输入提示词'); return; }
          sendPrompt(raw.boundSessionId, text, parseModelSpec((raw.config || {}).model) || connectedModelSpec(raw.id));
        } else {
          startPlacedSession(raw);
        }
      }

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

      // 🛰 模型可用探测：读入线来源模型建筑的 provider/model，
      // 对照模型目录判定可用性，按触发条件放电（目录存在=可用，静态探测）。
      function probeModel(placedId) {
        const raw = placedById[placedId];
        if (!raw) return;
        const wire = (bucket.wires || []).find(function (w) {
          return w.kind === 'model' && w.to === placedId;
        });
        const src = wire ? placedById[wire.from] : null;
        const modelStr = src && src.config && src.config.model;
        if (!modelStr) {
          setHint('🛰 未接入模型建筑，或模型建筑未配置模型');
          return;
        }
        const slash = modelStr.indexOf('/');
        const provider = slash > 0 ? modelStr.slice(0, slash) : modelStr;
        const modelId = slash > 0 ? modelStr.slice(slash + 1) : '';
        const catalogApi = state.remote && state.remote.models && state.remote.models.catalog;
        if (!catalogApi) {
          setHint('🛰 探测不可用（ctx.remote.models 未挂载）');
          return;
        }
        setHint('🛰 正在探测 ' + modelStr + ' …');
        Promise.resolve()
          .then(function () { return catalogApi(); })
          .then(function (res) {
            const base = res && res.ok !== false ? (res.value || res) : null;
            let found = false;
            ((base && base.groups) || []).forEach(function (g) {
              if ((g.id || '') === provider) {
                (g.models || []).forEach(function (m) {
                  if (m && m.id === modelId) found = true;
                });
              }
            });
            const trigger = (raw.config && raw.config.trigger) || '可用时';
            const pass = trigger === '可用时' ? found : !found;
            updateBucket({
              placed: bucket.placed.map(function (b) {
                return b.id === placedId
                  ? Object.assign({}, b, { config: Object.assign({}, b.config, { result: found ? '可用' : '不可用', resultAt: Date.now() }) })
                  : b;
              }),
            });
            // V7.6：判定结果保持为电平 → 通知下游「条件电平」切换器实时重选
            evaluateConditionalSwitchesFedBy(placedId);
            if (pass) {
              fireSensorSignal(placedId, '模型探测（' + modelStr + (found ? '·可用' : '·不可用') + '）');
            } else {
              setHint('🛰 ' + modelStr + (found ? ' 可用' : ' 不可用') + '（未达触发条件，不放电）');
            }
          })
          .catch(function (err) {
            setHint('🛰 探测失败：' + String((err && err.message) || err));
          });
      }

      // 🔀 切换器：信号线边沿按「第 N 根信号线 → 放行第 N 路内容」下发下游会话
      function releaseSwitch(raw, signalWire) {
        const sigWires = (bucket.wires || []).filter(function (w) {
          return w.kind === 'signal' && w.to === raw.id;
        });
        let wireIdx = sigWires.indexOf(signalWire);
        if (wireIdx === -1) wireIdx = 0;
        const promptWires = (bucket.wires || []).filter(function (w) {
          return w.to === raw.id && w.kind !== 'signal';
        });
        if (!promptWires.length) {
          setHint('🔀 切换器没有内容输入（接入两根提示词线）');
          return;
        }
        const crossed = (raw.config && raw.config.pass === '交叉') ? 1 : 0;
        const pass = (wireIdx === 0 ? 0 : 1) ^ crossed;
        // 先持久化选中路径——外观指示与内容有效性解耦（内容为空也显示选了哪路）
        updateBucket({
          placed: bucket.placed.map(function (b) {
            return b.id === raw.id
              ? Object.assign({}, b, { config: Object.assign({}, b.config, { lastPass: pass, lastPassAt: Date.now() }) })
              : b;
          }),
        });
        const pw = promptWires[Math.min(pass, promptWires.length - 1)];
        const src = placedById[pw.from];
        if (!src) {
          setHint('🔀 切换器内容源缺失');
          return;
        }
        // 模型线源 → 放行动作 = 下游会话 selectModel（故障转移语义）
        const isModelSrc = src.typeId === 'resource.model';
        let content = '';
        if (typeof pw.text === 'string' && pw.text.trim()) {
          content = pw.text;
        } else if (isModelSrc) {
          content = (src.config && src.config.model) || '';
        } else if (src.typeId === 'resource.prompt') {
          content = (src.config && src.config.text) || '';
        } else {
          content = collectPromptTexts(src, 0).join('\n');
        }
        if (!content) {
          setHint('🔀 切换器放行的内容为空');
          return;
        }
        const downs = (bucket.wires || []).filter(function (w) { return w.from === raw.id; });
        let sent = 0;
        downs.forEach(function (w) {
          const tb = buildingsById[w.to];
          if (!tb) return;
          if (tb.kind === 'placed' && tb.typeId === 'session.building' && tb.boundSessionId) {
            if (isModelSrc) {
              const spec = parseModelSpec(content);
              const remote = state.remote;
              if (spec && remote && remote.session && remote.session.selectModel) {
                remote.session.selectModel({
                  sessionId: tb.boundSessionId,
                  provider: spec.provider,
                  model: spec.model,
                }).then(function () {
                  setHint('🔀 已切换下游会话模型 → ' + content);
                }).catch(function (err) {
                  setHint('🔀 模型切换失败：' + String((err && err.message) || err));
                });
                pulseSignal(w.id);
                sent += 1;
              }
            } else {
              sendPrompt(tb.boundSessionId, content, parseModelSpec(src.config && src.config.model) || connectedModelSpec(raw.id));
              pulseSignal(w.id);
              sent += 1;
            }
          }
        });
        setHint(sent
          ? (isModelSrc
            ? '🔀 切换器放行模型 ' + content + ' → 下游 ' + sent + ' 个会话'
            : '🔀 切换器放行内容 ' + (pass + 1) + ' → 下游 ' + sent + ' 个会话')
          : '🔀 切换器放行内容 ' + (pass + 1) + '（下游没有已认领的会话建筑）');
      }

      // 🔀 条件电平模式（实时 if/else，ADR-0045）：条件线电平高=放行上口，低=放行下口。
      // 选中支路翻转时才应用下游（⚡模型线=selectModel，提示词线=sendPrompt），防刷屏；
      // 电平判定复用 signalLevelOfWire（开关 ON / 探针判活保持电平 / 会话运行中）。
      function applyConditionalSwitch(raw) {
        const cond = (bucket.wires || []).find(function (w) {
          return w.kind === 'signal' && w.to === raw.id;
        });
        if (!cond) {
          setHint('🔀 条件电平：未接入条件信号线（第 1 根信号线为条件）');
          return;
        }
        const high = signalLevelOfWire(cond);
        const selected = high ? 0 : 1;
        const last = raw.config ? raw.config.lastPass : undefined;
        if (last === selected) return; // 电平未翻转，保持现状（防刷屏）
        const pw = (bucket.wires || []).filter(function (w) {
          return w.to === raw.id && w.kind !== 'signal';
        });
        if (!pw.length) { setHint('🔀 条件电平：没有内容线（上/下口）'); return; }
        const chosen = pw[Math.min(selected, pw.length - 1)];
        const src = placedById[chosen.from];
        if (!src) { setHint('🔀 条件电平：内容源缺失'); return; }
        const isModelSrc = src.typeId === 'resource.model';
        const content = isModelSrc ? ((src.config && src.config.model) || '')
          : (src.typeId === 'resource.prompt' ? ((src.config && src.config.text) || '')
            : collectPromptTexts(src, 0).join('\n'));
        // 先持久化选中路径（函数式合并，保留探针 result 等其他字段的最新状态）
        setSaves(function (prev) {
          const b2 = prev[currentKey] || EMPTY_BUCKET;
          const nextPlaced = (b2.placed || []).map(function (p) {
            return p.id === raw.id
              ? Object.assign({}, p, { config: Object.assign({}, p.config, { lastPass: selected, lastPassAt: Date.now() }) })
              : p;
          });
          const out = Object.assign({}, prev);
          out[currentKey] = Object.assign({}, b2, { placed: nextPlaced });
          return out;
        });
        const downs = (bucket.wires || []).filter(function (w) { return w.from === raw.id; });
        let sent = 0;
        downs.forEach(function (w) {
          const tb = buildingsById[w.to];
          if (!tb) return;
          if (tb.kind === 'placed' && tb.typeId === 'session.building' && tb.boundSessionId) {
            if (isModelSrc) {
              const spec = parseModelSpec(content);
              const remote = state.remote;
              if (spec && remote && remote.session && remote.session.selectModel) {
                remote.session.selectModel({
                  sessionId: tb.boundSessionId,
                  provider: spec.provider,
                  model: spec.model,
                }).then(function () {
                  setHint('🔀 条件' + (high ? '高' : '低') + ' → 已切换下游会话模型 → ' + content);
                }).catch(function (err) {
                  setHint('🔀 模型切换失败：' + String((err && err.message) || err));
                });
                pulseSignal(w.id);
                sent += 1;
              }
            } else {
              sendPrompt(tb.boundSessionId, content, parseModelSpec(src.config && src.config.model) || connectedModelSpec(raw.id));
              pulseSignal(w.id);
              sent += 1;
            }
          }
        });
        setHint('🔀 条件' + (high ? '高 → 上口' : '低 → 下口') + (sent ? '，已应用到下游 ' + sent + ' 路' : '（下游暂无已认领会话）'));
      }

      // 评估所有「条件线来自 sourceId」的条件电平切换器（探针判活完成后调用）
      function evaluateConditionalSwitchesFedBy(sourceId) {
        (bucket.wires || []).forEach(function (w) {
          if (w.kind !== 'signal' || w.from !== sourceId) return;
          const sw = placedById[w.to];
          if (!sw || sw.typeId !== 'logic.switch2') return;
          if ((sw.config && sw.config.mode) !== '条件电平') return;
          applyConditionalSwitch(sw);
        });
      }

      // 传感器下游派发（与信号边沿同一套下游语义：启动/解锁/会话激活）
      // 传感器的观察目标解析：优先绑定会话，否则取接入的 sessionRef 线
      // 来源建筑（会话建筑）当前认领的会话——连线即配置。
      function resolveObservedSessionId(sensorRaw) {
        if (sensorRaw.boundSessionId) return sensorRaw.boundSessionId;
        const refWire = (bucket.wires || []).find(function (w) {
          return w.kind === 'sessionRef' && w.to === sensorRaw.id;
        });
        if (!refWire) return null;
        const src = placedById[refWire.from];
        return (src && src.boundSessionId) || null;
      }

      // 批量拆除（框选拆除确认 / 概览面板一键拆除共用）：
      // 建筑与管线先整批移除，已认领会话再逐个归档+真删除并汇报。
      function deconstructIds(ids) {
        const dropSet = {};
        ids.forEach(function (id) { dropSet[id] = true; });
        const purgeJobs = [];
        ids.forEach(function (id) {
          const raw = placedById[id];
          if (raw && raw.typeId === 'session.building' && raw.boundSessionId) {
            purgeJobs.push({ sessionId: raw.boundSessionId });
          }
        });
        const nextWires = bucket.wires.filter(function (w) {
          return !dropSet[w.from] && !dropSet[w.to];
        });
        updateBucket({
          placed: bucket.placed.filter(function (b) { return !dropSet[b.id]; }),
          wires: nextWires,
        });
        setWires(nextWires);
        setSelectedId(null);
        setSelectedIds([]);
        if (!purgeJobs.length) {
          setHint('已拆除 ' + ids.length + ' 座建筑');
          return;
        }
        let ok = 0;
        let failMsg = '';
        Promise.all(purgeJobs.map(function (p) {
          return archiveSessionRobust(p.sessionId, true).catch(function () {}).then(function () {
            return fetch('/api/colony/purge', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sessionId: p.sessionId }),
            }).then(function (r) {
              return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status));
            }).then(function (data) {
              if (data && data.purged) ok += 1;
              else failMsg = String((data && data.reason) || '未知原因');
            }).catch(function (err) {
              failMsg = String((err && err.message) || err);
            });
          });
        })).then(function () {
          setHint('已拆除 ' + ids.length + ' 座建筑；会话文件删除 ' + ok + '/' + purgeJobs.length
            + (failMsg ? '（失败：' + failMsg + '）' : ''));
        });
      }

      function fireSensorSignal(sensorId, label) {
        const wires = (bucket.wires || []).filter(function (w) {
          return w.kind === 'signal' && w.from === sensorId;
        });
        if (!wires.length) {
          setHint('📡 ' + label + ' 触发（无下游信号连线）');
          return;
        }
        let consumed = 0;
        wires.forEach(function (w) {
          const toB = buildingsById[w.to];
          if (!toB) return;
          pulseSignal(w.id);
          if (toB.kind === 'placed') {
            const raw = placedById[toB.id];
            if (raw && raw.typeId === 'logic.switch2') {
              if ((raw.config && raw.config.mode) === '条件电平') {
                applyConditionalSwitch(raw);
              } else {
                releaseSwitch(raw, w);
              }
              consumed += 1;
              return;
            }
            if (raw && raw.typeId === 'probe.model') {
              // 探测建筑消费信号输入：边沿到达 → 启动探测
              probeModel(raw.id);
              consumed += 1;
              return;
            }
            if (raw && raw.typeId === 'container.subagentSlot') {
              // 派生信号：向槽位接入的父会话请求派生子代理
              const pw2 = (bucket.wires || []).find(function (w2) {
                return w2.kind === 'subagentSlot' && w2.from === raw.id;
              });
              const parentB = pw2 ? buildingsById[pw2.to] : null;
              if (parentB && parentB.boundSessionId) {
                sendPrompt(parentB.boundSessionId,
                  '〔子代理槽】请按接入的子代理槽模板派生一个子代理执行任务。');
                setHint('🤖 已请求父会话按槽位模板派生子代理');
              } else {
                setHint('🤖 槽位未接入已认领的会话建筑，无法请求派生');
              }
              consumed += 1;
              return;
            }
            const trigger = (raw && raw.config && raw.config.trigger) || '启动';
            if (trigger !== '启动') {
              setHint('🔓 信号：' + (toB.title || '建筑') + '（等待人工启动）');
            } else if (raw) {
              activatePlaced(raw);
            }
          } else if (toB.kind === 'session') {
            const scfg = (bucket.sessionConfigs || {})[toB.id] || {};
            const modelSpec = parseModelSpec(scfg.model) || connectedModelSpec(toB.id);
            if (scfg.prompt) sendPrompt(toB.id, scfg.prompt, modelSpec);
            else sendPrompt(toB.id, '（信号自动激活）继续', modelSpec);
          }
        });
        // 切换器已给出更具体的结果提示，不再用总结提示覆盖它
        if (!consumed) setHint('📡 ' + label + ' 触发 → 下游 ' + wires.length + ' 项');
      }

      // 会话状态传感器：绑定会话达到配置条件（完成/失败/待决策）的上升沿触发
      React.useEffect(function () {
        const sensors = (bucket.placed || []).filter(function (b) {
          return b.typeId === 'sensor.session';
        });
        if (!sensors.length) return;
        const prev = sensorPrevRef.current;
        sensors.forEach(function (b) {
          const observedId = resolveObservedSessionId(b);
          if (!observedId) { prev[b.id] = false; return; }
          const row = rows.find(function (r) { return r.id === observedId; });
          const trigger = (b.config && b.config.trigger) || '完成';
          const now = !row ? false
            : trigger === '失败' ? Boolean(row.failed)
            : trigger === '待决策' ? Boolean(row.pendingInteraction)
            : (!row.running && Boolean(row.completed));
          const was = prev[b.id];
          if (was === false && now === true) fireSensorSignal(b.id, '会话状态传感器');
          prev[b.id] = now;
        });
      }, [rows, bucket.placed, bucket.wires]);

      // 🚦 手动开关接入运行时（V7.5）：输出拨到 ON 的上升沿向下游放电（OFF→ON）
      React.useEffect(function () {
        const switches = (bucket.placed || []).filter(function (b) {
          return b.typeId === 'logic.switch';
        });
        if (!switches.length) return;
        const prev = switchOnRef.current;
        switches.forEach(function (b) {
          const on = Boolean(b.config && b.config.on);
          const was = prev[b.id];
          if (was !== undefined && was !== on && on) {
            fireSensorSignal(b.id, '手动开关');
          }
          prev[b.id] = on;
        });
      }, [bucket.placed]);

      // 文件变更传感器：轮询绑定会话 scope 的目录快照，指纹变化即触发
      React.useEffect(function () {
        const sensors = (bucket.placed || []).filter(function (b) {
          return b.typeId === 'sensor.file';
        });
        if (!sensors.length) return undefined;
        const wf = state.remote && state.remote.workspaceFiles;
        if (!wf || !wf.list) {
          setHint('📁 文件变更传感器需要 ctx.remote.workspaceFiles（未挂载）');
          return undefined;
        }
        let alive = true;
        let busy = false;
        const timer = setInterval(function () {
          if (busy || !alive) return;
          busy = true;
          Promise.all(sensors.map(function (b) {
            const watchPath = (b.config && b.config.watchPath) || '';
            return Promise.resolve()
              .then(function () {
                const scopeId = resolveObservedSessionId(b);
                if (!scopeId) return null;
                return wf.list(scopeId, watchPath, undefined);
              })
              .then(function (listing) {
                if (!alive) return null;
                const res = listing && listing.ok !== false ? (listing.value || listing) : null;
                const entries = res && (res.entries || res.items || res.files);
                if (!Array.isArray(entries)) return null;
                return entries.map(function (e) {
                  return (e.name || '') + ':' + String(e.mtimeMs || e.mtime || 0) + ':' + String(e.size || 0);
                }).sort().join('|');
              })
              .catch(function () { return null; })
              .then(function (fp) {
                if (!alive || fp === null || fp === undefined) return;
                const prev = sensorFileRef.current[b.id];
                sensorFileRef.current[b.id] = fp;
                if (prev !== undefined && prev !== fp) fireSensorSignal(b.id, '文件变更传感器');
              });
          })).then(function () { busy = false; }).catch(function () { busy = false; });
        }, 5000);
        return function () {
          alive = false;
          clearInterval(timer);
        };
      }, [bucket.placed, currentColony]);

      React.useEffect(function () {
        const wires = (bucket.wires || []).filter(function (w) { return w.kind === 'signal'; });
        if (!wires.length) return;
        const prev = prevRunRef.current;
        // 信号源可以是绑定建筑（placed id）——先解析回它认领的会话
        const boundByPlaced = {};
        (bucket.placed || []).forEach(function (p) {
          if (p.boundSessionId) boundByPlaced[p.id] = p.boundSessionId;
        });
        // V7.3 信号扇出：边沿状态按"线"（w.id）记，不按源记——
        // 1 源 → N 下游各自独立观测完成边沿；此前按 from 记，
        // 第一条线把边沿吞掉后其余线永远读不到 was=true（只有一路被激活）
        const fired = [];
        const unlocked = [];
        const stopped = [];
        wires.forEach(function (w) {
          const srcId = boundByPlaced[w.from] || w.from;
          const fromRow = rows.find(function (r) { return r.id === srcId; });
          if (!fromRow) return;
          const key = w.id || (w.from + '>' + w.to);
          const was = prev[key];
          // 细化探测（V7.1）：决策中（pendingInteraction）也算"还在忙"——
          // 完成边沿只在真正跑完（而非陷入决策暂停）时才向下游放行
          const busy = fromRow.running === true || Boolean(fromRow.pendingInteraction);
          prev[key] = busy;
          if (was === undefined) return; // 首次观测只记电平，不动作
          const rising = !was && busy;
          const falling = was === true && !busy;
          if (!rising && !falling) return;
          const toB = buildingsById[w.to];
          if (!toB) return;
          const label = toB.title || toB.id;
          const raw = toB.kind === 'placed' ? placedById[toB.id] : null;
          if (raw && raw.typeId === 'probe.model') {
            // V7.5 探测建筑的「启动探测」信号口：源完成边沿（下降沿）→ 自动探测
            if (falling) {
              pulseSignal(w.id);
              probeModel(toB.id);
            }
            return;
          }
          if (raw && raw.typeId === 'logic.switch2') {
            if ((raw.config && raw.config.mode) === '条件电平') {
              // 条件电平模式：条件源电平变化（升/降沿都算）→ 实时重选
              if (rising || falling) applyConditionalSwitch(raw);
              return;
            }
            if (falling) {
              pulseSignal(w.id);
              releaseSwitch(raw, w);
            }
            return;
          }
          if (raw && raw.typeId === 'container.subagentSlot') {
            // 派生信号：任一边沿 → 向父会话请求按槽位模板派生子代理
            pulseSignal(w.id);
            const pw2 = (bucket.wires || []).find(function (w2) {
              return w2.kind === 'subagentSlot' && w2.from === raw.id;
            });
            const parentB = pw2 ? buildingsById[pw2.to] : null;
            if (parentB && parentB.boundSessionId) {
              sendPrompt(parentB.boundSessionId,
                '〔子代理槽】请按接入的子代理槽模板派生一个子代理执行任务。');
              fired.push(label + '→派生');
            } else {
              setHint('🤖 槽位未接入已认领的会话建筑，无法请求派生');
            }
            return;
          }
          // portMode 电平模式（V7.3）：高=运行（源开跑→下游激活）；低=停止（源停下→取消下游活动轮）
          const levelMode = Boolean(raw && raw.config
            && raw.config.portMode === '电平：高=运行 低=停止');
          if (levelMode) {
            if (rising) {
              if (toB.kind === 'placed' && raw) {
                fired.push(label);
                pulseSignal(w.id);
                activatePlaced(raw);
              } else if (toB.kind === 'session') {
                const scfg = (bucket.sessionConfigs || {})[toB.id] || {};
                const modelSpec = parseModelSpec(scfg.model) || connectedModelSpec(toB.id);
                if (scfg.prompt) sendPrompt(toB.id, scfg.prompt, modelSpec);
                else sendPrompt(toB.id, '（信号自动激活）继续', modelSpec);
                fired.push(label);
                pulseSignal(w.id);
              }
            } else if (falling) {
              pulseSignal(w.id);
              const stopId = (toB.kind === 'placed' && raw && raw.boundSessionId)
                || (toB.kind === 'session' ? toB.id : null);
              if (!stopId) return;
              const cancelApi = state.remote && state.remote.session && state.remote.session.cancel;
              if (!cancelApi) { setHint('⏹ 低电平停止：session.cancel 不可用'); return; }
              stopped.push(label);
              Promise.resolve()
                .then(function () { return cancelApi({ sessionId: stopId }); })
                .then(function (res) {
                  if (res && res.ok === false) setHint('⏹ 停止失败（' + label + '）：' + snippet(res, 140));
                })
                .catch(function (err) {
                  setHint('⏹ 停止失败（' + label + '）：' + String((err && err.message) || err));
                });
            }
            return;
          }
          if (!falling) return; // 边沿触发（默认）：只在完成（下降沿）激活下游
          if (toB.kind === 'placed') {
            const trigger = (raw && raw.config && raw.config.trigger) || '启动';
            if (trigger !== '启动') {
              unlocked.push(label);
            } else if (raw) {
              fired.push(label);
              pulseSignal(w.id);
              activatePlaced(raw);
            }
          } else if (toB.kind === 'session') {
            const scfg = (bucket.sessionConfigs || {})[toB.id] || {};
            const modelSpec = parseModelSpec(scfg.model) || connectedModelSpec(toB.id);
            if (scfg.prompt) sendPrompt(toB.id, scfg.prompt, modelSpec);
            else sendPrompt(toB.id, '（信号自动激活）继续', modelSpec);
            fired.push(label);
            pulseSignal(w.id);
          }
        });
        if (fired.length) setHint('🔁 信号激活 → ' + fired.join('、'));
        else if (stopped.length) setHint('⏹ 低电平停止 → ' + stopped.join('、'));
        else if (unlocked.length) setHint('🔓 解锁信号 → ' + unlocked.join('、') + '（等待人工启动）');
      }, [rows, bucket.wires]);

      function handleConnectClick(b) {
        const def = defOfBuilding(b);
        if (!def) {
          setHint('殖民地不是管线端点');
          return;
        }
        if (!connectFrom) {
          const outPorts = (def.ports && def.ports.out) || [];
          if (!outPorts.some(function (p) { return p.kind === connectKind || p.kind === 'any'; })) {
            setHint('该建筑不能输出「' + WIRE_KINDS[connectKind].label + '」');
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
        const inPorts = (def.ports && def.ports.in) || [];
        const matchedPort = inPorts.filter(function (p) {
          return p.kind === connectKind || p.kind === 'any';
        })[0] || null;
        if (!matchedPort) {
          setHint('「' + b.title + '」不接受「' + WIRE_KINDS[connectKind].label + '」输入');
          return;
        }
        const multiOk = matchedPort.kind === 'any'
          || (def.multiIn || []).indexOf(connectKind) !== -1;
        const duplicate = bucket.wires.some(function (w) {
          return w.kind === connectKind && w.from === connectFrom && w.to === b.id;
        });
        if (duplicate) {
          setHint('该连线已存在，不必重复接入');
          return;
        }
        const sameKindCount = bucket.wires.filter(function (w) {
          return w.kind === connectKind && w.to === b.id;
        }).length;
        if (sameKindCount > 0 && !multiOk) {
          setHint('「' + b.title + '」的该入端口已占用（一入口一内容；合成/槽位/任意类入口支持多线）');
          return;
        }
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
        setHint(matchedPort.kind === 'any'
          ? '已接入「任意输入」第 ' + (sameKindCount + 1) + ' 路'
          : (multiOk
            ? '已接入第 ' + (sameKindCount + 1) + ' 条「' + WIRE_KINDS[connectKind].label + '」输入'
            : ''));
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
      const prevRunRef = React.useRef({});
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
      function signalLevelOfWire(w) {
        const srcPlaced = placedById[w.from];
        if (srcPlaced && srcPlaced.typeId === 'logic.switch') {
          return Boolean(srcPlaced.config && srcPlaced.config.on);
        }
        if (srcPlaced && srcPlaced.typeId === 'probe.model') {
          return Boolean(srcPlaced.config && srcPlaced.config.result === '可用');
        }
        const bound = srcPlaced && srcPlaced.boundSessionId;
        const srcId = bound || w.from;
        const row = rows.find(function (r) { return r.id === srcId; });
        return Boolean(row && (row.running || row.pendingInteraction));
      }
      const signalLevelByWire = {};
      bucket.wires.forEach(function (w) {
        if (w.kind !== 'signal') return;
        signalLevelByWire[w.id] = signalLevelOfWire(w) ? 'high' : 'low';
      });
      const signalPulseRef = React.useRef({});
      const [signalPulseVersion, setSignalPulseVersion] = React.useState(0);
      function pulseSignal(wireId) {
        if (!wireId) return;
        signalPulseRef.current[wireId] = Date.now() + 1500;
        setSignalPulseVersion(function (v) { return v + 1; });
      }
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
              onProbeModel: function (placedId) { probeModel(placedId); },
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
            colonies: colonies,
            rows: rows,
            onEnter: function (ws, key) { setCurrentEntry({ ws: ws, key: key }); },
          }),
        ),
      );
    }

    function ColonyView(props) {
      const now = useClock();
      const hasHooks = Boolean(props && props.useWorkspaces && props.useSessions);
      return h('div', { style: styles.root },
        h('div', { style: styles.hud },
          h('span', { style: styles.hudTitle }, 'DSH殖民地'),
          h('span', { style: styles.hudItem }, '🕐 ' + now.toLocaleTimeString()),
        ),
        hasHooks
          ? h(SafeZone, null, h(Body, props))
          : h('div', { style: styles.errorCard }, 'standardProps hooks 不可用'),
        h('div', { style: styles.probe },
          'V7.6 · 存档生命周期（进档读档 / 内存为准定时落盘 / 退档落盘重读）+ 切换器版自动切换 + 信号线外观 · 模型项数:'
          + ' ' + (function () { try { return window.__COLONY_DEBUG && window.__COLONY_DEBUG.modelCount !== undefined ? window.__COLONY_DEBUG.modelCount : '?'; } catch (e) { return '?'; } })()),
      );
    }

    function SafeZone(props) {
      const err = React.useState(null);
      const error = err[0];
      const setError = err[1];
      if (error) {
        return h('div', { style: styles.errorCard },
          '数据岛出错（已隔离）：' + String((error && error.message) || error));
      }
      return h(ErrorBoundary, { onError: setError }, props.children);
    }

    class ErrorBoundary extends React.Component {
      componentDidCatch(error) {
        if (this.props.onError) this.props.onError(error);
      }
      render() {
        return this.props.children;
      }
    }

    /** 弹窗自 containment：原生视图装配失败只塌弹窗，不塌整个殖民地图 */
    class DialogErrorBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { failed: false };
      }
      static getDerivedStateFromError() {
        return { failed: true };
      }
      componentDidCatch(error) {
        try { console.error('[dsh-colony] native session dialog crashed:', error); } catch (e) { /* ignore */ }
      }
      render() {
        return this.state.failed
          ? h('div', { style: styles.islandHint },
              '原生会话视图装配失败（已隔离；可关闭重试或用下方按钮在 DSH 中打开）')
          : this.props.children;
      }
    }

    const styles = {
      root: {
        height: '100%',
        minHeight: 400,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--dsw-alias-bg-base)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13,
        boxSizing: 'border-box',
        userSelect: 'none',
      },
      hud: {
        display: 'flex',
        gap: 16,
        alignItems: 'center',
        padding: '10px 14px',
        borderBottom: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-1)',
      },
      hudTitle: { fontWeight: 600 },
      hudItem: { color: 'var(--dsw-alias-label-secondary)' },
      content: { flex: 1, display: 'flex', minHeight: 0 },
      main: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' },
      colonyTopbar: {
        display: 'flex',
        gap: 12,
        alignItems: 'center',
        padding: '6px 14px',
        borderBottom: '1px solid var(--dsw-alias-border-l1)',
      },
      backBtn: {
        fontSize: 12,
        padding: '3px 10px',
        borderRadius: 5,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
      },
      colonyName: { fontWeight: 600, fontSize: 13 },
      countItem: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12 },
      flexGrow: { flex: 1 },
      savesWrap: {
        flex: 1,
        padding: 24,
        overflow: 'auto',
        boxSizing: 'border-box',
      },
      savesTitle: { fontWeight: 700, fontSize: 16, marginBottom: 4 },
      savesHint: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12, marginBottom: 16 },
      savesGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
        gap: 10,
      },
      saveCard: {
        padding: 12,
        background: 'var(--dsw-alias-bg-layer-1)',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 8,
        cursor: 'pointer',
      },
      saveCardIcon: { fontSize: 22, marginBottom: 6 },
      canvasWrap: { flex: 1, position: 'relative', minHeight: 0, overflow: 'hidden' },
      canvas: {
        display: 'block',
        width: '100%',
        height: '100%',
        cursor: 'crosshair',
        touchAction: 'none',
      },
      quickMenu: {
        position: 'absolute',
        top: 10,
        right: 10,
        display: 'flex',
        gap: 8,
        zIndex: 5,
      },
      quickBtn: {
        fontSize: 12,
        padding: '4px 10px',
        borderRadius: 5,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-overlay)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
      },
      alertPop: {
        position: 'absolute',
        top: 40,
        right: 10,
        width: 240,
        maxHeight: 260,
        overflow: 'auto',
        background: 'var(--dsw-alias-bg-overlay)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        padding: 10,
        zIndex: 6,
        boxSizing: 'border-box',
      },
      wireColumn: {
        position: 'absolute',
        top: 40,
        right: 10,
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        zIndex: 5,
        background: 'rgba(10, 15, 26, 0.72)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        padding: '6px 8px',
        boxSizing: 'border-box',
        backdropFilter: 'blur(2px)',
        maxWidth: 'calc(100% - 40px)',
      },
      wireColumnTitle: {
        fontWeight: 600,
        fontSize: 11,
        color: 'var(--dsw-alias-label-secondary)',
        marginBottom: 2,
      },
      wireBtn: {
        display: 'flex',
        alignItems: 'center',
        fontSize: 12,
        padding: '3px 8px',
        borderRadius: 5,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
        textAlign: 'left',
      },
      wireBtnActive: {
        borderColor: 'var(--dsw-alias-brand-primary)',
        background: 'var(--dsw-alias-bg-layer-1)',
      },
      hudStack: {
        position: 'absolute',
        top: 10,
        left: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        zIndex: 5,
        maxWidth: 480,
      },
      hudToggle: {
        position: 'absolute',
        top: 0,
        right: 0,
        fontSize: 11,
        padding: '2px 8px',
        borderRadius: 5,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'rgba(10, 15, 26, 0.6)',
        color: 'var(--dsw-alias-label-secondary)',
        cursor: 'pointer',
        zIndex: 2,
      },
      hudFlex: {
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
      },
      planetCol: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
      },
      planet: {
        width: 76,
        height: 76,
        borderRadius: '50%',
        background: 'radial-gradient(circle at 35% 30%, #2f5e8f, #14304d 72%)',
        border: '2px solid rgba(215, 227, 238, 0.35)',
        boxShadow: '0 0 14px rgba(111, 163, 216, 0.25), inset 0 0 18px rgba(0, 0, 0, 0.35)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      },
      planetTime: {
        fontSize: 15,
        fontWeight: 700,
        color: '#e8eef5',
        letterSpacing: 1,
      },
      planetSecs: {
        fontSize: 10,
        color: 'rgba(216, 227, 238, 0.7)',
      },
      planetName: {
        fontSize: 12,
        fontWeight: 600,
        color: '#dfe9f4',
        textShadow: '0 1px 3px rgba(0, 0, 0, 0.8)',
        maxWidth: 92,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      statCol: {
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        paddingTop: 2,
      },
      statCols: {
        display: 'flex',
        gap: 16,
        alignItems: 'flex-start',
      },
      statHead: {
        fontSize: 11,
        fontWeight: 700,
        color: 'rgba(216, 227, 238, 0.85)',
        letterSpacing: 2,
        marginBottom: 3,
        textShadow: '0 1px 3px rgba(0, 0, 0, 0.8)',
      },
      statRow: {
        display: 'flex',
        alignItems: 'baseline',
        gap: 7,
      },
      statIcon: { fontSize: 12, width: 16 },
      statNum: {
        fontSize: 13,
        fontWeight: 700,
        color: '#e8eef5',
        minWidth: 20,
        textShadow: '0 1px 3px rgba(0, 0, 0, 0.8)',
      },
      statLabel: {
        fontSize: 11,
        color: 'rgba(216, 227, 238, 0.82)',
        textShadow: '0 1px 3px rgba(0, 0, 0, 0.8)',
        whiteSpace: 'nowrap',
        flexShrink: 0,
      },
      quickEye: {
        position: 'absolute',
        top: 10,
        right: 10,
        fontSize: 12,
        padding: '4px 10px',
        borderRadius: 5,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'rgba(10, 15, 26, 0.72)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
        zIndex: 7,
      },
      alertList: {
        background: 'rgba(10, 15, 26, 0.6)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        padding: '6px 8px',
        boxSizing: 'border-box',
        color: 'var(--dsw-alias-label-primary)',
        backdropFilter: 'blur(2px)',
        width: 'max-content',
        minWidth: 150,
        maxWidth: 280,
      },
      alertRow: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 12,
        padding: '3px 4px',
        borderRadius: 4,
        cursor: 'pointer',
      },
      alertRowText: {
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        minWidth: 0,
      },
      sessionOverlay: {
        position: 'absolute',
        top: 84,
        right: 10,
        width: 250,
        maxHeight: '42%',
        overflow: 'auto',
        background: 'rgba(10, 15, 26, 0.72)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        padding: 10,
        zIndex: 4,
        boxSizing: 'border-box',
        color: 'var(--dsw-alias-label-primary)',
        backdropFilter: 'blur(2px)',
      },
      overlayRow: {
        display: 'flex',
        alignItems: 'center',
        padding: '4px 6px',
        borderRadius: 4,
        cursor: 'pointer',
        fontSize: 12,
      },
      overlayRowActive: {
        background: 'rgba(111, 163, 216, 0.22)',
      },
      overlayRowText: {
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      overlayMeta: {
        fontSize: 11,
        color: 'var(--dsw-alias-label-secondary)',
        padding: '2px 0',
      },
      overlayDivider: {
        height: 1,
        background: 'var(--dsw-alias-border-l1)',
        margin: '8px 0 6px',
      },
      linkLike: {
        color: 'var(--dsw-alias-brand-primary)',
        cursor: 'pointer',
        fontSize: 11,
      },
      buildBar: {
        position: 'absolute',
        left: 10,
        bottom: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        zIndex: 5,
        maxWidth: 'calc(100% - 20px)',
      },
      toolBar: {
        position: 'absolute',
        right: 10,
        bottom: 10,
        display: 'flex',
        flexDirection: 'row-reverse',
        gap: 8,
        zIndex: 6,
      },
      toolBtn: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 2,
        padding: '5px 8px',
        background: 'var(--dsw-alias-bg-overlay)',
        color: 'var(--dsw-alias-label-primary)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        cursor: 'pointer',
        opacity: 0.92,
      },
      toolBtnIcon: { fontSize: 16, lineHeight: 1 },
      toolBtnLabel: { fontSize: 10, lineHeight: 1.1 },
      toolBtnActive: {
        background: 'rgba(111, 163, 216, 0.32)',
        borderColor: 'var(--dsw-alias-brand-primary)',
        color: '#f0f6ff',
        opacity: 1,
      },
      toolConfirmRow: {
        position: 'absolute',
        right: 10,
        bottom: 74,
        display: 'flex',
        gap: 6,
        zIndex: 7,
      },
      toolConfirmBtn: {
        height: 30,
        padding: '0 12px',
        background: 'var(--dsw-alias-bg-overlay)',
        color: 'var(--dsw-alias-text-primary, #dfe9f2)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        cursor: 'pointer',
      },
      toolConfirmGo: {
        color: 'var(--dsw-alias-state-error-primary)',
        borderColor: 'var(--dsw-alias-state-error-primary)',
      },
      selPanel: {
        position: 'absolute',
        left: 10,
        bottom: 64,
        width: 300,
        background: 'var(--dsw-alias-bg-overlay)',
        border: '1px solid var(--dsw-alias-brand-primary)',
        borderRadius: 8,
        padding: 10,
        zIndex: 6,
      },
      selPanelHead: { fontWeight: 600, marginBottom: 6 },
      selPanelCounts: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 8 },
      selPanelWarn: { fontSize: 11, color: 'var(--dsw-alias-state-warn-primary)', marginBottom: 8 },
      selPanelActions: { display: 'flex', gap: 6, flexWrap: 'wrap' },
      buildPanel: {
        width: 380,
        maxHeight: 260,
        overflow: 'auto',
        background: 'var(--dsw-alias-bg-overlay)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        boxSizing: 'border-box',
      },
      buildPanelHead: {
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        padding: '8px 10px',
        borderBottom: '1px solid var(--dsw-alias-border-l1)',
        position: 'sticky',
        top: 0,
        background: 'var(--dsw-alias-bg-overlay)',
        zIndex: 1,
      },
      buildPanelTitle: { fontWeight: 600, fontSize: 12, whiteSpace: 'nowrap' },
      buildSearch: {
        flex: 1,
        fontSize: 12,
        padding: '3px 8px',
        borderRadius: 4,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-base)',
        color: 'var(--dsw-alias-label-primary)',
        minWidth: 0,
      },
      buildClose: {
        fontSize: 12,
        padding: '2px 8px',
        borderRadius: 4,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-secondary)',
        cursor: 'pointer',
      },
      buildGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, 64px)',
        gap: 8,
        padding: 10,
      },
      buildCard: {
        width: 64,
        height: 64,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        borderRadius: 8,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
      },
      buildCardActive: {
        borderColor: 'var(--dsw-alias-brand-primary)',
        background: 'var(--dsw-alias-bg-layer-1)',
      },
      buildCardIcon: { fontSize: 20, lineHeight: 1 },
      buildCardLabel: {
        fontSize: 10,
        maxWidth: 60,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      buildCategories: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' },
      wireDivider: { width: 1, height: 18, background: 'var(--dsw-alias-border-l2)', margin: '0 4px' },
      catBtn: {
        width: 40,
        height: 40,
        fontSize: 16,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 8,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-overlay)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
      },
      catBtnActive: {
        background: 'var(--dsw-alias-brand-primary)',
        color: '#0a0f1a',
        borderColor: 'var(--dsw-alias-brand-primary)',
      },
      typeBtn: {
        fontSize: 12,
        padding: '3px 9px',
        borderRadius: 5,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-secondary)',
        cursor: 'pointer',
      },
      typeBtnActive: {
        color: 'var(--dsw-alias-label-primary)',
        borderColor: 'var(--dsw-alias-brand-primary)',
      },
      infoPanel: {
        position: 'absolute',
        right: 10,
        bottom: 34,
        width: 320,
        maxHeight: 480,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--dsw-alias-bg-overlay)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        zIndex: 6,
        boxSizing: 'border-box',
        color: 'var(--dsw-alias-label-primary)',
      },
      infoScroll: {
        flex: 1,
        overflow: 'auto',
        padding: '0 10px 4px',
        minHeight: 0,
      },
      infoFooter: {
        borderTop: '1px solid var(--dsw-alias-border-l1)',
        padding: '8px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      },
      infoHead: {
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        justifyContent: 'space-between',
        cursor: 'move',
        userSelect: 'none',
        marginBottom: 6,
      },
      infoTitle: { fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      infoBtnPrimary: {
        background: 'var(--dsw-alias-brand-primary)',
        color: '#0a0f1a',
        borderColor: 'var(--dsw-alias-brand-primary)',
        fontWeight: 600,
      },
      statStrip: { display: 'flex', gap: 6, margin: '2px 0 10px' },
      statCell: {
        flex: 1,
        background: 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 6,
        padding: '6px 4px',
        textAlign: 'center',
        minWidth: 0,
      },
      statCellNum: {
        fontSize: 13,
        fontWeight: 600,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      statCellLabel: { fontSize: 10, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 },
      configSection: {
        fontSize: 11,
        fontWeight: 600,
        color: 'var(--dsw-alias-label-secondary)',
        letterSpacing: 1,
        margin: '12px 0 4px',
        paddingBottom: 3,
        borderBottom: '1px solid var(--dsw-alias-border-l1)',
      },
      priorityRow: { display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 },
      priorityBtn: {
        fontSize: 11,
        width: 22,
        height: 20,
        borderRadius: 4,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-secondary)',
        cursor: 'default',
      },
      buildBtn: {
        fontSize: 12,
        padding: '4px 12px',
        borderRadius: 5,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
      },
      side: {
        width: 280,
        flexShrink: 0,
        borderLeft: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-1)',
        overflow: 'auto',
        padding: 10,
        boxSizing: 'border-box',
      },
      islandTitle: {
        fontWeight: 600,
        fontSize: 12,
        color: 'var(--dsw-alias-label-secondary)',
        margin: '10px 0 6px',
        textTransform: 'uppercase',
        letterSpacing: 1,
      },
      sessionCard: {
        padding: '6px 8px',
        marginBottom: 4,
        background: 'var(--dsw-alias-bg-layer-2)',
        borderRadius: 4,
      },
      sessionTitle: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      sessionMeta: {
        fontSize: 11,
        color: 'var(--dsw-alias-label-secondary)',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        marginTop: 2,
      },
      sessionExtra: { color: 'var(--dsw-alias-label-secondary)' },
      islandHint: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12, padding: '4px 0' },
      select: {
        width: '100%',
        fontSize: 12,
        padding: '4px 6px',
        borderRadius: 4,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-base)',
        color: 'var(--dsw-alias-label-primary)',
        userSelect: 'text',
      },
      configInput: {
        width: '100%',
        fontSize: 12,
        padding: '3px 6px',
        borderRadius: 4,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-base)',
        color: 'var(--dsw-alias-label-primary)',
        boxSizing: 'border-box',
        marginBottom: 4,
        fontFamily: 'inherit',
        userSelect: 'text',
      },
      configLabel: {
        fontSize: 11,
        color: 'var(--dsw-alias-label-secondary)',
        marginTop: 4,
      },
      dialogBackdrop: {
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(4, 8, 14, 0.62)',
        zIndex: 30,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      },
      dialogPanel: {
        width: '78%',
        height: '78%',
        background: 'var(--dsw-alias-bg-overlay)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 10,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxSizing: 'border-box',
      },
      dialogHeader: {
        display: 'flex',
        gap: 10,
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '10px 14px',
        borderBottom: '1px solid var(--dsw-alias-border-l1)',
      },
      dialogBody: {
        flex: 1,
        overflow: 'auto',
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
      },
      dialogNativeBody: {
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxSizing: 'border-box',
        // 会话内容的约定表面：.root 主列与 composer 渐变都落在 bg-base——
        // 弹窗面板的 overlay 色与它不一致会造成"上白下黑"断层（V7.2 修正）
        background: 'var(--dsw-alias-bg-base)',
        color: 'var(--dsw-alias-label-primary)',
      },
      dialogMsgUser: {
        alignSelf: 'flex-end',
        maxWidth: '80%',
        margin: '4px 0',
        padding: '6px 10px',
        borderRadius: 8,
        background: 'rgba(111, 163, 216, 0.22)',
        border: '1px solid var(--dsw-alias-border-l1)',
      },
      dialogMsgAssistant: {
        alignSelf: 'flex-start',
        maxWidth: '80%',
        margin: '4px 0',
        padding: '6px 10px',
        borderRadius: 8,
        background: 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid var(--dsw-alias-border-l1)',
      },
      dialogMsgRole: {
        fontSize: 10,
        color: 'var(--dsw-alias-label-secondary)',
        marginBottom: 2,
      },
      dialogMsgText: {
        fontSize: 12,
        color: 'var(--dsw-alias-label-primary)',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        userSelect: 'text',
      },
      dialogFooter: {
        borderTop: '1px solid var(--dsw-alias-border-l1)',
        padding: '8px 14px',
        display: 'flex',
        gap: 10,
        alignItems: 'center',
        justifyContent: 'space-between',
      },
      rawDetails: { marginTop: 10, fontSize: 11 },
      rawSummary: { color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer' },
      rawPre: {
        margin: '4px 0',
        padding: 6,
        background: 'var(--dsw-alias-bg-layer-2)',
        borderRadius: 4,
        fontSize: 10,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-all',
        color: 'var(--dsw-alias-label-secondary)',
      },
      hintToast: {
        marginTop: 8,
        padding: 6,
        borderRadius: 4,
        background: 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid var(--dsw-alias-border-l2)',
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: 11,
      },
      errorCard: {
        position: 'absolute',
        top: 8,
        left: '50%',
        transform: 'translateX(-50%)',
        maxWidth: '60%',
        zIndex: 30,
        padding: 10,
        borderRadius: 6,
        background: 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid var(--dsw-alias-state-error-primary)',
        color: 'var(--dsw-alias-state-error-primary)',
        fontSize: 12,
        wordBreak: 'break-all',
      },
      probe: {
        padding: '8px 14px',
        borderTop: '1px solid var(--dsw-alias-border-l1)',
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: 11,
        whiteSpace: 'normal',
        wordBreak: 'break-all',
        lineHeight: 1.5,
      },
    };

    return {
      inject: ['slots', 'workspaces', 'sessions', 'uiWorkspace', 'layout', 'remote', 'remote.session', 'remote.llm', 'remote.models', 'remote.account', 'remote.workspaceFiles'],
      apply(ctx) {
        try {
          window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, {
            apply: true,
            slots: Boolean(ctx.slots),
            services: ['slots', 'workspaces', 'sessions', 'uiWorkspace', 'layout'].filter(function (key) {
              return Boolean(ctx[key]);
            }),
            remote: typeof ctx.remote,
          });
        } catch (e) { /* ignore */ }
        state.services = ['slots', 'workspaces', 'sessions', 'uiWorkspace', 'layout'].filter(function (key) {
          return Boolean(ctx[key]);
        });
        state.uiWorkspace = ctx.uiWorkspace || null;
        state.layout = ctx.layout || null;
        state.remote = ctx.remote || null;
        state.sessionsSvc = ctx.sessions || null;
        state.workspaces = ctx.workspaces || null;
        if (state.remote && state.remote.llm && state.remote.llm.listProviders) {
          state.remote.llm.listProviders().then(function (providers) {
            state.providers = (providers || []).filter(function (p) { return p && p.id; });
          }).catch(function () {
            state.providers = [];
          });
        }
        try {
          ctx.locale.register('dsh-colony', 'zh', DICT.zh);
          ctx.locale.register('dsh-colony', 'en', DICT.en);
          state.t = ctx.locale.bind('dsh-colony');
        } catch (error) {
          state.t = null;
        }
        try {
          ctx.slots.inject('main', function () {
            return ctx.slots.register({
              name: 'main', key: 'colony',
              // 声明 session 子槽 → 条目拿到 SessionProvider + renderSlot（V7.2 原生会话窗口）
              children: { 'colony.session.stage': { kind: 'single', scope: 'session' } },
            }, ColonyView);
          });
          ctx.slots.inject('colony.session.stage', function () {
            return ctx.slots.register({ name: 'colony.session.stage' }, ColonyConversationStage);
          });
          ctx.slots.inject('sidebar.panellist', function () {
            return ctx.slots.register({
              name: 'sidebar.panellist',
              id: 'colony',
              order: 9,
              label: 'DSH殖民地',
            }, ColonyIcon);
          });
          try {
            window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, { injected: true });
          } catch (e) { /* ignore */ }
        } catch (error) {
          try {
            window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, {
              injectError: String((error && error.message) || error),
            });
          } catch (e) { /* ignore */ }
        }
      },
    };
  },
});
