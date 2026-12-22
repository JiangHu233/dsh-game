/**
 * 契约层：Host 半与 Client 半共享的身份与红线常量。
 * 这些值构成外部契约（存档、路由、槽位接线），一律不许改动 ——
 * 改名即破坏：存档读不回、路由 404、面板不出现。测试钉住字面值。
 */

/** 插件身份：client bundle id 与 patch 清单名（cordis.patch.yml 的 name 字段）。 */
export const PLUGIN_ID = '@local/dsh-colony';
/** patch 清单条目短 id（cordis.patch.yml 的 id 字段）。 */
export const PATCH_ID = 'dsh-colony';
/** 浏览器调试全局（window.__COLONY_DEBUG）。 */
export const DEBUG_GLOBAL = '__COLONY_DEBUG';

/* ---------- 存储域（ADR-0023：域名全局唯一，必须带包名前缀） ---------- */
export const DOMAIN_NAME = 'colony_colony';
export const DOMAIN_VERSION = 1;
export const SAVES_TABLE = 'saves';

/* ---------- HTTP 桥（client 同源 fetch；auth 缺省 required） ---------- */
export const ROUTE_STATE = '/api/colony/state';
export const ROUTE_PURGE = '/api/colony/purge';
export const ROUTE_PRESETS = '/api/colony/presets';
/** D 阶段启用：Host 自动化运行态（页面只读）。 */
export const ROUTE_RUNTIME = '/api/colony/runtime';
/** 手动操作（页面按钮 → Host 执行器，单一执行方）。 */
export const ROUTE_ACTIVATE = '/api/colony/activate';
export const ROUTE_PROBE = '/api/colony/probe';
export const ROUTE_RESET = '/api/colony/reset';

/* ---------- 浏览器本地键（行为保持红线） ---------- */
export const LS_LAYOUT_KEY = 'dsh.colony.layout.v2';
export const LS_VIEW_KEY = 'dsh.colony.view.v1';
export const LS_DEMO_KEY = 'dsh.colony.demo.v3';

/* ---------- 槽位三处同字符串接线（sidebar id ≡ main key ≡ selectPanel） ---------- */
export const SLOT_MAIN = 'main';
export const SLOT_MAIN_KEY = 'colony';
export const SLOT_SIDEBAR = 'sidebar.panellist';
export const SIDEBAR_ENTRY_ID = 'colony';
export const SLOT_SESSION_STAGE = 'colony.session.stage';

/* ---------- systemPrompt 分区（ADR-0043 并行会话感知） ---------- */
export const AWARENESS_SECTION_NAME = 'colony_peer_awareness';
export const AWARENESS_SECTION_ORDER = -900;
