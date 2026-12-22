import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLUGIN_ID,
  PATCH_ID,
  DEBUG_GLOBAL,
  DOMAIN_NAME,
  DOMAIN_VERSION,
  SAVES_TABLE,
  ROUTE_STATE,
  ROUTE_PURGE,
  ROUTE_PRESETS,
  ROUTE_RUNTIME,
  LS_LAYOUT_KEY,
  LS_VIEW_KEY,
  LS_DEMO_KEY,
  SLOT_MAIN,
  SLOT_MAIN_KEY,
  SLOT_SIDEBAR,
  SIDEBAR_ENTRY_ID,
  SLOT_SESSION_STAGE,
  AWARENESS_SECTION_NAME,
  AWARENESS_SECTION_ORDER,
} from '../src/shared/contract';

test('契约红线：身份字符串与 V7.1 完全一致', () => {
  assert.equal(PLUGIN_ID, '@local/dsh-colony');
  assert.equal(PATCH_ID, 'dsh-colony');
  assert.equal(DEBUG_GLOBAL, '__COLONY_DEBUG');
});

test('契约红线：存储域与路由路径', () => {
  assert.equal(DOMAIN_NAME, 'colony_colony');
  assert.equal(DOMAIN_VERSION, 1);
  assert.equal(SAVES_TABLE, 'saves');
  assert.equal(ROUTE_STATE, '/api/colony/state');
  assert.equal(ROUTE_PURGE, '/api/colony/purge');
  assert.equal(ROUTE_PRESETS, '/api/colony/presets');
  assert.equal(ROUTE_RUNTIME, '/api/colony/runtime');
});

test('契约红线：浏览器本地键', () => {
  assert.equal(LS_LAYOUT_KEY, 'dsh.colony.layout.v2');
  assert.equal(LS_VIEW_KEY, 'dsh.colony.view.v1');
  assert.equal(LS_DEMO_KEY, 'dsh.colony.demo.v3');
});

test('契约红线：槽位三处同字符串接线', () => {
  assert.equal(SLOT_MAIN, 'main');
  assert.equal(SLOT_MAIN_KEY, 'colony');
  assert.equal(SLOT_SIDEBAR, 'sidebar.panellist');
  assert.equal(SIDEBAR_ENTRY_ID, 'colony');
  assert.equal(SIDEBAR_ENTRY_ID, SLOT_MAIN_KEY);
  assert.equal(SLOT_SESSION_STAGE, 'colony.session.stage');
});

test('契约红线：并行感知分区', () => {
  assert.equal(AWARENESS_SECTION_NAME, 'colony_peer_awareness');
  assert.equal(AWARENESS_SECTION_ORDER, -900);
});
