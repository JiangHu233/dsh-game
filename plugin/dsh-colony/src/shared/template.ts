/**
 * 感知模板渲染：sessionRef 线携带的 {word} 占位模板。
 * 来源：index.js DEFAULT_PEER_TEMPLATE(L235) 与 renderTpl(L236-240)。
 * 模板字符串是外部契约（存档线上保存过的旧模板仍要能渲染）。
 */

export const DEFAULT_PEER_TEMPLATE =
  '存在一个并行会话:{sessionId}({status}),意图:{intent},最近改动:{files}';

export type TemplateVars = Record<string, string | number | null | undefined>;

/** 渲染模板：{word} 替换为 vars[word]；未提供的占位符原样保留。 */
export function renderTemplate(tpl: string | null | undefined, vars: TemplateVars): string {
  return String(tpl || DEFAULT_PEER_TEMPLATE).replace(/\{(\w+)\}/g, (m, k: string) => {
    const v = vars[k];
    return v !== null && v !== undefined ? String(v) : m;
  });
}
