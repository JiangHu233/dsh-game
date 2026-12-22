/**
 * DSH殖民地 Client 半入口：模块注册 + 槽位接线（V7.1 L7-16 + L5960-6025 移植）。
 * esbuild 包裹层（scripts/build.mjs）把本模块产物包成
 * window.__ModuleLoader__.load({ id, factory(require){...} }) 的宿主注册格式。
 */
import React from 'react';
import { ColonyIcon } from './game/helpers';
import { ColonyView } from './components/shell';
import { ColonyConversationStage } from './components/chat';
import { DICT, bindLocale } from './i18n/dict';
import { clientState as state } from './runtime/state';

declare global {
  interface Window {
    __COLONY_DEBUG?: Record<string, unknown>;
  }
}

const inject = [
  'slots',
  'workspaces',
  'sessions',
  'uiWorkspace',
  'layout',
  'remote',
  'remote.session',
  'remote.llm',
  'remote.models',
  'remote.account',
  'remote.workspaceFiles',
];

function apply(ctx: Record<string, any>): void {
  try {
    window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, {
      apply: true,
      slots: Boolean(ctx.slots),
      services: ['slots', 'workspaces', 'sessions', 'uiWorkspace', 'layout'].filter((key) => Boolean(ctx[key])),
      remote: typeof ctx.remote,
    });
  } catch { /* ignore */ }
  state.services = ['slots', 'workspaces', 'sessions', 'uiWorkspace', 'layout'].filter((key) => Boolean(ctx[key]));
  state.uiWorkspace = ctx.uiWorkspace || null;
  state.layout = ctx.layout || null;
  state.remote = ctx.remote || null;
  state.sessionsSvc = ctx.sessions || null;
  state.workspaces = ctx.workspaces || null;
  if (state.remote && state.remote.llm && state.remote.llm.listProviders) {
    state.remote.llm.listProviders().then((providers: unknown[]) => {
      state.providers = (providers || []).filter((p: any) => p && p.id);
    }).catch(() => {
      state.providers = [];
    });
  }
  try {
    ctx.locale.register('dsh-colony', 'zh', DICT.zh);
    ctx.locale.register('dsh-colony', 'en', DICT.en);
    const t = ctx.locale.bind('dsh-colony');
    state.t = typeof t === 'function' ? t : null;
    bindLocale(state.t as ((key: string) => unknown) | null);
  } catch {
    state.t = null;
    bindLocale(null);
  }
  try {
    ctx.slots.inject('main', () =>
      ctx.slots.register(
        {
          name: 'main',
          key: 'colony',
          // 声明 session 子槽 → 条目拿到 SessionProvider + renderSlot（V7.2 原生会话窗口）
          children: { 'colony.session.stage': { kind: 'single', scope: 'session' } },
        },
        ColonyView,
      ),
    );
    ctx.slots.inject('colony.session.stage', () =>
      ctx.slots.register({ name: 'colony.session.stage' }, ColonyConversationStage),
    );
    ctx.slots.inject('sidebar.panellist', () =>
      ctx.slots.register(
        { name: 'sidebar.panellist', id: 'colony', order: 9, label: 'DSH殖民地' },
        ColonyIcon,
      ),
    );
    try {
      window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, { injected: true });
    } catch { /* ignore */ }
  } catch (error) {
    try {
      window.__COLONY_DEBUG = Object.assign({}, window.__COLONY_DEBUG, {
        injectError: String((error && (error as Error).message) || error),
      });
    } catch { /* ignore */ }
  }
  void React;
}

export { inject, apply };
