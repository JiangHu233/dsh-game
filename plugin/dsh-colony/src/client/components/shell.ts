// @ts-nocheck
// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。
/** ColonyView / SafeZone / ErrorBoundary（V7.1 L5097-5152 原样移植）。 */
import React from 'react';
const h = React.createElement;
import { styles } from '../styles/styles';
import { Body } from '../pages/body';
import { tr } from '../i18n/dict';
import { useClock } from '../game/helpers';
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
export { ColonyView, SafeZone, ErrorBoundary, DialogErrorBoundary };

