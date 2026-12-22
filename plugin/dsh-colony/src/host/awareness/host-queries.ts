/**
 * 感知刷新的宿主查询（peerIntent / peerFiles）。
 * 来源：index.js peerIntent(L199-213) / peerFiles(L215-225)。
 */
import type { HostContext, SessionListItem } from '../types/dsh';
import { errorMessage, logWarn } from '../log';

/** 从消息对象抽文本（共享实现）。 */
function textOf(message: unknown): string {
  if (!message) return '';
  const m = message as { text?: unknown; content?: unknown; blocks?: unknown };
  if (typeof m.text === 'string') return m.text;
  const blocks = m.content !== undefined ? m.content : m.blocks;
  if (!Array.isArray(blocks)) return '';
  return (blocks as { type?: string; text?: string }[])
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('');
}

/** 最近 8 条记录里最后一条用户消息，截 80 字。 */
export async function peerIntent(ctx: HostContext, peerId: string): Promise<string> {
  try {
    const page = await ctx.sessionController?.events(
      { address: { kind: 'session', sessionId: peerId }, maxMessages: 8 },
      undefined,
    );
    const records = (page && page.records) || [];
    for (let i = records.length - 1; i >= 0; i--) {
      const ev = records[i] && records[i].event;
      if (ev && ev.type === 'user/message') {
        const t = textOf((ev.data as { message?: unknown } | undefined)?.message).replace(/\s+/g, ' ').trim();
        if (t) return t.slice(0, 80);
      }
    }
  } catch {
    // 会话记录不可读时留空
  }
  return '';
}

/** 会话文件改动摘要（cursor 之后），取路径名列表。 */
export async function peerFiles(ctx: HostContext, peerId: string): Promise<string[]> {
  try {
    const st = await ctx.sessionController?.state({ sessionId: peerId }, undefined);
    const seq = st && typeof st.cursor === 'number' ? st.cursor : 0;
    const sum = await ctx.workspaceChanges!.summary(peerId, seq);
    const files = (sum && Array.isArray(sum.files) ? sum.files : []) as { path?: string; display?: string; name?: string }[];
    return files
      .map((f) => String((f && (f.path || f.display || f.name)) || ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function basename(p: unknown): string {
  const s = String(p || '');
  const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  return i >= 0 ? s.slice(i + 1) : s;
}

/** 会话清单（byId 索引）。 */
export async function listSessions(ctx: HostContext): Promise<Map<string, SessionListItem>> {
  const byId = new Map<string, SessionListItem>();
  try {
    const page = await ctx.sessionController?.list({}, undefined);
    for (const s of (page && page.items) || []) {
      const id = String(s.sessionId || s.id || '');
      if (id) byId.set(id, s);
    }
  } catch (error) {
    logWarn('awareness: session list failed', errorMessage(error));
  }
  return byId;
}
