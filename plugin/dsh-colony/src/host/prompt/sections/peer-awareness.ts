/**
 * systemPrompt 分区（ADR-0043 并行会话感知 + 子代理槽）。
 * 来源：index.js L300-333。分区 name/order 是外部契约（shared/contract 红线）。
 */
import type { HostContext, SystemPromptAssembleContext } from '../../types/dsh';
import { AWARENESS_SECTION_NAME, AWARENESS_SECTION_ORDER } from '../../../shared/contract';
import type { AwarenessCache } from '../../awareness/index';
import { AWARENESS_HEADER, subagentSlotSection } from '../../prompts';

export function registerPeerAwarenessSection(
  ctx: HostContext,
  cache: AwarenessCache,
  addDisposer: (d: () => void) => void,
): void {
  if (!ctx.systemPrompt) return;
  try {
    addDisposer(
      ctx.systemPrompt.section({
        name: AWARENESS_SECTION_NAME,
        order: AWARENESS_SECTION_ORDER,
        interpolate: false,
        text(assembleContext: SystemPromptAssembleContext): string {
          const s = assembleContext && assembleContext.session;
          if (!s || !s.header) return '';
          const id = String(s.header.id || '');
          const lines = (cache.peers || {})[id];
          const slots = (cache.slots || {})[id];
          if ((!lines || !lines.length) && (!slots || !slots.length)) return '';
          let t = '';
          if (lines && lines.length) t += AWARENESS_HEADER + lines.join('\n');
          if (slots && slots.length) t += (t ? '\n' : '') + subagentSlotSection(slots);
          return t;
        },
      }),
    );
    // 日志面（原 'peer awareness section registered'）
    try { console.log('[dsh-colony] peer awareness section registered'); } catch { /* ignore */ }
  } catch (error) {
    try {
      console.error('[dsh-colony] awareness section register failed: ' + String((error && (error as Error).message) || error));
    } catch { /* ignore */ }
  }
}
