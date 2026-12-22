/**
 * 存储域降级读档：热重载残留（already-open）时直读落盘 JSON。
 * 来源：index.js loadSavesRaw(L74-96)。
 * 🟡 修复：import.meta.url 相对候选原按包根 index.js 写 5 级 '..'；
 * bundle 后入口在 lib/ 下多一层，改为「向上找 package.json 定位包根」再走
 * 原有的 3 级上跳（包根 → @local → node_modules → profile），语义与旧公式一致。
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DOMAIN_NAME, SAVES_TABLE } from '../../shared/contract';
import { logWarn } from '../log';

const FILE_NAME = DOMAIN_NAME + '.json';

/** 降级失败只告警一次（awareness/scan 每 10s 调用，避免刷屏）。 */
let warnedFallback = false;

/** 从某文件路径向上找最近的 package.json 所在目录（包根）。 */
export function findPackageRoot(fromFile: string): string | null {
  let dir = fromFile;
  for (let i = 0; i < 8; i++) {
    const parent = join(dir, '..');
    if (parent === dir) return null;
    dir = parent;
    try {
      if (existsSync(join(dir, 'package.json'))) return dir;
    } catch {
      return null;
    }
  }
  return null;
}

/** 降级候选路径（按优先级）。 */
export function fallbackPaths(): string[] {
  const candidates: string[] = [];
  const profileDir = process.env.DSH_PROFILE_DIR;
  if (process.env.DSH_HOME) candidates.push(join(process.env.DSH_HOME, 'storages', FILE_NAME));
  if (profileDir) candidates.push(join(profileDir, '..', '..', 'storages', FILE_NAME));
  try { candidates.push(join(homedir(), '.dsh', 'storages', FILE_NAME)); } catch { /* ignore */ }
  try {
    const packageRoot = findPackageRoot(fileURLToPath(import.meta.url));
    if (packageRoot) {
      // 包根 → @local → node_modules → profile；与旧公式（index.js 上 5 级）等价
      candidates.push(join(packageRoot, '..', '..', '..', 'storages', FILE_NAME));
    }
  } catch { /* ignore */ }
  return candidates;
}

/** 域不可用时直读落盘 JSON 的 saves 表。 */
export async function loadSavesRaw(): Promise<Record<string, unknown>> {
  const candidates = fallbackPaths();
  for (const p of candidates) {
    try {
      const text = await readFile(p, 'utf8');
      const parsed = JSON.parse(text) as { tables?: Record<string, Record<string, unknown>> };
      return (parsed && parsed.tables && parsed.tables[SAVES_TABLE]) || {};
    } catch {
      // 试下一个候选路径
    }
  }
  if (!warnedFallback) {
    warnedFallback = true;
    logWarn('awareness: saves file fallback unavailable (candidates: ' + candidates.join(' | ') + '); 仅内存缓存可用');
  }
  return {};
}
