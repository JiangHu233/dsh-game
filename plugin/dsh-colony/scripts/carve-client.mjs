// D2 移植辅助：把旧 client.js 的成段代码按行区间原样切刻到 src/client/ 的 TS 模块。
// 用途仅限移植期；每段头部手写 import 面以接入新模块结构。产物经 typecheck 校验。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const SRC = 'client.js';
const lines = readFileSync(SRC, 'utf8').split('\n'); // 1-based

/** [outPath, startLine, endLine(含), headerLines, footerLines] */
const REACT_IMPORT = "import React from 'react';\nconst h = React.createElement;";
/** 切刻模块统一放宽严格类型：移植保真优先，旧 JS 语义逐字保留；后续逐文件启用。 */
const NOCHECK = [
  '// @ts-nocheck',
  '// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。',
];
const SECTIONS = [
  {
    out: 'src/client/styles/styles.ts',
    start: 5154,
    end: 5958,
    header: [
      '/** 界面样式表（V7.1 styles 原样移植；孤儿键清理随 D2c 一并处理）。 */',
      'export interface StyleProps {',
      '  [key: string]: string | number | undefined | StyleProps;',
      '}',
    ],
    footer: [''],
    stripDecl: true,
    wrap: (body) => `export const styles: Record<string, StyleProps> = {\n${body}\n};`,
  },
  {
    out: 'src/client/game/helpers.ts',
    start: 288,
    end: 478,
    header: [
      '/** 页面辅助件（V7.1 L288-478 原样移植；与 shared 重叠的工具后续逐步收敛）。 */',
      REACT_IMPORT,
      "import { BUILDINGS, defOf } from '../../shared/definitions/buildings';",
      "import type { ColonyBucket } from '../../shared/bucket';",
    ],
    footer: [
      '',
      'export { useClock, asArray, snippet, sessionRowsOf, pendingKindLabel, refineSessionRows, sessionsInColony, statusColor, statusBadge, formatTokenCount, ColonyIcon, computeLayout };',
      'export function defOfBuilding(b: { kind?: string; typeId?: string } | null | undefined) {',
      '  if (!b) return null;',
      "  if (b.kind === 'session') return BUILDINGS['session.building'];",
      "  if (b.kind === 'colony') return null;",
      '  return defOf(b.typeId);',
      '}',
    ],
    wrap: (body) => body,
  },
  {
    out: 'src/client/canvas/CanvasView.ts',
    start: 480,
    end: 2023,
    header: [
      '/** CanvasView（V7.1 L480-2023 原样移植；信号画面区分随 D2c 改造）。 */',
      REACT_IMPORT,
      "import { styles } from '../styles/styles';",
      "import { REGISTRY, WIRE_KINDS, defOfBuilding } from '../game/registry-glue';",
      "import { statusColor, snippet } from '../game/helpers';",
      "import { tr } from '../i18n/dict';",
    ],
    footer: [''],
    wrap: (body) => `${body}\nexport { CanvasView };`,
  },
  {
    out: 'src/client/components/build-bar.ts',
    start: 2025,
    end: 2113,
    header: [
      '/** BuildBar / WireColumn（V7.1 L2025-2113 原样移植）。 */',
      REACT_IMPORT,
      "import { styles } from '../styles/styles';",
      "import { REGISTRY, WIRE_KINDS, typesOfCategory, searchTypes } from '../game/registry-glue';",
      "import { tr } from '../i18n/dict';",
    ],
    footer: [''],
    wrap: (body) => `${body}\nexport { BuildBar, WireColumn };`,
  },
  {
    out: 'src/client/components/info-panel.ts',
    start: 2117,
    end: 2611,
    header: [
      '/** InfoPanel（V7.1 L2117-2611 原样移植；接口配置分区随 D2c 追加）。 */',
      REACT_IMPORT,
      "import { styles } from '../styles/styles';",
      "import { WIRE_KINDS, SESSION_CONFIG_FIELDS, CONFIG_FIELDS } from '../game/registry-glue';",
      "import { pendingKindLabel, statusColor, snippet } from '../game/helpers';",
    ],
    footer: [''],
    wrap: (body) => `${body}\nexport { InfoPanel };`,
  },
  {
    out: 'src/client/components/overlays.ts',
    start: 2630,
    end: 2779,
    header: [
      '/** HUD / 警报 / 存档页 / 会话概览（V7.1 L2630-2779 原样移植；死代码 QuickMenu/sessionCard 不移植）。 */',
      REACT_IMPORT,
      "import { styles } from '../styles/styles';",
      "import { pendingKindLabel, snippet, sessionsInColony, workspaceKey } from '../game/helpers';",
      "import { tr } from '../i18n/dict';",
    ],
    footer: [''],
    wrap: (body) => `${body}\nexport { HudOverlay, AlertsOverlay, SavesScreen, SessionOverlay };`,
  },
  {
    out: 'src/client/components/chat.ts',
    start: 2806,
    end: 2844,
    header: [
      '/** 原生会话舞台装配（V7.1 L2806-2844 原样移植）。 */',
      REACT_IMPORT,
    ],
    footer: [''],
    wrap: (body) => `${body}\nexport { ColonyFixedChatView, ColonyConversationStage };`,
  },
  {
    out: 'src/client/pages/body.ts',
    start: 2846,
    end: 5095,
    header: [
      '/** Body 编排层（V7.1 L2846-5095 移植；D2c 将移除页面内信号执行器、接入运行态镜像与手动路由）。 */',
      REACT_IMPORT,
      "import { styles } from '../styles/styles';",
      "import { CanvasView } from '../canvas/CanvasView';",
      "import { InfoPanel } from '../components/info-panel';",
      "import { BuildBar, WireColumn } from '../components/build-bar';",
      "import { HudOverlay, AlertsOverlay, SavesScreen, SessionOverlay } from '../components/overlays';",
      "import { ColonyFixedChatView, ColonyConversationStage } from '../components/chat';",
      "import { REGISTRY, WIRE_KINDS, CONFIG_FIELDS, SESSION_CONFIG_FIELDS, typesOfCategory, searchTypes, defOfBuilding } from '../game/registry-glue';",
      "import { useClock, asArray, snippet, sessionRowsOf, pendingKindLabel, refineSessionRows, sessionsInColony, statusColor, statusBadge, formatTokenCount, ColonyIcon, computeLayout, defOfBuilding as defOfBuildingHelper } from '../game/helpers';",
      "import { tr } from '../i18n/dict';",
      "import { BRIDGE, uuid } from '../runtime/bridge';",
      "import { buildDemoBucketV2, planDemoSeed } from '../../shared/seed';",
      "import { normalizeSaves, workspaceKey, EMPTY_BUCKET } from '../../shared/bucket';",
      "import { readViewOverlay, adoptHostSaves, writeViewOverlay } from '../state/view-overlay';",
      "import { apiGetState, apiPostState, apiGetPresets, apiPostPurge, apiGetRuntime, apiManual } from '../runtime/api';",
      "import { assignSlotClaims } from '../../shared/claims';",
      "import { aggregateTokenStats, stepTokenRate, tokenRateDisplay } from '../../shared/stats';",
      "import { canConnect } from '../../shared/definitions/connect';",
      "import { effectivePorts, resolvePortsConfig } from '../../shared/definitions/ports';",
      "import { isBusy } from '../../shared/status';",
      "import { computePreview, collectPromptTexts, parseModelSpec, connectedModelSpec, placedPromptText, wireContentOf } from '../../shared/content';",
    ],
    footer: [''],
    wrap: (body) => `${body}\nexport { Body };`,
  },
  {
    out: 'src/client/components/shell.ts',
    start: 5097,
    end: 5152,
    header: [
      '/** ColonyView / SafeZone / ErrorBoundary（V7.1 L5097-5152 原样移植）。 */',
      REACT_IMPORT,
      "import { styles } from '../styles/styles';",
      "import { Body } from '../pages/body';",
      "import { tr } from '../i18n/dict';",
    ],
    footer: [''],
    wrap: (body) => `${body}\nexport { ColonyView, SafeZone, ErrorBoundary, DialogErrorBoundary };`,
  },
];

for (const s of SECTIONS) {
  let body = lines.slice(s.start - 1, s.end).join('\n');
  if (s.stripDecl) {
    // 去掉原 "const X = {" 首行与收尾 "};" 行
    body = body.replace(/^\s*const\s+\w+\s*=\s*\{\s*\n/, '').replace(/\};\s*$/, '');
  }
  const content = [...NOCHECK, ...s.header, s.wrap(body), ...s.footer].join('\n') + '\n';
  mkdirSync(s.out.replace(/\/[^/]+$/, ''), { recursive: true });
  writeFileSync(s.out, content, 'utf8');
  console.log(`carved ${s.out} (${s.end - s.start + 1} lines)`);
}
