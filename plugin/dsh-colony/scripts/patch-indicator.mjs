// 指示块两态化替换（避免 shell 转义问题的一次性脚本）
import { readFileSync, writeFileSync } from 'node:fs';

let c = readFileSync('src/client/canvas/CanvasView.ts', 'utf8');
const start = c.indexOf('        // 切换器选中态：放行指示圈落在对应内容口的定义坐标上；');
const endMark = 'ctx.fillText(tag, nx - 8 - tagW / 2, ny + 0.5);';
const endIdx = c.indexOf(endMark, start);
if (start === -1 || endIdx === -1) throw new Error('indicator anchors miss');
// 从 start 切到 fillText 行所在行结尾（含该行）
const lineEnd = c.indexOf('\n', endIdx);
const replacement = `        // 切换器选中态：放行指示圈落在对应内容口的定义坐标上。
        // 数据源 = Host 运行态 switchPass（经 runtimeRef 同步，随管线图层重绘）；
        // 显示跟随管线活跃度：相关信号线有电平/脉冲时高亮圈+徽标，
        // 无活跃时只留淡化轮廓（不抢管线视图的视线）。
        if (b.typeId === 'logic.switch2' && z >= 16) {
          const rt = runtimeRef.current;
          const rtPass = rt && rt.switchPass ? rt.switchPass[b.id] : null;
          const lastPass = rtPass ? rtPass.pass : (b.config && b.config.lastPass);
          if (lastPass != null) {
            const swDef = defOfBuilding(b);
            const wantId = lastPass === 0 ? 'content1' : 'content2';
            const portDef = swDef && swDef.portsIn ? swDef.portsIn.find(function (p) { return p.id === wantId; }) : null;
            const selY = portDef ? portDef.y : (lastPass === 0 ? 0.2 : 0.8);
            const nx = sx;
            const ny = sy + selY * ph;
            // 相关信号线活跃 = 与本建筑相连的信号线有高电平或在脉冲期
            const now2 = Date.now();
            const swActive = (props.wires || []).some(function (w2) {
              if (!w2 || w2.kind !== 'signal' || (w2.from !== b.id && w2.to !== b.id)) return false;
              const lv = signalLevelsRef.current[w2.id];
              if (lv === 'high' || lv === true) return true;
              return (signalPulsesRef.current[w2.id] || 0) > now2;
            });
            const selColor = lastPass === 0 ? '#4fc47a' : '#e0a63c';
            if (swActive) {
              // 活跃：高亮圈 + 徽标
              ctx.strokeStyle = selColor;
              ctx.lineWidth = 2;
              ctx.globalAlpha = 0.95;
              ctx.beginPath();
              ctx.arc(nx, ny, 6.5, 0, Math.PI * 2);
              ctx.stroke();
              const tag = '放行' + (lastPass === 0 ? '1' : '2') + (rtPass ? '' : '（旧）');
              ctx.font = '9px "Segoe UI", sans-serif';
              const tagW = ctx.measureText(tag).width + 6;
              ctx.fillStyle = 'rgba(10, 15, 26, 0.85)';
              roundRectPath(ctx, nx - tagW - 8, ny - 7, tagW, 14, 4);
              ctx.fill();
              ctx.strokeStyle = selColor;
              ctx.lineWidth = 1;
              roundRectPath(ctx, nx - tagW - 8, ny - 7, tagW, 14, 4);
              ctx.stroke();
              ctx.fillStyle = selColor;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(tag, nx - 8 - tagW / 2, ny + 0.5);
            } else {
              // 静默：淡化轮廓，随管线图层一起退到背景
              ctx.strokeStyle = selColor;
              ctx.lineWidth = 1;
              ctx.globalAlpha = 0.28;
              ctx.beginPath();
              ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        }
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.globalAlpha = 1;
`;
c = c.slice(0, start) + replacement + c.slice(lineEnd + 1);
writeFileSync('src/client/canvas/CanvasView.ts', c);
console.log('ok: 指示块两态化（含原状态恢复行）');
