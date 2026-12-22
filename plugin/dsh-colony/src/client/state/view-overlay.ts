/**
 * 纯视图态（相机 / 已忽略会话）：存档 schema 不收的浏览器侧叠加。
 * 来源：client.js L105-145 原样移植（键名走 shared/contract 红线）。
 * 注意：dismissedSessionIds/camera 现已进存档 schema（🟡 隐患1 修复），
 * 本叠加层保留为兼容回退：存档有值以存档为准，否则落浏览器叠加。
 */
import { LS_VIEW_KEY, LS_LAYOUT_KEY } from '../../shared/contract';
import type { ColonyBucket } from '../../shared/bucket';

export { LS_LAYOUT_KEY, LS_VIEW_KEY };

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function readViewOverlay(): Record<string, Record<string, unknown>> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(LS_VIEW_KEY) || '{}');
    return isObject(parsed) ? (parsed as Record<string, Record<string, unknown>>) : {};
  } catch {
    return {};
  }
}

/** Host 存档 + 视图态叠加 = 客户端工作副本（内存只是 Host 的镜像）。 */
export function adoptHostSaves(hostSaves: Record<string, ColonyBucket>): Record<string, ColonyBucket> {
  const overlay = readViewOverlay();
  const out: Record<string, ColonyBucket> = {};
  Object.keys(hostSaves || {}).forEach((k) => {
    const b = (hostSaves[k] || {}) as ColonyBucket;
    const ov = overlay[k] || {};
    const ovCamera = ov.camera as { zoom?: number } | undefined;
    const bCamera = b.camera as { zoom?: number } | undefined;
    const camera =
      ovCamera && typeof ovCamera.zoom === 'number'
        ? ovCamera
        : bCamera && typeof bCamera.zoom === 'number'
          ? bCamera
          : { x: 3, y: 2, zoom: 28 };
    const dismissed =
      Array.isArray(ov.dismissedSessionIds)
        ? (ov.dismissedSessionIds as string[])
        : Array.isArray(b.dismissedSessionIds)
          ? (b.dismissedSessionIds as string[])
          : [];
    out[k] = { ...b, dismissedSessionIds: dismissed, camera } as ColonyBucket;
  });
  return out;
}

export function writeViewOverlay(savesMap: Record<string, ColonyBucket>): void {
  const overlay: Record<string, unknown> = {};
  Object.keys(savesMap).forEach((k) => {
    const b = (savesMap[k] || {}) as ColonyBucket;
    const camera = b.camera as { zoom?: number } | undefined;
    overlay[k] = {
      dismissedSessionIds: Array.isArray(b.dismissedSessionIds) ? b.dismissedSessionIds : [],
      camera: camera && typeof camera.zoom === 'number' ? camera : { x: 3, y: 2, zoom: 28 },
    };
  });
  try {
    window.localStorage.setItem(LS_VIEW_KEY, JSON.stringify(overlay));
  } catch { /* ignore */ }
}
