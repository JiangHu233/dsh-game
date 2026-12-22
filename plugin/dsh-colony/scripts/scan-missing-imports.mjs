// 排查切刻文件里“被引用但未导入且未定义”的跨模块标识符（移植期工具）。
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
];

const names = [
  'useClock', 'asArray', 'snippet', 'workspaceKey', 'sessionRowsOf', 'pendingKindLabel',
  'refineSessionRows', 'sessionsInColony', 'statusColor', 'statusBadge', 'formatTokenCount',
  'ColonyIcon', 'computeLayout', 'defOfBuilding', 'REGISTRY', 'WIRE_KINDS', 'CONFIG_FIELDS',
  'SESSION_CONFIG_FIELDS', 'typesOfCategory', 'searchTypes', 'tr', 'BRIDGE', 'uuid', 'state',
  'buildDemoBucketV2', 'planDemoSeed', 'normalizeSaves', 'EMPTY_BUCKET', 'readViewOverlay',
  'adoptHostSaves', 'writeViewOverlay', 'apiGetState', 'apiPostState', 'apiGetPresets',
  'apiPostPurge', 'apiGetRuntime', 'apiManual', 'assignSlotClaims', 'aggregateTokenStats',
  'stepTokenRate', 'tokenRateDisplay', 'canConnect', 'effectivePorts', 'resolvePortsConfig',
  'isBusy', 'computePreview', 'collectPromptTexts', 'parseModelSpec', 'connectedModelSpec',
  'placedPromptText', 'wireContentOf', 'signalLevelOfWire', 'pulseSignal', 'resolveObservedSessionId',
  'isDemoPlayground', 'statusMap', 'renderSlot', 'SessionProvider', 'renderFactorySlot',
];

for (const f of files) {
  const src = readFileSync(f, 'utf8');
  // 去掉注释与字符串字面量，避免误报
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
    const defined = new RegExp('(function\\s+' + n + '\\b|const\\s+' + n + '\\b|let\\s+' + n + '\\b)') .test(code);
    if (!imported && !defined) missing.push(n);
  }
  if (missing.length) console.log(f, '→ 缺:', missing.join(', '));
}
console.log('--- scan done ---');
