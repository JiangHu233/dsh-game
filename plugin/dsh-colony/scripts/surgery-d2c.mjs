// D2c 手术：body.ts 信号执行器下线 → Host 运行态镜像 + 手动路由。
// 每步用唯一锚点定位；执行后 typecheck + build 验证。仅移植期使用。
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'src/client/pages/body.ts';
let src = readFileSync(FILE, 'utf8');

function cut(fromMark, toMark, replacement, label) {
  const a = src.indexOf(fromMark);
  if (a === -1) throw new Error('锚点未找到(from): ' + label);
  const b = src.indexOf(toMark, a + fromMark.length);
  if (b === -1) throw new Error('锚点未找到(to): ' + label);
  src = src.slice(0, a) + replacement + src.slice(b);
  console.log('cut ok:', label);
}

/* ---------- 1. sendPrompt/bridgePost/attemptCreate/findReusableBlankId/startPlacedSession/activatePlaced → Host 手动操作 + 运行态镜像 ---------- */
const runtimeBlock = `      // 手动启动/激活 → Host 执行器（单一执行方；已认领重发、未认领创建由 Host 判断；
      // 一次性耗尽由 Host 拦截，手动复原走 reset 路由）。
      function activatePlaced(raw) {
        if (!raw || !currentKey) return;
        setHint('⏳ 已请求 Host 激活…');
        apiManual('activate', currentKey, raw.id).then(function (res) {
          if (res && res.ok) setHint('✅ 已激活');
          else setHint('激活失败：' + String((res && res.hint) || ''));
          fetchState(true);
        });
      }

      // 🛰 Host 运行态镜像（只读）：电平/脉冲/耗尽/探测结果/切换器选中。
      const [runtimeSnap, setRuntimeSnap] = React.useState(null);
      React.useEffect(function () {
        if (!currentKey) { setRuntimeSnap(null); return undefined; }
        let alive = true;
        function poll() {
          apiGetRuntime().then(function (snap) {
            if (!alive || !snap) return;
            const st = snap.runtime && snap.runtime[currentKey];
            const pulseIds = {};
            (st && st.pulseList ? st.pulseList : []).forEach(function (p) { pulseIds[p] = Date.now(); });
            setRuntimeSnap(Object.assign({}, st || {}, { pulseIds: pulseIds, snapAt: Date.now() }));
          }).catch(function () {});
        }
        poll();
        const timer = setInterval(poll, 2000);
        return function () { alive = false; clearInterval(timer); };
      }, [currentKey]);

`;
cut('      function sendPrompt(sessionId, text, modelSpec) {', '      // 拆除语义（ADR-0034）：拆除 = 真删除。', runtimeBlock, '激活/发送区');

/* ---------- 2. 探测/切换器/感知派发区 → 删除（deconstructIds 保留） ---------- */
cut('      // 🛰 模型可用探测：读入线来源模型建筑的 provider/model，', '      function deconstructIds(ids) {', '', '探测/切换器区');
void 0;

/* ---------- 3. fireSensorSignal + 三个 effect → 删除 ---------- */
cut('      function fireSensorSignal(sensorId, label) {', '      function handleConnectClick(b) {', '', '信号分发区');

/* ---------- 4. 槽位认领 → shared assignSlotClaims（修复版） ---------- */
const claimsBlock = `      // 槽位认领（shared 修复版：同父双槽不认领同一子代理）
      React.useEffect(function () {
        const r = assignSlotClaims({ childrenIdx: childrenIdx, placed: bucket.placed || [], wires: bucket.wires || [] });
        if (!r.changes.length) return;
        const bySlot = {};
        r.changes.forEach(function (c) { bySlot[c.slotId] = c.childId; });
        updateBucket({
          placed: (bucket.placed || []).map(function (b) {
            if (!(b.id in bySlot)) return b;
            return Object.assign({}, b, { config: Object.assign({}, b.config, { childId: bySlot[b.id] }) });
          }),
        });
      }, [childrenIdx, bucket.placed, bucket.wires]);
`;
cut('      // 槽位认领：把父会话新派生的子代理分配给该会话接入的空闲槽位（连线即认领资格）', '      const switchOnRef = React.useRef({});', claimsBlock, '槽位认领');

/* ---------- 5. 边沿记忆 prevRunRef 删除 ---------- */
src = src.replace('      const prevRunRef = React.useRef({});\n', '');

/* ---------- 6. signalLevelOfWire/signalLevelByWire/signalPulse → runtime 只读 ---------- */
const signalBlock = `      // 电平/脉冲显示面（Host 运行态镜像，只读；V7.1 本地计算已下线）
      const signalLevelByWire = {};
      (bucket.wires || []).forEach(function (w) {
        if (w.kind !== 'signal') return;
        const lv = runtimeSnap && runtimeSnap.levels ? runtimeSnap.levels[w.id] : false;
        signalLevelByWire[w.id] = lv ? 'high' : 'low';
      });
      const signalPulseRef = runtimeSnap && runtimeSnap.pulseIds ? runtimeSnap.pulseIds : {};
      const [signalPulseVersion] = React.useState(0);
      void signalPulseVersion;
`;
cut('      function signalLevelOfWire(w) {', '      const selectedWire = selectedWireId', signalBlock, '电平显示区');

/* ---------- 7. onProbeModel → 手动路由 ---------- */
src = src.replace(
  'onProbeModel: function (placedId) { probeModel(placedId); },',
  `onProbeModel: function (placedId) {
                apiManual('probe', currentKey, placedId).then(function (res) {
                  setHint(res && res.ok ? '🛰 探测已请求（结果经运行态返回）' : '探测失败：' + String((res && res.hint) || ''));
                  fetchState(true);
                });
              },
              onResetRunMode: function (placedId) {
                apiManual('reset', currentKey, placedId).then(function (res) {
                  setHint(res && res.ok ? '♻️ 已复原（自动化可再次激活）' : '复原失败');
                  fetchState(true);
                });
              },
              runtimeState: runtimeSnap,`,
);

writeFileSync(FILE, src, 'utf8');
console.log('surgery done');
