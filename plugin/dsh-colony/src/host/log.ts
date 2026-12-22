/**
 * 安全日志：V7.1 index.js 的 try{console.*}catch 模式收敛。
 * 日志绝不抛出（ADR-0023：任何失败都不允许逃逸）。
 */

function format(args: unknown[]): string {
  return args
    .map((a) => (a instanceof Error ? String(a.message) : typeof a === 'string' ? a : String(a)))
    .join(' ');
}

export function logInfo(...args: unknown[]): void {
  try { console.log('[dsh-colony]', format(args)); } catch { /* ignore */ }
}

export function logWarn(...args: unknown[]): void {
  try { console.warn('[dsh-colony]', format(args)); } catch { /* ignore */ }
}

export function logError(...args: unknown[]): void {
  try { console.error('[dsh-colony]', format(args)); } catch { /* ignore */ }
}

/** 错误 → 可读消息。 */
export function errorMessage(error: unknown): string {
  return String((error && (error as Error).message) || error);
}
