/**
 * 存档桶（bucket）形状与归一化。
 * 形状是外部契约（Host zod schema / client localStorage 同构），字段名不许改。
 * 来源：client.js EMPTY_BUCKET(L56) 与 normalizeSaves(L88-103)。
 */

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

/** 一份殖民地存档（一个工作区一个桶）。 */
export interface ColonyBucket {
  placed: PlacedBuilding[];
  overrides: Record<string, { x: number; y: number }>;
  wires: import('./definitions/wires').Wire[];
  sessionConfigs: Record<string, Record<string, unknown>>;
  dismissedSessionIds: string[];
  camera: Camera;
}

/** 场景上的一座建筑（placed）。config 为建筑级配置（含端口配置 config.ports）。 */
export interface PlacedBuilding {
  id: string;
  typeId: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  config?: Record<string, unknown>;
  /** 会话建筑认领的真实会话 id（身份模型 V6.7：绑定挂在建筑 id 上）。 */
  boundSessionId?: string;
}

export const DEFAULT_CAMERA: Camera = { x: 3, y: 2, zoom: 28 };

export const EMPTY_BUCKET: ColonyBucket = {
  placed: [],
  overrides: {},
  wires: [],
  sessionConfigs: {},
  dismissedSessionIds: [],
  camera: DEFAULT_CAMERA,
};

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/** 工作区 → 存档键（client.js workspaceKey L305-307；键形状是存档契约）。 */
export function workspaceKey(
  ws: { id?: string; workspaceId?: string } | null | undefined,
  index?: number,
): string {
  return (ws && (ws.id || ws.workspaceId)) || 'ws-' + (index === undefined ? 'x' : index);
}

/** 归一化单个桶：缺失字段回默认值，类型不对的字段丢弃。 */
export function normalizeBucket(raw: unknown): ColonyBucket {
  const b = isObject(raw) ? raw : {};
  const rawCamera = b.camera as unknown;
  const camera =
    isObject(rawCamera) && typeof (rawCamera as { zoom?: unknown }).zoom === 'number'
      ? (rawCamera as unknown as Camera)
      : DEFAULT_CAMERA;
  return {
    placed: Array.isArray(b.placed) ? (b.placed as PlacedBuilding[]) : [],
    overrides: isObject(b.overrides) ? (b.overrides as ColonyBucket['overrides']) : {},
    wires: Array.isArray(b.wires) ? (b.wires as ColonyBucket['wires']) : [],
    sessionConfigs: isObject(b.sessionConfigs)
      ? (b.sessionConfigs as ColonyBucket['sessionConfigs'])
      : {},
    dismissedSessionIds: Array.isArray(b.dismissedSessionIds)
      ? (b.dismissedSessionIds as string[])
      : [],
    camera,
  };
}

/** 归一化整张存档表：{ [workspaceKey]: bucket }。 */
export function normalizeSaves(raw: unknown): Record<string, ColonyBucket> {
  const src = isObject(raw) ? raw : {};
  const out: Record<string, ColonyBucket> = {};
  for (const key of Object.keys(src)) {
    out[key] = normalizeBucket(src[key]);
  }
  return out;
}
