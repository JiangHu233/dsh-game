/**
 * 服务端面向模型的提示词常量（保持中文——模型提示词不进 UI 字典）。
 */

/** 子代理槽派生话术（V7.1 同款；槽位 config.prompt 存在时作为模板附加）。 */
export const SPAWN_PROMPT = '〔子代理槽】请按接入的子代理槽模板派生一个子代理执行任务。';

/** 并行感知分区头（V7.1 同款文案）。 */
export const AWARENESS_HEADER =
  '〔并行会话感知】以下会话与你在同一殖民地并行工作（连线建立）。' +
  '避免修改它们正在改的文件；需要更多细节时，可自行查询这些会话的记录（id 已附）：\n';

export const SUBAGENT_SLOT_HEADER_PREFIX = '〔子代理槽】';

export function subagentSlotSection(slotLines: string[]): string {
  return (
    SUBAGENT_SLOT_HEADER_PREFIX +
    '你已接入 ' + slotLines.length + ' 个子代理槽位，最多可同时派生 ' +
    slotLines.length + ' 个子代理，按以下模板分工。派生子代理时：选用槽位指定的模型，' +
    '并把该槽的附加指令完整转达给它：\n' +
    slotLines.join('\n')
  );
}

/** 文件冲突告警行（V7.1 同款）。 */
export function conflictLine(files: string[]): string {
  return '\n  ⚠ 你与它都在改: ' + files.join(', ') + ' —— 先协调分工再动手';
}
