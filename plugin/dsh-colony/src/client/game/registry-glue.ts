/**
 * 注册表胶水：切刻代码沿用 V7.1 的 REGISTRY/CONFIG_FIELDS 命名面，
 * 结构定义消费 shared/definitions（新器件/端口配置自动进入建造菜单）。
 */
import { BUILDINGS, CATEGORIES, defOf, type BuildingDef } from '../../shared/definitions/buildings';
import { WIRE_KINDS } from '../../shared/definitions/wires';

/** V7.1 REGISTRY 形状：categories + types。 */
export const REGISTRY = {
  categories: CATEGORIES,
  types: BUILDINGS as Record<string, BuildingDef>,
};

// portsIn/portsOut 别名由 shared 装载期归一化生成（buildings.ts），切刻画布直接可读。

export { WIRE_KINDS };

/** 建筑配置表单声明（V7.1 L233-255 原样移植；文案 F 阶段进字典）。 */
export const CONFIG_FIELDS: Record<string, { key: string; label: string; type: string; options?: string[]; placeholder?: string }[]> = {
  'resource.prompt': [{ key: 'text', label: '提示词内容', type: 'textarea' }],
  'processor.promptList': [{ key: 'format', label: '编号格式', type: 'select', options: ['1. 2. 3.', '① ② ③', 'A. B. C.'] }],
  'processor.direct': [{ key: 'sep', label: '拼接分隔符', type: 'text', placeholder: '如：\\n' }],
  'processor.template': [{ key: 'template', label: '模板（{1} {2} 占位）', type: 'textarea' }],
  'processor.section': [{ key: 'sections', label: '分节标题（每行一个）', type: 'textarea' }],
  'resource.skill': [{ key: 'name', label: 'Skill 名称', type: 'text' }],
  'resource.model': [{ key: 'model', label: '模型（提供商枚举）', type: 'modelSelect' }],
  'resource.preset': [{ key: 'preset', label: '预设 ID', type: 'text' }],
  'logic.delay': [{ key: 'seconds', label: '延时（秒）', type: 'number' }],
  'logic.counter': [{ key: 'target', label: '目标计数', type: 'number' }],
  'logic.switch': [{ key: 'on', label: '输出', type: 'toggle' }],
  'logic.edge': [{ key: 'mode', label: '检测沿', type: 'select', options: ['上升沿', '下降沿', '双沿'] }],
  'container.config': [{ key: 'var', label: '变量名', type: 'text' }],
  'container.reader': [{ key: 'var', label: '变量名', type: 'text' }],
  'sensor.session': [{ key: 'trigger', label: '触发条件', type: 'select', options: ['完成', '失败', '待决策'] }],
  'sensor.file': [{ key: 'watchPath', label: '监视路径（留空=会话工作区根，工作区相对路径）', type: 'text' }],
  'container.subagentSlot': [
    { key: 'model', label: '子代理模型（派生时选用）', type: 'modelSelect' },
    { key: 'prompt', label: '附加指令（派生时转达给子代理）', type: 'textarea' },
  ],
  'probe.model': [{ key: 'trigger', label: '触发条件', type: 'select', options: ['可用时', '不可用时'] }],
};

/** 会话建筑配置（V7.1 L257-265 原样；runMode 一次性/多次性已实现）。 */
export const SESSION_CONFIG_FIELDS = [
  { key: 'prompt', label: '输入提示词（覆盖模板）', type: 'textarea' },
  { key: 'model', label: '模型（提供商枚举）', type: 'modelSelect' },
  { key: 'preset', label: 'agentPreset', type: 'presetSelect' },
  { key: 'runMode', label: '运行制', type: 'select', options: ['一次性', '多次性'] },
  { key: 'portMode', label: '激活端口输入', type: 'select', options: ['边沿触发', '电平：高=运行 低=停止'] },
  { key: 'trigger', label: '信号到达时', type: 'select', options: ['启动', '解锁'] },
  { key: 'awareness', label: '并行感知（与 sessionRef 连线互认）', type: 'toggle' },
];

export function typesOfCategory(categoryId: string): string[] {
  return Object.keys(REGISTRY.types).filter((typeId) => REGISTRY.types[typeId].category === categoryId);
}

export function searchTypes(query: string | null | undefined): string[] | null {
  const q = (query || '').trim().toLowerCase();
  if (!q) return null;
  return Object.keys(REGISTRY.types).filter((typeId) => REGISTRY.types[typeId].label.toLowerCase().indexOf(q) !== -1);
}

export function defOfBuilding(b: { kind?: string; typeId?: string } | null | undefined): BuildingDef | null {
  if (!b) return null;
  if (b.kind === 'session') return BUILDINGS['session.building'];
  if (b.kind === 'colony') return null;
  return defOf(b.typeId);
}

export { defOf };
