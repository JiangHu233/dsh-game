// 排查切刻文件里“被引用但未导入且未定义”的跨模块标识符（移植期工具）。
// 名单覆盖：游戏辅助、注册表、运行时、API、共享规则、组件导出面。
import { readFileSync } from 'node:fs';

const files = [
  'src/client/pages/body.ts',
  'src/client/canvas/CanvasView.ts',
  'src/client/components/build-bar.ts',
  'src/client/components/info-panel.ts',
  'src/client/components/overlays.ts',
  'src/client/components/chat.ts',
  'src/client/components/shell.ts',
  'src/client/game/helpers.ts',
  'src/client/index.ts',
];

const names = [
  // 组件导出面
  'ColonyView', 'SafeZone', 'ErrorBoundary', 'DialogErrorBoundary', 'Body',
  'CanvasView', 'InfoPanel', 'BuildBar', 'WireColumn', 'HudOverlay', 'AlertsOverlay',
  'SavesScreen', 'SessionOverlay', 'ColonyFixedChatView', 'ColonyConversationStage', 'ColonyIcon',
  // 游戏辅助 / 注册表
  'useClock', 'asArray', 'snippet', 'workspaceKey', 'sessionRowsOf', 'pendingKindLabel',
  'refineSessionRows', 'sessionsInColony', 'statusColor', 'statusBadge', 'formatTokenCount',
  'computeLayout', 'defOfBuilding', 'REGISTRY', 'WIRE_KINDS', 'CONFIG_FIELDS',
  'SESSION_CONFIG_FIELDS', 'typesOfCategory', 'searchTypes', 'CATEGORIES',
  // 运行时 / i18n
  'tr', 'BRIDGE', 'uuid', 'clientState', 'bindLocale', 'DICT',
  'apiGetState', 'apiPostState', 'apiGetPresets', 'apiPostPurge', 'apiGetRuntime', 'apiManual',
  // 共享规则
  'normalizeSaves', 'EMPTY_BUCKET', 'readViewOverlay', 'adoptHostSaves', 'writeViewOverlay',
  'buildDemoBucketV2', 'planDemoSeed', 'assignSlotClaims', 'aggregateTokenStats',
  'stepTokenRate', 'tokenRateDisplay', 'canConnect', 'effectivePorts', 'resolvePortsConfig',
  'isBusy', 'computePreview', 'collectPromptTexts', 'parseModelSpec', 'connectedModelSpec',
  'placedPromptText', 'wireContentOf', 'resolveObservedSessionId',
];

for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/'[^'\n]*'/g, "''")
    .replace(/"[^"\n]*"/g, '""');
  const missing = [];
  for (const n of names) {
    const wordRe = new RegExp('(?<![\\w.$])' + n + '(?![\\w$])');
    if (!wordRe.test(code)) continue;
    const imported = new RegExp('import[^;]*\\b' + n + '\\b[^;]*from').test(code);
    const defined = new RegExp('(function\\s+' + n + '\\b|const\\s+' + n + '\\b|let\\s+' + n + '\\b|class\\s+' + n + '\\b)').test(code);
    const inlineProp = f.endsWith('index.ts') && new RegExp('\\b' + n + '\\b\\s*[:,)]').test(code);
    if (!imported && !defined && !inlineProp) missing.push(n);
  }
  if (missing.length) console.log(f, '→ 缺:', missing.join(', '));
}
console.log('--- scan done ---');
