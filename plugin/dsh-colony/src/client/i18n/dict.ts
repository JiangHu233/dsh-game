/**
 * 界面字典与翻译函数（V7.1 DICT/tr 原样移植；F 阶段全量国际化时扩展 key 面）。
 * tr 的后备值保持中文（与 V7.1 行为一致）。
 */

export const DICT: Record<string, Record<string, string>> = {
  zh: {
    'hud.sessions': '会话总数', 'hud.done': '已完成', 'hud.unfinished': '未完成', 'hud.aborted': '中止',
    'hud.running': '运行中',
    'cat.session': '会话', 'cat.processor': '处理器', 'cat.resource': '资源', 'cat.logic': '逻辑', 'cat.container': '容器',
    'quick.side': '概览',
  },
  en: {
    'hud.sessions': 'Sessions', 'hud.done': 'Completed', 'hud.unfinished': 'In progress', 'hud.aborted': 'Aborted',
    'hud.running': 'Running',
    'cat.session': 'Sessions', 'cat.processor': 'Processors', 'cat.resource': 'Resources', 'cat.logic': 'Logic', 'cat.container': 'Containers',
    'quick.side': 'Overview',
  },
};

/** 宿主 locale 绑定句柄（apply 时写入）。 */
let boundT: ((key: string) => unknown) | null = null;

export function bindLocale(t: ((key: string) => unknown) | null): void {
  boundT = t;
}

export function getBoundLocale(): ((key: string) => unknown) | null {
  return boundT;
}

export function tr(key: string, fallback: string): string {
  try {
    if (!boundT) return fallback;
    const s = boundT(key);
    return typeof s === 'string' && s ? s : fallback;
  } catch {
    return fallback;
  }
}
