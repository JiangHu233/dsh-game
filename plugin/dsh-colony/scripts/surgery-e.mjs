// E 阶段手术：脏写回（🟡 消除 2s 全量回写与覆盖竞态）、失败提示、批量拆除统一。
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'src/client/pages/body.ts';
let src = readFileSync(FILE, 'utf8');

function replaceOnce(from, to, label) {
  if (!src.includes(from)) throw new Error('锚点未找到: ' + label);
  src = src.replace(from, to);
  console.log('ok:', label);
}

/* ---------- 1. fetchState 成功后记录磁盘快照 ---------- */
replaceOnce(
  `          BRIDGE.rev = data.rev;
          setSavesState(adoptHostSaves(data.saves));`,
  `          BRIDGE.rev = data.rev;
          const adopted = adoptHostSaves(data.saves);
          syncedRef.current = JSON.stringify(adopted);
          setSavesState(adopted);`,
  'fetchState 标记同步',
);

/* ---------- 2. 写回 effect → 脏检查 + 失败提示 ---------- */
replaceOnce(
  `      React.useEffect(function () {
        if (!savesLoaded) return undefined;
        writeViewOverlay(saves);
        BRIDGE.lastWrite = Date.now();
        if (BRIDGE.writeTimer) clearTimeout(BRIDGE.writeTimer);
        BRIDGE.writeTimer = setTimeout(function () {
          fetch('/api/colony/state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ saves: saves }),
          }).then(function (r) {
            return r.ok ? r.json() : null;
          }).then(function (data) {
            if (data && typeof data.rev === 'number') BRIDGE.rev = data.rev;
          }).catch(function () {});
        }, 400);
        return function () { if (BRIDGE.writeTimer) clearTimeout(BRIDGE.writeTimer); };
      }, [saves]);`,
  `      // 🟡 脏写回（计划 E）：只有用户修改（与最近一次磁盘快照不一致）才写回。
      // 轮询镜像、外部写档都不再触发 POST——“读旧值覆盖外部修改”竞态消除。
      const syncedRef = React.useRef('');
      React.useEffect(function () {
        if (!savesLoaded) return undefined;
        writeViewOverlay(saves);
        const snapshot = JSON.stringify(saves);
        if (snapshot === syncedRef.current) return undefined;
        BRIDGE.lastWrite = Date.now();
        if (BRIDGE.writeTimer) clearTimeout(BRIDGE.writeTimer);
        BRIDGE.writeTimer = setTimeout(function () {
          apiPostState(saves).then(function (data) {
            if (data && typeof data.rev === 'number') {
              BRIDGE.rev = data.rev;
              syncedRef.current = snapshot;
            } else {
              setHint('⚠️ 存档写回失败，稍后自动重试');
            }
          }).catch(function () { setHint('⚠️ 存档写回失败，稍后自动重试'); });
        }, 400);
        return function () { if (BRIDGE.writeTimer) clearTimeout(BRIDGE.writeTimer); };
      }, [saves]);`,
  '写回 effect 脏检查',
);

/* ---------- 3. 8s 定时落盘 → 只在脏时写 + 失败提示 ---------- */
replaceOnce(
  `        const timer = setInterval(function () {
          if (!inColonyRef.current || flushingRef.current) return;
          const b = savesRef.current && savesRef.current[currentKey];
          if (!b) return;
          const payload = { saves: {} };
          payload.saves[currentKey] = b;
          fetch('/api/colony/state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }).then(function (r) {
            return r.ok ? r.json() : null;
          }).then(function (data) {
            if (data && typeof data.rev === 'number') BRIDGE.rev = data.rev;
          }).catch(function () {});
        }, 8000);`,
  `        const timer = setInterval(function () {
          if (!inColonyRef.current || flushingRef.current) return;
          const current = savesRef.current;
          if (!current || !current[currentKey]) return;
          const snapshot = JSON.stringify(current);
          if (snapshot === syncedRef.current) return; // 未修改不写
          apiPostState(current).then(function (data) {
            if (data && typeof data.rev === 'number') {
              BRIDGE.rev = data.rev;
              syncedRef.current = snapshot;
            } else {
              setHint('⚠️ 定时落盘失败');
            }
          }).catch(function () { setHint('⚠️ 定时落盘失败'); });
        }, 8000);`,
  '定时落盘脏检查',
);

