/** Host half of DSH殖民地: colony state domain (storageDomain) + HTTP bridge for the client view.
 *
 * 安全规则（ADR-0023 修订）：storageDomain.open 冲突（already-open）会以
 * fatal load failure 崩掉插件服务进程 —— 本文件绝不允许 open 失败逃逸：
 * 重试 + disposed 旗标 + 降级（无域时路由返回 503）。
 */
import { defineDomain } from '@deepseek-ai/dsh-storage-domain';
import { rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const COLONY_BUCKET = z.object({
  placed: z.array(z.any()).default([]),
  overrides: z.record(z.any()).default({}),
  wires: z.array(z.any()).default([]),
  sessionConfigs: z.record(z.any()).default({}),
});

const COLONY_DOMAIN = defineDomain({
  name: 'colony_colony',
  version: 1,
  tables: {
    saves: { valueSchema: COLONY_BUCKET },
  },
});

function json(res, code, payload) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

export const inject = ['storageDomain', 'webServer', 'agentPresets', 'sessionPersistence', 'systemPrompt', 'sessionController', 'workspaceChanges'];

export function apply(ctx) {
  let domain = null;
  let rev = 0;
  let disposed = false;
  let openAttempt = 0;
  const disposers = [];

  function table() {
    return domain.table('saves');
  }

  const registeredPaths = {};
  function registerRoutes(list) {
    for (const route of list) {
      if (registeredPaths[route.path]) continue;
      try {
        disposers.push(ctx.webServer.register(route));
        registeredPaths[route.path] = true;
        try { console.log('[dsh-colony] route registered: ' + route.path); } catch (e) { /* ignore */ }
      } catch (error) {
        try { console.error('[dsh-colony] route register failed: ' + route.path + ' ' + String((error && error.message) || error)); } catch (e) { /* ignore */ }
      }
    }
  }

  /* ---------- 并行会话感知（提示词分区，ADR-0043） ----------
   * sessionRef 连线的两个会话互相感知：每 10s 后台刷新同行快照
   * （状态/意图/最近改动文件），分区提供者同步读缓存注入系统提示。
   * 数据源：domain 表；热重载残留（already-open）时回退读落盘 JSON。 */
  const aware = { peers: {}, slots: {}, lastLog: '' };
  let awareBusy = false;

  function basename(p) {
    const s = String(p || '');
    const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    return i >= 0 ? s.slice(i + 1) : s;
  }

  async function loadSavesRaw() {
    if (domain) {
      const out = {};
      const t = domain.table('saves');
      for (const key of t.keys()) out[key] = t.get(key);
      return out;
    }
    const dir = process.env.DSH_PROFILE_DIR;
    const candidates = [];
    if (process.env.DSH_HOME) candidates.push(join(process.env.DSH_HOME, 'storages', 'colony_colony.json'));
    if (dir) candidates.push(join(dir, '..', '..', 'storages', 'colony_colony.json'));
    try { candidates.push(join(homedir(), '.dsh', 'storages', 'colony_colony.json')); } catch (e) { /* ignore */ }
    try { candidates.push(join(fileURLToPath(import.meta.url), '..', '..', '..', '..', '..', 'storages', 'colony_colony.json')); } catch (e) { /* ignore */ }
    for (const p of candidates) {
      try {
        const text = await readFile(p, 'utf8');
        const parsed = JSON.parse(text);
        return (parsed && parsed.tables && parsed.tables.saves) || {};
      } catch (e) { /* 试下一个候选路径 */ }
    }
    try { console.warn('[dsh-colony] awareness: saves file not found at: ' + candidates.join(' | ')); } catch (e) { /* ignore */ }
    return {};
  }

  function extractMessageText(message) {
    if (!message) return '';
    if (typeof message.text === 'string') return message.text;
    const blocks = message.content || message.blocks;
    if (!Array.isArray(blocks)) return '';
    return blocks
      .filter(function (b) { return b && b.type === 'text' && typeof b.text === 'string'; })
      .map(function (b) { return b.text; })
      .join('');
  }

  function collectBuildingOwner(saves) {
    const buildingOwner = {};
    for (const key of Object.keys(saves)) {
      const bucket = saves[key] || {};
      for (const b of bucket.placed || []) {
        if (b && b.typeId === 'session.building' && b.boundSessionId) {
          buildingOwner[b.id] = b.boundSessionId;
        }
      }
    }
    return buildingOwner;
  }

  function wiringPeers(saves, buildingOwner) {
    const out = {};
    const offSet = {};
    for (const key of Object.keys(saves)) {
      const bucket = saves[key] || {};
      for (const w of bucket.wires || []) {
        if (!w || w.kind !== 'sessionRef') continue;
        const a = buildingOwner[w.from];
        const b = buildingOwner[w.to];
        if (!a || !b || a === b) continue;
        const entry = out[b] = out[b] || { peers: [], lines: [] };
        const pa = out[a] = out[a] || { peers: [], lines: [] };
        if (entry.peers.indexOf(a) === -1) entry.peers.push(a);
        if (pa.peers.indexOf(b) === -1) pa.peers.push(b);
        // 按线携带模板：无则用默认模板（渲染在快照可得处进行）
        entry.lines.push({ peer: a, template: w.template || null });
      }
      for (const b of bucket.placed || []) {
        if (b && b.typeId === 'session.building' && b.boundSessionId
          && b.config && b.config.awareness === false) {
          offSet[b.boundSessionId] = true;
        }
      }
    }
    return { map: out, off: offSet };
  }

  function wiringSlots(saves, buildingOwner) {
    const slotById = {};
    const placedBy = {};
    for (const key of Object.keys(saves)) {
      const bucket = saves[key] || {};
      for (const b of bucket.placed || []) {
        if (b && b.typeId === 'container.subagentSlot') slotById[b.id] = b;
        if (b) placedBy[key + ':' + b.id] = b;
      }
    }
    function lookup(key, id) { return placedBy[key + ':' + id] || null; }
    const out = {};
    for (const key of Object.keys(saves)) {
      const bucket = saves[key] || {};
      // 每个槽位的线上覆盖：接入的 prompt/model 线优先于槽位自身配置
      const wiredPrompt = {};
      const wiredModel = {};
      for (const w of bucket.wires || []) {
        if (!w) continue;
        if (w.kind === 'prompt' && slotById[w.to]) {
          const src = lookup(key, w.from);
          const t = src && src.typeId === 'resource.prompt'
            ? String((src.config && src.config.text) || '').trim()
            : '';
          if (t) wiredPrompt[w.to] = t;
        }
        if (w.kind === 'model' && slotById[w.to]) {
          const src = lookup(key, w.from);
          const m = src && src.typeId === 'resource.model'
            ? String((src.config && src.config.model) || '').trim()
            : '';
          if (m) wiredModel[w.to] = m;
        }
      }
      for (const w of bucket.wires || []) {
        if (!w || w.kind !== 'subagentSlot') continue;
        const owner = buildingOwner[w.to];
        const slot = slotById[w.from];
        if (!owner || !slot) continue;
        const list = out[owner] = out[owner] || [];
        const model = wiredModel[slot.id] || (slot.config && slot.config.model);
        const prompt = wiredPrompt[slot.id] || (slot.config && slot.config.prompt);
        let line = '槽 ' + (list.length + 1) + ': ' + (model ? '模型=' + model : '模型=继承当前选择');
        if (prompt) line += ' · 附加指令: ' + String(prompt).replace(/\s+/g, ' ').trim().slice(0, 100);
        list.push(line);
      }
    }
    return out;
  }

  async function peerIntent(peerId) {
    try {
      const page = await ctx.sessionController.events(
        { address: { kind: 'session', sessionId: peerId }, maxMessages: 8 }, undefined);
      const records = (page && page.records) || [];
      for (let i = records.length - 1; i >= 0; i--) {
        const ev = records[i] && records[i].event;
        if (ev && ev.type === 'user/message') {
          const t = extractMessageText(ev.data && ev.data.message).replace(/\s+/g, ' ').trim();
          if (t) return t.slice(0, 80);
        }
      }
    } catch (e) { /* 会话记录不可读时留空 */ }
    return '';
  }

  async function peerFiles(peerId) {
    try {
      const st = await ctx.sessionController.state({ sessionId: peerId }, undefined);
      const seq = st && typeof st.cursor === 'number' ? st.cursor : 0;
      const sum = await ctx.workspaceChanges.summary(peerId, seq);
      const files = sum && Array.isArray(sum.files) ? sum.files : [];
      return files
        .map(function (f) { return String((f && (f.path || f.display || f.name)) || ''); })
        .filter(Boolean);
    } catch (e) { return []; }
  }

  async function refreshAwareness() {
    if (awareBusy || disposed) return;
    awareBusy = true;
    try {
      const saves = await loadSavesRaw();
      const buildingOwner = collectBuildingOwner(saves);
      const wiring = wiringPeers(saves, buildingOwner);
      const slotMap = wiringSlots(saves, buildingOwner);
      const DEFAULT_PEER_TEMPLATE = '存在一个并行会话:{sessionId}({status}),意图:{intent},最近改动:{files}';
      function renderTpl(tpl, vars) {
        return String(tpl || DEFAULT_PEER_TEMPLATE).replace(/\{(\w+)\}/g, function (m, k) {
          return vars[k] != null ? String(vars[k]) : m;
        });
      }
      const ids = Object.keys(wiring.map).filter(function (id) {
        if (wiring.off[id]) return false;
        return wiring.map[id].peers.length > 0 || (slotMap[id] && slotMap[id].length > 0);
      });
      const peers = {};
      const slots = {};
      if (ids.length) {
        let items = [];
        try {
          const list = await ctx.sessionController.list({}, undefined);
          items = (list && list.items) || [];
        } catch (e) { items = []; }
        const byId = {};
        for (const s of items) byId[String(s.sessionId)] = s;
        for (const id of ids.slice(0, 12)) {
          const own = byId[id];
          const ownFiles = await peerFiles(id);
          const lines = [];
          const seenPeers = [];
          const seenTpl = [];
          // 按线逐条渲染：每根 sessionRef 线一行（各自可携带自定义模板）
          for (const pw of wiring.map[id].lines) {
            if (seenPeers.indexOf(pw.peer) !== -1 && seenTpl.indexOf(pw.template) !== -1) continue;
            seenPeers.push(pw.peer);
            seenTpl.push(pw.template);
            const s = byId[pw.peer];
            const vars = {
              sessionId: pw.peer,
              status: s ? (s.running ? '运行中' : (s.agentAvailable ? '空闲' : '未激活')) : '离线',
              cwdName: basename(s && s.cwd) || pw.peer.slice(0, 13),
            };
            vars.intent = await peerIntent(pw.peer);
            const pf = await peerFiles(pw.peer);
            vars.files = pf.slice(0, 3).join(', ');
            let line = renderTpl(pw.template, vars);
            const overlap = ownFiles.filter(function (f) { return vars.files.indexOf(f) !== -1; });
            if (overlap.length) {
              line += '\n  ⚠ 你与它都在改: ' + overlap.join(', ') + ' —— 先协调分工再动手';
            }
            lines.push(line);
          }
          if (lines.length) peers[id] = lines;
          if (slotMap[id] && slotMap[id].length) slots[id] = slotMap[id];
        }
      }
      aware.peers = peers;
      aware.slots = slots;
      const sig = JSON.stringify(peers);
      if (sig !== aware.lastLog) {
        aware.lastLog = sig;
        try { console.log('[dsh-colony] peer awareness wired: ' + Object.keys(peers).length + ' session(s)'); } catch (e) { /* ignore */ }
      }
    } catch (error) {
      try { console.warn('[dsh-colony] awareness refresh failed: ' + String((error && error.message) || error)); } catch (e) { /* ignore */ }
    } finally {
      awareBusy = false;
    }
  }

  if (ctx.systemPrompt) {
    try {
      disposers.push(ctx.systemPrompt.section({
        name: 'colony_peer_awareness',
        order: -900,
        interpolate: false,
        text: function (assembleContext) {
          const s = assembleContext && assembleContext.session;
          if (!s || !s.header) return '';
          const id = String(s.header.id || '');
          const lines = (aware.peers || {})[id];
          const slots = (aware.slots || {})[id];
          if ((!lines || !lines.length) && (!slots || !slots.length)) return '';
          let t = '';
          if (lines && lines.length) {
            t += '〔并行会话感知】以下会话与你在同一殖民地并行工作（连线建立）。'
              + '避免修改它们正在改的文件；需要更多细节时，可自行查询这些会话的记录（id 已附）：\n'
              + lines.join('\n');
          }
          if (slots && slots.length) {
            t += (t ? '\n' : '')
              + '〔子代理槽】你已接入 ' + slots.length + ' 个子代理槽位，最多可同时派生 '
              + slots.length + ' 个子代理，按以下模板分工。派生子代理时：选用槽位指定的模型，'
              + '并把该槽的附加指令完整转达给它：\n'
              + slots.join('\n');
          }
          return t;
        },
      }));
      try { console.log('[dsh-colony] peer awareness section registered'); } catch (e) { /* ignore */ }
    } catch (error) {
      try { console.error('[dsh-colony] awareness section register failed: ' + String((error && error.message) || error)); } catch (e) { /* ignore */ }
    }
  }
  const awareTimer = setInterval(function () { refreshAwareness(); }, 10000);
  disposers.push(function () { clearInterval(awareTimer); });
  setTimeout(function () { try { refreshAwareness(); } catch (e) { /* ignore */ } }, 2500);

  const routes = [
    {
      kind: 'exact',
      path: '/api/colony/state',
      async handler(req, res) {
        try {
          if (!domain) {
            json(res, 503, { error: 'colony domain unavailable' });
            return;
          }
          if (req.method === 'GET') {
            const saves = {};
            for (const key of table().keys()) {
              saves[key] = table().get(key);
            }
            json(res, 200, { rev: rev, saves: saves });
            return;
          }
          if (req.method === 'POST') {
            let body = '';
            for await (const chunk of req) body += chunk;
            const parsed = JSON.parse(body || '{}');
            const saves = parsed && parsed.saves;
            if (!saves || typeof saves !== 'object' || Array.isArray(saves)) {
              json(res, 400, { error: 'saves object required' });
              return;
            }
            for (const wsId of Object.keys(saves)) {
              await table().put(wsId, COLONY_BUCKET.parse(saves[wsId]));
            }
            rev += 1;
            json(res, 200, { rev: rev });
            return;
          }
          json(res, 405, { error: 'method not allowed' });
        } catch (error) {
          json(res, 500, { error: String((error && error.message) || error) });
        }
      },
    },
    {
      kind: 'exact',
      path: '/api/colony/purge',
      async handler(req, res) {
        try {
          let body = '';
          for await (const chunk of req) body += chunk;
          const parsed = JSON.parse(body || '{}');
          if (!parsed.sessionId) {
            json(res, 400, { error: 'sessionId required' });
            return;
          }
          const snapshot = await ctx.sessionPersistence.stat(parsed.sessionId, undefined);
          if (!snapshot) {
            json(res, 200, { purged: true, already: true });
            return;
          }
          const location = snapshot.location;
          if (!location || !location.path) {
            json(res, 200, { purged: false, reason: 'storage backend exposes no file path' });
            return;
          }
          const target = String(location.path);
          await rm(target, { force: true, recursive: true });
          json(res, 200, { purged: true, path: target });
        } catch (error) {
          json(res, 500, { error: String((error && error.message) || error) });
        }
      },
    },
    {
      kind: 'exact',
      path: '/api/colony/presets',
      async handler(req, res) {
        try {
          const list = await ctx.agentPresets.list();
          const presets = (list || []).map(function (p) {
            return { id: p.id, name: p.name, description: p.description, broken: p.broken };
          });
          json(res, 200, { presets: presets });
        } catch (error) {
          json(res, 500, { error: String((error && error.message) || error) });
        }
      },
    },
  ];

  function boot() {
    if (disposed) return;
    openAttempt += 1;
    let opened = null;
    Promise.resolve()
      .then(function () {
        return ctx.storageDomain.open(COLONY_DOMAIN);
      })
      .then(function (d) {
        if (disposed) {
          try { d.close(); } catch (e) { /* ignore */ }
          return;
        }
        opened = d;
        domain = d;
        registerRoutes(routes);
      })
      .catch(function (error) {
        domain = null;
        try { if (opened) opened.close(); } catch (e) { /* ignore */ }
        opened = null;
        if (disposed) return;
        // 可观测性：boot 失败绝不能静默（ADR-0023 铁律 1 的补充）
        const msg = String((error && error.message) || error);
        try { console.error('[dsh-colony] storageDomain.open failed (' + openAttempt + '/60): ' + msg); } catch (e) { /* ignore */ }
        // 热重载残留：旧实例仍持有 domain 时，purge 不依赖 domain，立即单独注册，
        // 保证「拆除=真删除」立即可用；state/presets 由旧实例继续服务直到进程重启。
        if (msg.indexOf('already open') !== -1) {
          registerRoutes(routes.filter(function (r) { return r.path === '/api/colony/purge'; }));
        }
        if (openAttempt <= 60) {
          setTimeout(boot, 500);
        }
        // 超过上限：降级存活（无域无路由），绝不抛出
      });
  }

  boot();

  return function () {
    disposed = true;
    disposers.forEach(function (d) {
      try { d(); } catch (e) { /* ignore */ }
    });
    if (domain) {
      try { domain.close(); } catch (e) { /* ignore */ }
      domain = null;
    }
  };
}
