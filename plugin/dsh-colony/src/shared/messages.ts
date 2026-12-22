/**
 * 会话消息文本抽取：从 Host 消息对象（text 直出或 content/blocks 数组）提取纯文本。
 * 来源：index.js extractMessageText(L98-107)；client.js 同逻辑内联副本(L3206-3215)
 * —— 两份实现合并为这一份。
 */

export function extractMessageText(message: unknown): string {
  if (!message) return '';
  const m = message as { text?: unknown; content?: unknown; blocks?: unknown };
  if (typeof m.text === 'string') return m.text;
  const blocks = m.content !== undefined ? m.content : m.blocks;
  if (!Array.isArray(blocks)) return '';
  return blocks
    .filter((b: any) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b: any) => b.text)
    .join('');
}