/* ---------- 4. 退档落盘 → apiPostState + 失败提示 ---------- */
replaceOnce(
  `        fetch('/api/colony/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }).then(function (r) {
          return r.ok ? r.json() : null;
        }).then(function (data) {
          if (data && typeof data.rev === 'number') BRIDGE.rev = data.rev;
        }).catch(function () {}).then(function () {
          flushingRef.current = false;
          inColonyRef.current = false;
          setSavesState(null); // 清内存
          setTimeout(function () { fetchState(true); }, 200); // 重新读档，列表跟随最新
        });`,
  `        apiPostState(payload.saves).then(function (data) {
          if (!data || typeof data.rev !== 'number') {
            setHint('⚠️ 退档落盘失败——重进殖民地核对你的修改');
          } else {
            BRIDGE.rev = data.rev;
          }
        }).catch(function () {
          setHint('⚠️ 退档落盘失败——重进殖民地核对你的修改');
        }).then(function () {
          flushingRef.current = false;
          inColonyRef.current = false;
          syncedRef.current = '';
          setSavesState(null); // 清内存
          setTimeout(function () { fetchState(true); }, 200); // 重新读档，列表跟随最新
        });`,
  '退档落盘提示',
);

/* ---------- 5. 批量拆除统一（ADR-0034 不变量：删文件成功才拆建筑） ---------- */
const deconStart = src.indexOf('      function deconstructIds(ids) {');
if (deconStart === -1) throw new Error('deconstructIds 未找到');
const endAlt = src.indexOf('      function handleConnectClick(b) {', deconStart);
if (endAlt === -1) throw new Error('deconstructIds 下一函数锚未找到');
const newDecon = `      // 批量拆除（🟡 统一 ADR-0034 不变量：文件删除成功才拆建筑；
      // 失败的建筑保留可重试，成功的记入已忽略）。
      function deconstructIds(ids) {
        const purgeJobs = [];
        ids.forEach(function (id) {
          const raw = placedById[id];
          if (raw && raw.typeId === 'session.building' && raw.boundSessionId) {
            purgeJobs.push({ id: id, sessionId: raw.boundSessionId });
          }
        });
        const purgeById = {};
        purgeJobs.forEach(function (p) { purgeById[p.id] = p.sessionId; });
        let done = 0;
        const dropNext = function () {
          if (done >= purgeJobs.length) {
            finish();
            return;
          }
          const job = purgeJobs[done];
          done += 1;
          archiveSessionRobust(job.sessionId, true).catch(function () {}).then(function () {
            apiPostPurge(job.sessionId).then(function (data) {
              if (data && data.purged) {
                dropSet[job.id] = true;
                const cur = (currentKey && saves[currentKey]) || EMPTY_BUCKET;
                dismissedAdd.push(job.sessionId);
                void cur;
              }
              dropNext();
            });
          });
        };
        const dropSet = {};
        const dismissedAdd = [];
        let failedCount = 0;
        const finish = function () {
          const failed = purgeJobs.filter(function (p) { return !dropSet[p.id]; });
          failedCount = failed.length;
          if (Object.keys(dropSet).length) {
            const nextWires = bucket.wires.filter(function (w) {
              return !dropSet[w.from] && !dropSet[w.to];
            });
            updateBucket({
              placed: bucket.placed.filter(function (b) { return !dropSet[b.id]; }),
              wires: nextWires,
            });
            if (dismissedAdd.length) {
              const cur = (currentKey && saves[currentKey]) || EMPTY_BUCKET;
              updateBucket({
                dismissedSessionIds: (cur.dismissedSessionIds || []).concat(dismissedAdd),
              });
            }
            setWires(nextWires);
            setSelectedId(null);
            setSelectedIds([]);
          }
          setHint(failedCount
            ? '已拆除 ' + Object.keys(dropSet).length + ' 座；' + failedCount + ' 座文件删除失败（建筑保留，可重试）'
            : '已拆除 ' + ids.length + ' 座建筑' + (purgeJobs.length ? '；会话文件已清理' : ''));
        };
        dropNext();
      }

`;
src = src.slice(0, deconStart) + newDecon + src.slice(endAlt);
console.log('ok: 批量拆除统一');

writeFileSync(FILE, src, 'utf8');
console.log('E surgery done');
