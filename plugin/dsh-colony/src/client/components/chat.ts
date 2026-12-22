// @ts-nocheck
// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。
/** 原生会话舞台装配（V7.1 L2806-2844 原样移植）。 */
import React from 'react';
const h = React.createElement;
import { clientState as state } from '../runtime/state';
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
export { ColonyFixedChatView, ColonyConversationStage };

