/**
 * 连线内容解析（“连线即配置”的核心）：端口输入的提示词折叠、模型解析、
 * 管线传输内容预览。来源：client.js parseModelSpec(L3748) / computePreview(L3649-3669)
 * / collectPromptTexts(L3671-3698) / placedPromptText(L3700-3704) /
 * wireContentOf(L3707-3746) / connectedModelSpec(L3817-3827)。
 *
 * 统一供三处消费：页面预览、启动装配、服务端系统提示——预览即实际。
 * （连线优先级统一在 E 阶段调整；本文件先忠实镜像现行行为。）
 */
import type { PlacedBuilding } from './bucket';
import type { Wire } from './definitions/wires';

export interface WiringContext {
  wires: Wire[];
  placedById: Record<string, PlacedBuilding>;
}

export interface ModelSpec {
  provider: string;
  model: string;
}

/** 'provider/model' → { provider, model }；无斜杠或空值返回 null。 */
export function parseModelSpec(modelStr: string | undefined | null): ModelSpec | null {
  if (!modelStr || modelStr.indexOf('/') === -1) return null;
  const idx = modelStr.indexOf('/');
  return { provider: modelStr.slice(0, idx), model: modelStr.slice(idx + 1) };
}

/** 处理器合成的即时预览（清单/拼接/模板/分节）。 */
export function computePreview(
  typeId: string,
  cfg: Record<string, unknown> | undefined,
  texts: string[],
): string {
  const config = cfg || {};
  if (typeId === 'processor.promptList') {
    const fmt = String(config.format || '1. 2. 3.');
    return texts
      .map((t, i) => {
        if (fmt === '① ② ③') return '①②③④⑤⑥⑦⑧⑨'.charAt(i) + ' ' + t;
        if (fmt === 'A. B. C.') return String.fromCharCode(65 + i) + '. ' + t;
        return i + 1 + '. ' + t;
      })
      .join('\n');
  }
  if (typeId === 'processor.direct') {
    return texts.join(String(config.sep || '\\n').replace('\\n', '\n'));
  }
  if (typeId === 'processor.template') {
    return String(config.template || '{1}').replace(/\{(\d+)\}/g, (_m, n: string) => texts[Number(n) - 1] || '');
  }
  if (typeId === 'processor.section') {
    const heads = String(config.sections || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    return heads.map((h, i) => '【' + h + '】' + (texts[i] || '')).join('\n');
  }
  return texts.join('\n');
}

const PROCESSOR_PREFIX = 'processor.';

/**
 * 汇集一座建筑的提示词输入：线上覆盖文本 > resource.prompt 配置 >
 * 处理器链递归折叠（深度上限 2，防环）。
 */
export function collectPromptTexts(ctx: WiringContext, placedRaw: PlacedBuilding, depth: number): string[] {
  const inputs = (ctx.wires || []).filter((w) => w.to === placedRaw.id && w.kind === 'prompt');
  const texts: string[] = [];
  inputs.forEach((w) => {
    // 线覆盖优先：该线自带提示词文本时直接使用（每线独立优化）
    if (typeof w.text === 'string' && w.text.trim()) {
      texts.push(w.text);
      return;
    }
    const src = ctx.placedById[w.from];
    if (!src) return;
    if (src.typeId === 'resource.prompt') {
      const t = (src.config || {}) as { text?: unknown };
      if (t.text) texts.push(String(t.text));
      return;
    }
    if (src.typeId && src.typeId.indexOf(PROCESSOR_PREFIX) === 0 && depth < 2) {
      const raw = ctx.placedById[src.id];
      if (!raw) return;
      const sub = collectPromptTexts(ctx, raw, depth + 1);
      if (sub.length) texts.push(computePreview(src.typeId, raw.config, sub));
    }
  });
  return texts;
}

/** 建筑的最终输入提示词：连线折叠优先，退回自身 config.prompt。 */
export function placedPromptText(ctx: WiringContext, placedRaw: PlacedBuilding): string {
  const direct = collectPromptTexts(ctx, placedRaw, 0);
  if (direct.length) return direct.join('\n');
  const cfg = (placedRaw.config || {}) as { prompt?: unknown };
  return cfg.prompt ? String(cfg.prompt) : '';
}

/** 目标建筑接入的第一条可用模型线（现行语义：作为自身配置的回退）。 */
export function connectedModelSpec(ctx: WiringContext, targetId: string): ModelSpec | null {
  const wires = (ctx.wires || []).filter((w) => w.kind === 'model' && w.to === targetId);
  for (let i = 0; i < wires.length; i++) {
    const src = ctx.placedById[wires[i].from];
    const spec = parseModelSpec(
      String(((src && (src.config || {})) as { model?: unknown }).model || '') || undefined,
    );
    if (spec) return spec;
  }
  return null;
}

/** 一条线的当前传输内容（预览与编辑共用）。 */
export function wireContentOf(
  ctx: WiringContext,
  wire: Wire | null,
  findRow?: (sessionId: string) => { running?: boolean } | null | undefined,
): string {
  if (!wire) return '';
  if (wire.kind === 'prompt') {
    if (typeof wire.text === 'string' && wire.text.trim()) return wire.text;
    const src = ctx.placedById[wire.from];
    if (!src) return '';
    if (src.typeId === 'resource.prompt') {
      return String(((src.config || {}) as { text?: unknown }).text || '');
    }
    if (src.typeId && src.typeId.indexOf(PROCESSOR_PREFIX) === 0) {
      const folded = collectPromptTexts(ctx, src, 0).join('\n');
      return folded || '（处理器暂无输入，输出为空）';
    }
    return '';
  }
  if (wire.kind === 'model') {
    const src = ctx.placedById[wire.from];
    return String(((src && (src.config || {})) as { model?: unknown }).model || '') || '（未配置模型）';
  }
  if (wire.kind === 'subagentSlot') {
    const src = ctx.placedById[wire.from];
    if (!src) return '';
    const cfg = (src.config || {}) as { model?: unknown; prompt?: unknown };
    const parts: string[] = [];
    if (cfg.model) parts.push('模型=' + cfg.model);
    if (cfg.prompt) parts.push('附加指令=' + cfg.prompt);
    return parts.length ? parts.join(' · ') : '（槽位未配置，继承当前选择）';
  }
  if (wire.kind === 'sessionRef') {
    return wire.template || '存在一个并行会话:{sessionId}({status}),意图:{intent},最近改动:{files}';
  }
  if (wire.kind === 'signal') {
    const src = ctx.placedById[wire.from];
    const row = src && src.boundSessionId && findRow ? findRow(src.boundSessionId) : null;
    return row && row.running ? '高电平（源运行中）' : '低电平（源空闲/未激活）';
  }
  return '';
}
