/**
 * 页面侧运行时桥：rev 记录 + uuid（V7.1 L44-51 原样移植）。
 * BRIDGE 仅用于识别外部写入（rev 变化）与写后读抑制；无乐观锁（ADR-0044 语义不变）。
 */

export const BRIDGE = { rev: 0, lastWrite: 0, writeTimer: 0 };

export function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
