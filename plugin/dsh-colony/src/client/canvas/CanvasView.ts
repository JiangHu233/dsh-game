// @ts-nocheck
// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。
/** CanvasView（V7.1 L480-2023 原样移植；信号画面区分随 D2c 改造）。 */
import React from 'react';
const h = React.createElement;
import { styles } from '../styles/styles';
import { REGISTRY, WIRE_KINDS, defOfBuilding } from '../game/registry-glue';
import { statusColor, snippet } from '../game/helpers';
import { tr } from '../i18n/dict';
import { effectivePorts } from '../../shared/definitions/ports';
    /* ---------- canvas scene (unchanged core from V2.5) ---------- */

    const Z_MIN = 10;
    const Z_MAX = 96;

    function roundRectPath(ctx, x, y, w, hh, r) {
      const rr = Math.min(r, w / 2, hh / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + hh, rr);
      ctx.arcTo(x + w, y + hh, x, y + hh, rr);
      ctx.arcTo(x, y + hh, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    function hash2(x, y) {
      let n = (x | 0) * 374761393 + (y | 0) * 668265263;
      n = (n ^ (n >> 13)) * 1274126177;
      return ((n ^ (n >> 16)) >>> 0) / 4294967295;
    }

    function CanvasView(props) {
      const wrapRef = React.useRef(null);
      const canvasRef = React.useRef(null);
      const cam = React.useRef({
        x: props.initialCamera.x, y: props.initialCamera.y, zoom: props.initialCamera.zoom,
      });
      const sizeRef = React.useRef({ w: 0, h: 0, dpr: 1 });
      const dirtyRef = React.useRef(true);
      const rafRef = React.useRef(0);
      const frameRef = React.useRef(0);
      const dragRef = React.useRef({ mode: 'none', id: null, grabX: 0, grabY: 0, moved: 0, lastX: 0, lastY: 0, button: 0 });
      const cursorRef = React.useRef(null);
      const cursorWorldRef = React.useRef(null);
      const placingRef = React.useRef(false);
      const placeTypeRef = React.useRef(props.placeType || 'session.building');
      const connectRef = React.useRef({ kind: props.connectKind || null, from: props.connectFrom || null });
      const dataRef = React.useRef({ buildings: [], wires: [], hasRunning: false });
      const selectedRef = React.useRef(null);
      const focusRef = React.useRef(props.focus || null);
      const [drawError, setDrawError] = React.useState(null);
      const toolRef = React.useRef('none');
      const selectedIdsRef = React.useRef([]);
      const boxRef = React.useRef(null);
      const cutPathRef = React.useRef([]);
      const cutHitRef = React.useRef({});
      const bpGhostRef = React.useRef(null);
      const pendingRef = React.useRef([]);
      const [pendingDeconstruct, setPendingDeconstruct] = React.useState([]);

      React.useEffect(function () {
        toolRef.current = props.tool || 'none';
        boxRef.current = null;
        cutPathRef.current = [];
        cutHitRef.current = {};
        bpGhostRef.current = null;
        pendingRef.current = [];
        setPendingDeconstruct([]);
        dirtyRef.current = true;
      }, [props.tool]);

      React.useEffect(function () {
        selectedIdsRef.current = props.selectedIds || [];
        dirtyRef.current = true;
      }, [props.selectedIds]);

      React.useEffect(function () {
        const req = props.blueprintRequest;
        if (!req || !req.ids || !req.ids.length) return;
        const picked = dataRef.current.buildings.filter(function (b) {
          return req.ids.indexOf(b.id) !== -1;
        });
        if (!picked.length) return;
        const ox0 = Math.min.apply(null, picked.map(function (b) { return b.x; }));
        const oy0 = Math.min.apply(null, picked.map(function (b) { return b.y; }));
        const idx = {};
        picked.forEach(function (b, i) { idx[b.id] = i; });
        const ghostW = picked.reduce(function (acc, b) { return Math.max(acc, b.x + b.w - ox0); }, 0);
        const ghostH = picked.reduce(function (acc, b) { return Math.max(acc, b.y + b.h - oy0); }, 0);
        bpGhostRef.current = {
          buildings: picked.map(function (b) {
            return { typeId: b.typeId, dx: b.x - ox0, dy: b.y - oy0, w: b.w, h: b.h, config: b.config ? Object.assign({}, b.config) : undefined };
          }),
          wires: dataRef.current.wires
            .filter(function (w) { return idx[w.from] !== undefined && idx[w.to] !== undefined; })
            .map(function (w) { return { kind: w.kind, fromIdx: idx[w.from], toIdx: idx[w.to] }; }),
          ox: ox0,
          oy: oy0,
          grabDx: ghostW / 2,
          grabDy: ghostH / 2,
          valid: true,
        };
        dirtyRef.current = true;
      }, [props.blueprintRequest]);

      React.useEffect(function () {
        placingRef.current = Boolean(props.placing);
        placeTypeRef.current = props.placeType || 'session.building';
        dirtyRef.current = true;
      }, [props.placing, props.placeType]);

      React.useEffect(function () {
        connectRef.current = { kind: props.connectKind || null, from: props.connectFrom || null };
        dirtyRef.current = true;
      }, [props.connectKind, props.connectFrom]);

      React.useEffect(function () {
        selectedRef.current = props.selectedId || null;
        dirtyRef.current = true;
      }, [props.selectedId]);

      const wireSelRef = React.useRef(null);
      React.useEffect(function () {
        wireSelRef.current = props.selectedWireId || null;
        dirtyRef.current = true;
      }, [props.selectedWireId]);

      // V7.4 信号外观：电平表 + 放电脉冲（过期时间戳表），版本号触发脏重绘与到期重绘
      const signalLevelsRef = React.useRef({});
      const signalPulsesRef = React.useRef({});
      const pulseTimerRef = React.useRef(0);
      const runtimeRef = React.useRef(null);
      React.useEffect(function () {
        if (runtimeRef.current !== props.runtimeState) {
          runtimeRef.current = props.runtimeState || null;
          dirtyRef.current = true;
        }
      }, [props.runtimeState]);
      React.useEffect(function () {
        signalLevelsRef.current = props.signalLevels || {};
        signalPulsesRef.current = props.signalPulses || {};
        dirtyRef.current = true;
        if (pulseTimerRef.current) {
          clearTimeout(pulseTimerRef.current);
          pulseTimerRef.current = 0;
        }
        let maxExp = 0;
        const pulses = signalPulsesRef.current;
        Object.keys(pulses).forEach(function (id) {
          const exp = pulses[id] || 0;
          if (exp > Date.now() && exp > maxExp) maxExp = exp;
        });
        if (maxExp) {
          pulseTimerRef.current = setTimeout(function () {
            pulseTimerRef.current = 0;
            dirtyRef.current = true;
          }, Math.max(60, maxExp - Date.now() + 80));
        }
        return undefined;
      }, [props.signalLevels, props.signalPulseVersion]);

      React.useEffect(function () {
        const levels = props.signalLevels || {};
        const pulses = props.signalPulses || {};
        dataRef.current = {
          buildings: props.buildings || [],
          wires: props.wires || [],
          hasRunning: (props.buildings || []).some(function (b) {
            return b.row && b.row.running;
          }),
          signalLevels: levels,
          hasLiveSignal: (props.wires || []).some(function (w) {
            if (w.kind !== 'signal') return false;
            if (levels[w.id] === 'high') return true;
            return (pulses[w.id] || 0) > Date.now();
          }),
        };
        dirtyRef.current = true;
      }, [props.buildings, props.wires, props.signalLevels, props.signalPulseVersion]);

      React.useEffect(function () {
        focusRef.current = props.focus || null;
      }, [props.focus]);

      React.useEffect(function () {
        const f = focusRef.current;
        if (!f) return undefined;
        const start = { x: cam.current.x, y: cam.current.y, zoom: cam.current.zoom };
        const t0 = performance.now();
        let raf = 0;
        const step = function (t) {
          const k = Math.min(1, (t - t0) / 380);
          const e = 1 - Math.pow(1 - k, 3);
          cam.current.x = start.x + (f.x - start.x) * e;
          cam.current.y = start.y + (f.y - start.y) * e;
          cam.current.zoom = start.zoom + (f.zoom - start.zoom) * e;
          dirtyRef.current = true;
          if (k < 1) {
            raf = requestAnimationFrame(step);
          } else if (props.onCameraChange) {
            props.onCameraChange(cam.current);
          }
        };
        raf = requestAnimationFrame(step);
        return function () { cancelAnimationFrame(raf); };
      }, [props.focusSeq]);

      React.useEffect(function () {
        const el = wrapRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(function () { dirtyRef.current = true; });
        ro.observe(el);
        return function () { ro.disconnect(); };
      }, []);

      React.useEffect(function () {
        const el = canvasRef.current;
        if (!el) return undefined;
        const onWheel = function (event) {
          event.preventDefault();
          const camv = cam.current;
          const size = sizeRef.current;
          const rect = el.getBoundingClientRect();
          const mx = event.clientX - rect.left;
          const my = event.clientY - rect.top;
          const wx = (mx - size.w / 2) / camv.zoom + camv.x;
          const wy = (my - size.h / 2) / camv.zoom + camv.y;
          const next = Math.min(Z_MAX, Math.max(Z_MIN, camv.zoom * Math.exp(-event.deltaY * 0.0015)));
          camv.zoom = next;
          camv.x = wx - (mx - size.w / 2) / next;
          camv.y = wy - (my - size.h / 2) / next;
          dirtyRef.current = true;
          if (props.onCameraChange) props.onCameraChange(camv);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return function () { el.removeEventListener('wheel', onWheel); };
      }, [props.onCameraChange]);

      React.useEffect(function () {
        let alive = true;
        const loop = function () {
          if (!alive) return;
          frameRef.current += 1;
          if ((dataRef.current.hasRunning || dataRef.current.hasLiveSignal)
            && frameRef.current % 4 === 0) dirtyRef.current = true;
          if (dirtyRef.current) {
            try {
              draw();
              if (drawError) setDrawError(null);
            } catch (error) {
              const msg = String((error && error.message) || error);
              try { console.error('[dsh-colony] draw failed:', msg, '\n', error && error.stack); } catch (e) { /* ignore */ }
              setDrawError(function (prev) { return prev === msg ? prev : msg; });
            }
            dirtyRef.current = false;
          }
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
        return function () {
          alive = false;
          cancelAnimationFrame(rafRef.current);
        };
      }, [drawError]);

      function toWorld(event) {
        const el = canvasRef.current;
        const size = sizeRef.current;
        const camv = cam.current;
        const rect = el.getBoundingClientRect();
        return {
          x: (event.clientX - rect.left - size.w / 2) / camv.zoom + camv.x,
          y: (event.clientY - rect.top - size.h / 2) / camv.zoom + camv.y,
        };
      }

      function hitTest(wx, wy) {
        const buildings = dataRef.current.buildings;
        for (let i = buildings.length - 1; i >= 0; i--) {
          const b = buildings[i];
          const cxw = b.x + b.w / 2;
          const cyw = b.y + b.h / 2;
          const rw = Math.min(b.w, b.h) / 2;
          const dist = Math.hypot(wx - cxw, wy - cyw);
          if (dist <= rw + 0.25) return b;
          if (wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h) return b;
        }
        return null;
      }

      function segDist(px, py, ax, ay, bx, by) {
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      }

      function hitTestWire(wx, wy) {
        const byId = {};
        dataRef.current.buildings.forEach(function (b) { byId[b.id] = b; });
        const z = cam.current.zoom;
        const camv = cam.current;
        const W = sizeRef.current.w;
        const H = sizeRef.current.h;
        const sx = (wx - camv.x) * z + W / 2;
        const sy = (wy - camv.y) * z + H / 2;
        const threshold = 6;
        const wires = dataRef.current.wires;
        for (let i = wires.length - 1; i >= 0; i--) {
          const wire = wires[i];
          const from = byId[wire.from];
          const to = byId[wire.to];
          if (!from || !to) continue;
          const anchors = wireAnchors(wire, byId, wires);
          if (!anchors) continue;
          const a = anchors.a;
          const c = anchors.c;
          const ax = (a.x - camv.x) * z + W / 2;
          const ay = (a.y - camv.y) * z + H / 2;
          const cx = (c.x - camv.x) * z + W / 2;
          const cy = (c.y - camv.y) * z + H / 2;
          const dx = Math.max(40, Math.abs(cx - ax) * 0.45);
          const c1x = ax + dx + (wire.ch || 0) * 0.4 * z;
          const c2x = cx - dx;
          let prevX = ax;
          let prevY = ay;
          for (let s = 1; s <= 24; s++) {
            const t = s / 24;
            const mt = 1 - t;
            const px = mt * mt * mt * ax + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * cx;
            const py = mt * mt * mt * ay + 3 * mt * mt * t * ay + 3 * mt * t * t * cy + t * t * t * cy;
            if (segDist(sx, sy, prevX, prevY, px, py) <= threshold) return wire;
            prevX = px;
            prevY = py;
          }
        }
        return null;
      }

      /** 管线的世界坐标折线（与 hitTestWire 同一贝塞尔采样） */
      function wirePolylineWorld(wire, byId) {
        const anchors = wireAnchors(wire, byId, dataRef.current.wires);
        if (!anchors) return null;
        const a = anchors.a;
        const c = anchors.c;
        const dx = Math.max(40, Math.abs(c.x - a.x) * 0.45);
        const pts = [];
        for (let s = 0; s <= 24; s++) {
          const t = s / 24;
          const mt = 1 - t;
          pts.push({
            x: mt * mt * mt * a.x + 3 * mt * mt * t * (a.x + dx) + 3 * mt * t * t * (c.x - dx) + t * t * t * c.x,
            y: mt * mt * mt * a.y + 3 * mt * mt * t * a.y + 3 * mt * t * t * c.y + t * t * t * c.y,
          });
        }
        return { pts: pts, a: a, c: c };
      }

      /** 线段相交测试 */
      function segSegIntersect(p1, p2, p3, p4) {
        function cross(ox, oy, ax, ay, bx, by) {
          return (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
        }
        const d1 = cross(p3.x, p3.y, p4.x, p4.y, p1.x, p1.y);
        const d2 = cross(p3.x, p3.y, p4.x, p4.y, p2.x, p2.y);
        const d3 = cross(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
        const d4 = cross(p1.x, p1.y, p2.x, p2.y, p4.x, p4.y);
        return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
      }

      /** 线段交点（平行返回 null） */
      function segIntersectionPoint(p1, p2, p3, p4) {
        const d1x = p2.x - p1.x;
        const d1y = p2.y - p1.y;
        const d2x = p4.x - p3.x;
        const d2y = p4.y - p3.y;
        const denom = d1x * d2y - d1y * d2x;
        if (denom === 0) return null;
        const t = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / denom;
        return { x: p1.x + t * d1x, y: p1.y + t * d1y };
      }

      function measure() {
        const el = canvasRef.current;
        const wrap = wrapRef.current;
        if (!el || !wrap) return null;
        const w = wrap.clientWidth;
        const hh = wrap.clientHeight;
        const dpr = window.devicePixelRatio || 1;
        if (el.width !== Math.round(w * dpr) || el.height !== Math.round(hh * dpr)) {
          el.width = Math.round(w * dpr);
          el.height = Math.round(hh * dpr);
          el.style.width = w + 'px';
          el.style.height = hh + 'px';
        }
        sizeRef.current = { w: w, h: hh, dpr: dpr };
        return { w: w, h: hh, dpr: dpr };
      }

      /** 按端口声明的分数坐标取锚点（occIdx：同种端口的第几条线） */
      function portAnchor(b, side, kind, occIdx) {
        const def = b.kind === 'session'
          ? REGISTRY.types['session.building']
          : (REGISTRY.types[b.typeId] || REGISTRY.types['session.building']);
        const list = def && def.ports ? (def.ports[side] || []) : [];
        let matches = list.filter(function (p) { return p.kind === kind; });
        if (!matches.length) {
          matches = list.filter(function (p) { return p.kind === 'any'; });
        }
        if (!matches.length) {
          return side === 'out'
            ? { x: b.x + b.w, y: b.y + b.h / 2 }
            : { x: b.x, y: b.y + b.h / 2 };
        }
        const idx = occIdx != null ? Math.min(Math.max(occIdx, 0), matches.length - 1) : 0;
        const p = matches[idx];
        return { x: b.x + p.x * b.w, y: b.y + p.y * b.h };
      }
      /** 线在其端点同种线束中的序号（决定使用哪个同名端口） */
      function wireOccurrence(wires, wire, key) {
        let n = 0;
        for (let i = 0; i < wires.length; i++) {
          const w = wires[i];
          if (w.kind !== wire.kind) continue;
          const endpoint = key === 'from' ? w.from : w.to;
          const mine = key === 'from' ? wire.from : wire.to;
          if (endpoint !== mine) continue;
          if (w.id === wire.id) return n;
          n++;
        }
        return n;
      }
      function wireAnchors(wire, byId, wires) {
        const from = byId[wire.from];
        const to = byId[wire.to];
        if (!from || !to) return null;
        return {
          a: portAnchor(from, 'out', wire.kind, wireOccurrence(wires, wire, 'from')),
          c: portAnchor(to, 'in', wire.kind, wireOccurrence(wires, wire, 'to')),
        };
      }

      function drawWire(ctx, wire, byId, z, selectedId, selectedWireId, camv, W, H, forceHighlight, faint) {
        const from = byId[wire.from];
        const to = byId[wire.to];
        if (!from || !to) return;
        const anchors = wireAnchors(wire, byId, dataRef.current.wires);
        if (!anchors) return;
        const a = anchors.a;
        const c = anchors.c;
        const kind = WIRE_KINDS[wire.kind] || WIRE_KINDS.prompt;
        const ch = wire.ch || 0;
        const ax = (a.x - camv.x) * z + W / 2;
        const ay = (a.y - camv.y) * z + H / 2;
        const cx = (c.x - camv.x) * z + W / 2;
        const cy = (c.y - camv.y) * z + H / 2;
        const highlighted = forceHighlight || selectedId === wire.from || selectedId === wire.to
          || selectedWireId === wire.id;
        // V7.4 信号线外观即状态：高电平=亮绿流动虚线；低电平=暗绿半透明；
        // 放电脉冲（完成边沿/传感器触发后 ~1.5s）=更亮的绿色加粗快流
        let strokeColor = kind.color;
        let lineWidth = (kind.width || 2) + (highlighted ? 1 : 0);
        let strokeAlpha = highlighted ? 1 : 0.78;
        let dash = kind.dash || [];
        let dashOffset = 0;
        if (wire.kind === 'signal' && !faint) {
          const pulsing = (signalPulsesRef.current[wire.id] || 0) > Date.now();
          const high = signalLevelsRef.current[wire.id] === 'high';
          if (pulsing) {
            strokeColor = '#96ffc0';
            lineWidth += 1.5;
            strokeAlpha = 1;
            dashOffset = -((frameRef.current % 2000) * 1.1);
          } else if (high) {
            strokeColor = '#71e893';
            strokeAlpha = highlighted ? 1 : 0.95;
            dashOffset = -((frameRef.current % 2000) * 0.55);
          } else {
            strokeColor = '#c14b4b'; // 低电平：红色（与高电平亮绿明显区分）
            strokeAlpha = highlighted ? 0.9 : 0.55;
          }
        }
        if (faint) {
          lineWidth = 1;
          strokeAlpha = 0.15;
        }
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineWidth;
        ctx.globalAlpha = strokeAlpha;
        ctx.setLineDash(dash);
        ctx.lineDashOffset = dashOffset;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        const dx = Math.max(40, Math.abs(cx - ax) * 0.45);
        const c1x = ax + dx + ch * 0.4 * z;
        ctx.bezierCurveTo(c1x, ay, cx - dx, cy, cx, cy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
        ctx.fillStyle = strokeColor;
        ctx.beginPath();
        ctx.moveTo(cx + 6, cy);
        ctx.lineTo(cx - 5, cy - 4);
        ctx.lineTo(cx - 5, cy + 4);
        ctx.closePath();
        ctx.fill();
        // 自定义提示词装置（线中）：该线携带玩家改写的提示词/模板
        const customPrompt = (wire.kind === 'prompt' && wire.text)
          || (wire.kind === 'sessionRef' && wire.template);
        if (customPrompt && z >= 14) {
          const mx2 = (ax + cx) / 2;
          const my2 = (ay + cy) / 2;
          const lbl = wire.kind === 'prompt' ? '✎' : '✎T';
          ctx.font = Math.max(10, Math.round(z * 0.28)) + 'px "Segoe UI", sans-serif';
          const tw2 = ctx.measureText(lbl).width + 10;
          const th2 = Math.max(14, Math.round(z * 0.32));
          ctx.fillStyle = 'rgba(10, 15, 26, 0.82)';
          roundRectPath(ctx, mx2 - tw2 / 2, my2 - th2 / 2, tw2, th2, 5);
          ctx.fill();
          ctx.strokeStyle = '#c9a0ff';
          ctx.lineWidth = 1;
          roundRectPath(ctx, mx2 - tw2 / 2, my2 - th2 / 2, tw2, th2, 5);
          ctx.stroke();
          ctx.fillStyle = '#e6d5ff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, mx2, my2 + 0.5);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }
        ctx.globalAlpha = 1;
      }

      function drawBuilding(ctx, b, z, selected, frame, posOverride, connect) {
        const size = sizeRef.current;
        const camv = cam.current;
        const W = size.w;
        const H = size.h;
        const px = posOverride ? posOverride.x : b.x;
        const py = posOverride ? posOverride.y : b.y;
        const sx = (px - camv.x) * z + W / 2;
        const sy = (py - camv.y) * z + H / 2;
        const pw = b.w * z;
        const ph = b.h * z;
        const cx = sx + pw / 2;
        const cy = sy + ph / 2;
        const r = Math.max(6, Math.min(pw, ph) / 2 - 4);
        const running = Boolean(b.row && b.row.running);
        const connecting = Boolean(connect && connect.kind);
        const def = defOfBuilding(b);
        const hasKindPort = connecting && def && def.ports
          && ((def.ports.out || []).some(function (p) { return p.kind === connect.kind; })
            || (def.ports.in || []).some(function (p) { return p.kind === connect.kind; }));
        const dimmed = connecting && !hasKindPort && b.kind !== 'colony';
        const baseAlpha = dimmed ? 0.4 : (connecting && hasKindPort ? 0.7 : 1);
        ctx.globalAlpha = baseAlpha;

        ctx.globalAlpha = dimmed ? 0.4 : 1;

        // footprint border（微弱虚线框：标示占地与端口方位）
        ctx.strokeStyle = 'rgba(160, 190, 235, 0.16)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(sx + 0.5, sy + 0.5, pw - 1, ph - 1);
        ctx.setLineDash([]);

        // ground shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.beginPath();
        ctx.ellipse(cx + 2, cy + 3, r, r * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();

        const ringColor = selected ? '#f0f6ff' : b.color;
        const slotClaimed = b.typeId === 'container.subagentSlot' && b.childId;
        const slotRunning = slotClaimed && b.childRunning;

        // outer magic ring (dashed while unbound; slot 认领后实心并按子代理状态着色)
        ctx.strokeStyle = slotRunning ? '#4f9cf0' : ringColor;
        ctx.lineWidth = selected ? 2.5 : 1.5;
        if (b.unbound && !slotClaimed) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // rotating tick ring + inner sigil polygon (per building family)
        ctx.save();
        ctx.translate(cx, cy);
        if (running) ctx.rotate(frame * 0.02);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = baseAlpha * 0.8;
        ctx.setLineDash([3, 7]);
        ctx.beginPath();
        ctx.arc(0, 0, r - 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        const sides = b.kind === 'colony' ? 6
          : b.kind === 'session' ? 5
          : b.kind === 'processor' ? 6
          : b.kind === 'resource' ? 3
          : b.kind === 'logic' ? 4
          : b.kind === 'container' ? 8 : 5;
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
          const ang = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
          const px2 = Math.cos(ang) * (r - 7);
          const py2 = Math.sin(ang) * (r - 7);
          if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
        }
        ctx.closePath();
        ctx.stroke();
        // rune dots on the outer ring (stable per building)
        const seed = b.id.length * 17 + b.title.length * 31;
        ctx.fillStyle = b.color;
        for (let i = 0; i < 5; i++) {
          const ang = ((seed + i * 73) % 360) * Math.PI / 180;
          const px3 = Math.cos(ang) * r;
          const py3 = Math.sin(ang) * r;
          ctx.fillRect(px3 - 1, py3 - 1, 2, 2);
        }
        ctx.restore();
        ctx.globalAlpha = baseAlpha;

        // input / output ports at declared anchor positions (per-port nubs;
        // 非连线视图也常显半透明；connecting 时仅匹配种类亮起)
        if (z >= 16 && def && (def.portsIn || def.portsOut)) {
          const kindColor = connecting && connect.kind
            ? (WIRE_KINDS[connect.kind] || WIRE_KINDS.prompt).color
            : 'rgba(160, 180, 205, 0.9)';
          const drawNub = function (x, y, side, k, portLabel) {
            const isAny = k === 'any';
            const lit = connecting && (connect.kind === k || isAny);
            if (connecting && !lit) {
              // 连线模式下非匹配孔以暗点常显——所有端口永远可见
              ctx.globalAlpha = baseAlpha * 0.3;
              ctx.fillStyle = 'rgba(160, 180, 205, 0.4)';
              ctx.beginPath();
              ctx.arc(x, y, 2.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = baseAlpha;
              return;
            }
            if (connecting) {
              ctx.globalAlpha = baseAlpha * 0.25;
              ctx.fillStyle = isAny ? '#f0f6ff' : kindColor;
              ctx.beginPath();
              ctx.arc(x, y, 10, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = baseAlpha;
              if (side === 'out') {
                ctx.beginPath();
                ctx.moveTo(x + 8, y);
                ctx.lineTo(x - 6, y - 7);
                ctx.lineTo(x - 6, y + 7);
                ctx.closePath();
                ctx.fill();
              } else {
                ctx.strokeStyle = isAny ? '#f0f6ff' : kindColor;
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(x, y, 6, 0, Math.PI * 2);
                ctx.stroke();
              }
              if (z >= 26) {
                ctx.font = '9px "Segoe UI", sans-serif';
                ctx.textAlign = side === 'out' ? 'left' : 'right';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = isAny ? '#f0f6ff' : kindColor;
                const nubText = portLabel
                  || (isAny ? '任意输入' : (WIRE_KINDS[k] || WIRE_KINDS.prompt).label);
                ctx.fillText(nubText
                  + (side === 'out' ? ' 出' : ' 入'),
                  side === 'out' ? x + 10 : x - 10, y);
                ctx.textAlign = 'left';
              }
            } else {
              ctx.globalAlpha = baseAlpha * 0.55;
              if (isAny) {
                ctx.strokeStyle = 'rgba(240, 244, 252, 0.6)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(x, y, 3.5, 0, Math.PI * 2);
                ctx.stroke();
              } else {
                ctx.fillStyle = 'rgba(160, 180, 205, 0.55)';
                ctx.beginPath();
                ctx.arc(x, y, 3, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.globalAlpha = baseAlpha;
            }
          };
          // 实例解析后的可见口（互斥组：隐藏口不画）
          const effPorts = effectivePorts(b.typeId, def.ports, b.config);
          (effPorts.portsIn || effPorts.in || []).forEach(function (p) {
            if (p.visible === false) return;
            drawNub(sx + p.x * pw, sy + p.y * ph, 'in', p.kind, p.label);
          });
          (effPorts.portsOut || effPorts.out || []).forEach(function (p) {
            if (p.visible === false) return;
            drawNub(sx + p.x * pw, sy + p.y * ph, 'out', p.kind, p.label);
          });
        }

        // 切换器选中态：放行指示圈落在对应内容口的定义坐标上。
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
              // 静默：淡化轮廓 + 低对比小徽标（选路状态常显，不随信号活跃丢失）
              ctx.strokeStyle = selColor;
              ctx.lineWidth = 1;
              ctx.globalAlpha = 0.45;
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);
              const tag2 = '放行' + (lastPass === 0 ? '1' : '2');
              ctx.font = '8px "Segoe UI", sans-serif';
              const tagW2 = ctx.measureText(tag2).width + 5;
              ctx.fillStyle = 'rgba(10, 15, 26, 0.55)';
              roundRectPath(ctx, nx - tagW2 - 7, ny - 6, tagW2, 12, 3);
              ctx.fill();
              ctx.fillStyle = selColor;
              ctx.globalAlpha = 0.75;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(tag2, nx - 7 - tagW2 / 2, ny + 0.5);
            }
          }
        }
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.globalAlpha = 1;

        // status badge (ONI-style corner marker)
        let badge = null;
        if (b.row) {
          if (b.row.pendingInteraction) badge = '🚨';
          else if (b.row.failed) badge = '⚠';
          else if (b.row.completed) badge = '✅';
        }
        if (badge && z >= 14) {
          const bx = cx + r * 0.74;
          const by = cy - r * 0.74;
          ctx.fillStyle = '#0a0f1a';
          ctx.beginPath();
          ctx.arc(bx, by, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = b.color;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.font = '10px "Segoe UI Emoji", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, bx, by);
          ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        }

        // context occupancy pill (bottom-right corner, claimed session buildings)
        if (b.ctxPct != null && z >= 14) {
          const pctLabel = b.ctxPct + '%';
          ctx.font = '9px "Segoe UI", sans-serif';
          const pctW = ctx.measureText(pctLabel).width + 8;
          const pctH = 13;
          const pctCx = cx + r * 0.85;
          const pctCy = cy + r * 0.85;
          const pctStroke = b.ctxPct >= 80 ? '#e05555' : b.ctxPct >= 50 ? '#e0a63c' : '#4fc47a';
          ctx.fillStyle = 'rgba(10, 15, 26, 0.85)';
          roundRectPath(ctx, pctCx - pctW / 2, pctCy - pctH / 2, pctW, pctH, 6);
          ctx.fill();
          ctx.strokeStyle = pctStroke;
          ctx.lineWidth = 1;
          roundRectPath(ctx, pctCx - pctW / 2, pctCy - pctH / 2, pctW, pctH, 6);
          ctx.stroke();
          ctx.fillStyle = b.ctxPct >= 80 ? '#ffd0d0' : '#dfe9f2';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pctLabel, pctCx, pctCy + 0.5);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }

        // glyph at the center
        if (b.emoji) {
          ctx.font = Math.round(r * 0.9) + 'px "Segoe UI Emoji", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#e8eef5';
          ctx.fillText(b.emoji, cx, cy);
        }

        // name label under the circle
        if (z >= 16) {
          ctx.font = '10px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = selected ? '#f0f6ff' : '#e8eef5';
          let label = b.title;
          const maxW = Math.max(pw, r * 2.6);
          if (ctx.measureText(label).width > maxW) {
            while (label.length > 1 && ctx.measureText(label + '…').width > maxW) {
              label = label.slice(0, -1);
            }
            label = label + '…';
          }
          ctx.fillText(label, cx, cy + r + 3);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }
        ctx.globalAlpha = 1;
      }

      function draw() {
        const el = canvasRef.current;
        if (!el) return;
        const size = measure();
        if (!size || size.w === 0 || size.h === 0) return;
        const ctx = el.getContext('2d');
        const camv = cam.current;
        const z = camv.zoom;
        const W = size.w;
        const H = size.h;
        const frame = frameRef.current;

        ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
        ctx.fillStyle = '#0a0f1a';
        ctx.fillRect(0, 0, W, H);

        const tx0 = Math.floor(camv.x - W / 2 / z) - 1;
        const tx1 = Math.floor(camv.x + W / 2 / z) + 1;
        const ty0 = Math.floor(camv.y - H / 2 / z) - 1;
        const ty1 = Math.floor(camv.y + H / 2 / z) + 1;
        ctx.fillStyle = 'rgba(200, 220, 255, 0.16)';
        for (let ty = ty0; ty <= ty1; ty++) {
          for (let tx = tx0; tx <= tx1; tx++) {
            if (hash2(tx, ty) > 0.86) {
              ctx.fillRect((tx - camv.x) * z + W / 2, (ty - camv.y) * z + H / 2, 1.5, 1.5);
            }
          }
        }

        const byId = {};
        dataRef.current.buildings.forEach(function (b) { byId[b.id] = b; });
        const chCount = {};
        dataRef.current.wires.forEach(function (wire) {
          wire.ch = chCount[wire.from] || 0;
          chCount[wire.from] = (chCount[wire.from] || 0) + 1;
        });
        dataRef.current.wires.forEach(function (wire) {
          const matching = !connectRef.current.kind || wire.kind === connectRef.current.kind;
          drawWire(ctx, wire, byId, z, selectedRef.current, wireSelRef.current, camv, W, H,
            matching && Boolean(connectRef.current.kind), !matching);
        });

        const connect = connectRef.current;
        if (connect.kind && connect.from && byId[connect.from]) {
          const fromCount = dataRef.current.wires.filter(function (w) {
            return w.kind === connect.kind && w.from === connect.from;
          }).length;
          const a = portAnchor(byId[connect.from], 'out', connect.kind, fromCount);
          const ax = (a.x - camv.x) * z + W / 2;
          const ay = (a.y - camv.y) * z + H / 2;
          const kind = WIRE_KINDS[connect.kind] || WIRE_KINDS.prompt;
          const curW = cursorWorldRef.current;
          let gx = curW ? (curW.x - camv.x) * z + W / 2 : ax + 60;
          let gy = curW ? (curW.y - camv.y) * z + H / 2 : ay;
          let snapTarget = null;
          if (curW) {
            const hit = hitTest(curW.x, curW.y);
            if (hit && hit.id !== connect.from) {
              const defT = defOfBuilding(hit);
              if (defT && (defT.ports.in || []).some(function (p) { return p.kind === connect.kind; })) snapTarget = hit;
            }
          }
          if (snapTarget) {
            const toCount = dataRef.current.wires.filter(function (w) {
              return w.kind === connect.kind && w.to === snapTarget.id;
            }).length;
            const anchor = portAnchor(snapTarget, 'in', connect.kind, toCount);
            gx = (anchor.x - camv.x) * z + W / 2;
            gy = (anchor.y - camv.y) * z + H / 2;
            const tcx = (snapTarget.x + snapTarget.w / 2 - camv.x) * z + W / 2;
            const tcy = (snapTarget.y + snapTarget.h / 2 - camv.y) * z + H / 2;
            const tr = Math.max(6, Math.min(snapTarget.w, snapTarget.h) * z / 2 - 4) + 6;
            ctx.strokeStyle = kind.color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(tcx, tcy, tr, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.strokeStyle = kind.color;
          ctx.lineWidth = kind.width || 2;
          ctx.globalAlpha = 0.5;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          const dx = Math.max(40, Math.abs(gx - ax) * 0.45);
          ctx.bezierCurveTo(ax + dx, ay, gx - dx, gy, gx, gy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }

        const cur = cursorRef.current;
        const gridOn = placingRef.current || dragRef.current.mode === 'building'
          || dragRef.current.mode === 'groupmove' || Boolean(bpGhostRef.current);
        if (gridOn && cur) {
          const radius = 7;
          ctx.strokeStyle = 'rgba(150, 190, 235, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let gx = cur.x - radius; gx <= cur.x + radius + 1; gx++) {
            const sx = Math.round((gx - camv.x) * z + W / 2) + 0.5;
            ctx.moveTo(sx, (cur.y - radius - camv.y) * z + H / 2);
            ctx.lineTo(sx, (cur.y + radius + 1 - camv.y) * z + H / 2);
          }
          for (let gy = cur.y - radius; gy <= cur.y + radius + 1; gy++) {
            const sy = Math.round((gy - camv.y) * z + H / 2) + 0.5;
            ctx.moveTo((cur.x - radius - camv.x) * z + W / 2, sy);
            ctx.lineTo((cur.x + radius + 1 - camv.x) * z + W / 2, sy);
          }
          ctx.stroke();
          ctx.fillStyle = 'rgba(111, 163, 216, 0.18)';
          ctx.fillRect((cur.x - camv.x) * z + W / 2, (cur.y - camv.y) * z + H / 2, z, z);

          if (placingRef.current) {
            const def = REGISTRY.types[placeTypeRef.current] || REGISTRY.types['session.building'];
            const gx = (cur.x - camv.x) * z + W / 2;
            const gy = (cur.y - camv.y) * z + H / 2;
            ctx.globalAlpha = 0.45;
            roundRectPath(ctx, gx + 1, gy + 1, def.w * z - 2, def.h * z - 2, 5);
            ctx.fillStyle = def.fill;
            ctx.fill();
            ctx.strokeStyle = def.color;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }

        // footprint cell fill while dragging / placing (red on overlap)
        if (gridOn) {
          let fb = null;
          if (dragRef.current.mode === 'building') {
            const bs = dataRef.current.buildings;
            for (let i = 0; i < bs.length; i++) {
              if (bs[i].id === dragRef.current.id) {
                fb = bs[i];
                if (dragRef.current.targetX !== undefined) {
                  fb = Object.assign({}, fb, { x: dragRef.current.targetX, y: dragRef.current.targetY });
                }
                break;
              }
            }
          } else if (placingRef.current && cur) {
            const def = REGISTRY.types[placeTypeRef.current] || REGISTRY.types['session.building'];
            fb = { id: '_ghost', x: cur.x, y: cur.y, w: def.w, h: def.h };
          }
          if (fb) {
            const bs = dataRef.current.buildings;
            let overlap = false;
            for (let i = 0; i < bs.length; i++) {
              const o = bs[i];
              if (o.id === fb.id) continue;
              if (fb.x < o.x + o.w && fb.x + fb.w > o.x && fb.y < o.y + o.h && fb.y + fb.h > o.y) {
                overlap = true;
                break;
              }
            }
            ctx.fillStyle = overlap ? 'rgba(224, 85, 85, 0.4)' : 'rgba(111, 163, 216, 0.22)';
            for (let gx = fb.x; gx < fb.x + fb.w; gx++) {
              for (let gy = fb.y; gy < fb.y + fb.h; gy++) {
                ctx.fillRect((gx - camv.x) * z + W / 2, (gy - camv.y) * z + H / 2, z - 1, z - 1);
              }
            }
          }
        }

        const worldL = camv.x - W / 2 / z - 2;
        const worldR = camv.x + W / 2 / z + 2;
        const worldT = camv.y - H / 2 / z - 2;
        const worldB = camv.y + H / 2 / z + 2;
        const buildings = dataRef.current.buildings;
        const connectNow = connectRef.current;
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (b.x + b.w < worldL || b.x > worldR || b.y + b.h < worldT || b.y > worldB) continue;
          let posOverride = null;
          if (dragRef.current.mode === 'building' && dragRef.current.id === b.id && cursorWorldRef.current) {
            posOverride = {
              x: cursorWorldRef.current.x - dragRef.current.grabX,
              y: cursorWorldRef.current.y - dragRef.current.grabY,
            };
          } else if (dragRef.current.mode === 'groupmove' && dragRef.current.members) {
            const mm = dragRef.current.members.filter(function (m) { return m.id === b.id; })[0];
            if (mm) posOverride = { x: mm.targetX, y: mm.targetY };
          }
          const isSel = selectedRef.current === b.id || selectedIdsRef.current.indexOf(b.id) !== -1;
          drawBuilding(ctx, b, z, isSel, frame, posOverride, connectNow);
          if (pendingRef.current.indexOf(b.id) !== -1) {
            ctx.strokeStyle = 'rgba(224, 85, 85, 0.9)';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 4]);
            ctx.strokeRect((b.x - camv.x) * z + W / 2, (b.y - camv.y) * z + H / 2, b.w * z, b.h * z);
            ctx.setLineDash([]);
          }
        }

        // 工具叠加：框选矩形 / 割线笔迹 / 蓝图幽灵
        const toolBox = boxRef.current;
        if (toolBox) {
          const bx0 = Math.min(toolBox.sx0, toolBox.sx1);
          const by0 = Math.min(toolBox.sy0, toolBox.sy1);
          const bw = Math.abs(toolBox.sx1 - toolBox.sx0);
          const bh = Math.abs(toolBox.sy1 - toolBox.sy0);
          const color = toolBox.kind === 'deconstruct' ? 'rgba(224, 85, 85, 0.85)'
            : toolBox.kind === 'blueprint' ? 'rgba(88, 196, 216, 0.85)'
            : 'rgba(160, 190, 235, 0.8)';
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(bx0 + 0.5, by0 + 0.5, bw, bh);
          ctx.setLineDash([]);
          ctx.fillStyle = toolBox.kind === 'deconstruct' ? 'rgba(224, 85, 85, 0.10)'
            : toolBox.kind === 'blueprint' ? 'rgba(88, 196, 216, 0.08)'
            : 'rgba(160, 190, 235, 0.08)';
          ctx.fillRect(bx0 + 0.5, by0 + 0.5, bw, bh);
        }
        const cutPts = cutPathRef.current;
        if (cutPts.length > 1) {
          ctx.strokeStyle = 'rgba(240, 244, 252, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          for (let i = 0; i < cutPts.length; i++) {
            const sx = (cutPts[i].x - camv.x) * z + W / 2;
            const sy = (cutPts[i].y - camv.y) * z + H / 2;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
        const bpGhostDraw = bpGhostRef.current;
        if (bpGhostDraw) {
          bpGhostDraw.buildings.forEach(function (gb) {
            const def = REGISTRY.types[gb.typeId] || REGISTRY.types['session.building'];
            const gx = (bpGhostDraw.ox + gb.dx - camv.x) * z + W / 2;
            const gy = (bpGhostDraw.oy + gb.dy - camv.y) * z + H / 2;
            ctx.globalAlpha = bpGhostDraw.valid ? 0.5 : 0.3;
            roundRectPath(ctx, gx + 1, gy + 1, gb.w * z - 2, gb.h * z - 2, 5);
            ctx.fillStyle = def.fill;
            ctx.fill();
            ctx.strokeStyle = bpGhostDraw.valid ? '#58c4d8' : '#e05555';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.globalAlpha = 1;
          });
          bpGhostDraw.wires.forEach(function (gw) {
            const ga = bpGhostDraw.buildings[gw.fromIdx];
            const gc = bpGhostDraw.buildings[gw.toIdx];
            if (!ga || !gc) return;
            const gdefA = REGISTRY.types[ga.typeId] || REGISTRY.types['session.building'];
            const gdefC = REGISTRY.types[gc.typeId] || REGISTRY.types['session.building'];
            const pa = (gdefA.portsOut || []).filter(function (p) { return p.kind === gw.kind; })[0]
              || { x: 1, y: 0.5 };
            const pc = (gdefC.portsIn || []).filter(function (p) { return p.kind === gw.kind; })[0]
              || { x: 0, y: 0.5 };
            const ax = (bpGhostDraw.ox + ga.dx + pa.x * ga.w - camv.x) * z + W / 2;
            const ay = (bpGhostDraw.oy + ga.dy + pa.y * ga.h - camv.y) * z + H / 2;
            const cx2 = (bpGhostDraw.ox + gc.dx + pc.x * gc.w - camv.x) * z + W / 2;
            const cy2 = (bpGhostDraw.oy + gc.dy + pc.y * gc.h - camv.y) * z + H / 2;
            ctx.globalAlpha = bpGhostDraw.valid ? 0.45 : 0.25;
            ctx.strokeStyle = '#58c4d8';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            const ddx = Math.max(40, Math.abs(cx2 - ax) * 0.45);
            ctx.bezierCurveTo(ax + ddx, ay, cx2 - ddx, cy2, cx2, cy2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
          });
          if (!bpGhostDraw.valid && cur) {
            ctx.fillStyle = '#ffb0b0';
            ctx.font = '11px "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('位置被占用，换个位置部署', (cur.x - camv.x) * z + W / 2, (cur.y - camv.y) * z + H / 2 - 14);
            ctx.textAlign = 'left';
          }
        }

        ctx.fillStyle = 'rgba(200, 220, 255, 0.45)';
        ctx.font = '10px "Segoe UI", sans-serif';
        ctx.textBaseline = 'bottom';
        const cur2 = cursorRef.current;
        const coordText = cur2 ? '(' + cur2.x + ', ' + cur2.y + ')  ' : '';
        let modeText = '右键拖拽=平移 / 拖建筑=挪位（多选可群移）  滚轮=缩放  双击会话建筑=打开会话';
        if (placingRef.current) modeText = '点击=放置  ESC=退出建造';
        else if (connect.kind && !connect.from) modeText = '连线：点击源建筑（输出 ' + (WIRE_KINDS[connect.kind] || {}).label + '）';
        else if (connect.kind && connect.from) modeText = '连线：点击目标建筑（ESC 取消）';
        ctx.textAlign = 'center';
        ctx.fillText(coordText + modeText, W / 2, H - 8);
        ctx.textAlign = 'left';
      }

      function onPointerDown(event) {
        const el = canvasRef.current;
        if (!el) return;
        el.setPointerCapture(event.pointerId);
        if (event.button === 2) {
          dragRef.current = { mode: 'pan', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 2 };
          return;
        }
        if (placingRef.current || connectRef.current.kind) {
          dragRef.current = { mode: 'none', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY };
          return;
        }
        const el2 = el;
        const rectNow = el2.getBoundingClientRect();
        const mxNow = event.clientX - rectNow.left;
        const myNow = event.clientY - rectNow.top;
        const world = toWorld(event);
        const toolNow = toolRef.current;
        if (toolNow === 'cutwire') {
          cutPathRef.current = [{ x: world.x, y: world.y }];
          cutHitRef.current = {};
          dragRef.current = { mode: 'toolcut', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0, prevWx: world.x, prevWy: world.y };
          dirtyRef.current = true;
          return;
        }
        if (toolNow === 'blueprint' && bpGhostRef.current) {
          dragRef.current = { mode: 'bp-paste', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0, downX: event.clientX, downY: event.clientY };
          return;
        }
        if (toolNow === 'deconstruct' || (toolNow === 'blueprint' && !bpGhostRef.current)) {
          dragRef.current = { mode: 'toolbox', tool: toolNow, id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0, downX: event.clientX, downY: event.clientY, sx0: mxNow, sy0: myNow, wx0: world.x, wy0: world.y };
          boxRef.current = { sx0: mxNow, sy0: myNow, sx1: mxNow, sy1: myNow, kind: toolNow };
          if (toolNow === 'deconstruct') {
            pendingRef.current = [];
            setPendingDeconstruct([]);
          }
          dirtyRef.current = true;
          return;
        }
        const hit = hitTest(world.x, world.y);
        if (hit) {
          const groupSel = selectedIdsRef.current.length > 1 && selectedIdsRef.current.indexOf(hit.id) !== -1;
          dragRef.current = {
            mode: groupSel ? 'groupmove' : 'building', id: hit.id,
            grabX: world.x - hit.x, grabY: world.y - hit.y,
            targetX: hit.x, targetY: hit.y,
            moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0,
            downX: event.clientX, downY: event.clientY,
            members: groupSel ? selectedIdsRef.current.map(function (mid) {
              const mb = dataRef.current.buildings.filter(function (o) { return o.id === mid; })[0];
              return mb ? { id: mid, grabX: world.x - mb.x, grabY: world.y - mb.y, targetX: mb.x, targetY: mb.y, w: mb.w, h: mb.h } : null;
            }).filter(Boolean) : null,
          };
        } else {
          if (toolNow === 'select') {
            dragRef.current = { mode: 'box', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY, button: 0, downX: event.clientX, downY: event.clientY, sx0: mxNow, sy0: myNow, wx0: world.x, wy0: world.y };
            boxRef.current = { sx0: mxNow, sy0: myNow, sx1: mxNow, sy1: myNow, kind: 'select' };
          } else {
            dragRef.current = { mode: 'pan', id: null, grabX: 0, grabY: 0, moved: 0, lastX: event.clientX, lastY: event.clientY };
          }
        }
        dirtyRef.current = true;
      }

      function onPointerMove(event) {
        const el = canvasRef.current;
        if (!el) return;
        const size = sizeRef.current;
        const camv = cam.current;
        const rect = el.getBoundingClientRect();
        const mx = event.clientX - rect.left;
        const my = event.clientY - rect.top;
        const d = dragRef.current;

        if (d.mode === 'pan') {
          const dx = event.clientX - d.lastX;
          const dy = event.clientY - d.lastY;
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          d.moved += Math.abs(dx) + Math.abs(dy);
          camv.x -= dx / camv.zoom;
          camv.y -= dy / camv.zoom;
          dirtyRef.current = true;
        } else if (d.mode === 'building') {
          const dx = event.clientX - d.lastX;
          const dy = event.clientY - d.lastY;
          d.moved += Math.abs(dx) + Math.abs(dy);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          if (props.onBuildingMove) {
            const world = toWorld(event);
            d.targetX = Math.round(world.x - d.grabX);
            d.targetY = Math.round(world.y - d.grabY);
          }
          dirtyRef.current = true;
        } else if (d.mode === 'groupmove') {
          d.moved += Math.abs(event.clientX - d.lastX) + Math.abs(event.clientY - d.lastY);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          const world = toWorld(event);
          (d.members || []).forEach(function (m) {
            m.targetX = Math.round(world.x - m.grabX);
            m.targetY = Math.round(world.y - m.grabY);
          });
          dirtyRef.current = true;
        } else if (d.mode === 'box' || d.mode === 'toolbox') {
          d.moved += Math.abs(event.clientX - d.lastX) + Math.abs(event.clientY - d.lastY);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          if (boxRef.current) {
            boxRef.current.sx1 = mx;
            boxRef.current.sy1 = my;
            const world = toWorld(event);
            boxRef.current.wx1 = world.x;
            boxRef.current.wy1 = world.y;
          }
          dirtyRef.current = true;
        } else if (d.mode === 'toolcut') {
          d.moved += Math.abs(event.clientX - d.lastX) + Math.abs(event.clientY - d.lastY);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          const world = toWorld(event);
          const path = cutPathRef.current;
          const prevPt = path.length ? path[path.length - 1] : { x: world.x, y: world.y };
          path.push({ x: world.x, y: world.y });
          const byId = {};
          dataRef.current.buildings.forEach(function (b) { byId[b.id] = b; });
          const newHits = [];
          const strokeLen = Math.hypot(world.x - prevPt.x, world.y - prevPt.y);
          if (strokeLen >= 3) {
            dataRef.current.wires.forEach(function (w) {
              if (cutHitRef.current[w.id]) return;
              const poly = wirePolylineWorld(w, byId);
              if (!poly) return;
              for (let i = 1; i < poly.pts.length; i++) {
                const q1 = poly.pts[i - 1];
                const q2 = poly.pts[i];
                if (!segSegIntersect(prevPt, world, q1, q2)) continue;
                // 端口收敛保护：交点贴近任一端口锚点（多线汇流处）不判切，
                // 避免「切 CD 却把汇入同一端口的 AC/BC 一起带走」
                const P = segIntersectionPoint(prevPt, world, q1, q2) || q2;
                if (Math.hypot(P.x - poly.a.x, P.y - poly.a.y) < 1.25) return;
                if (Math.hypot(P.x - poly.c.x, P.y - poly.c.y) < 1.25) return;
                cutHitRef.current[w.id] = true;
                newHits.push(w.id);
                break;
              }
            });
          }
          if (newHits.length && props.onCutWireIds) props.onCutWireIds(newHits);
          dirtyRef.current = true;
        } else if (d.mode === 'bp-paste') {
          d.moved += Math.abs(event.clientX - d.lastX) + Math.abs(event.clientY - d.lastY);
          d.lastX = event.clientX;
          d.lastY = event.clientY;
          dirtyRef.current = true;
        }

        // 蓝图幽灵跟随光标（仅蓝图工具激活时；无拖拽或粘贴按住时）
        const bpGhost = bpGhostRef.current;
        if (bpGhost && toolRef.current === 'blueprint' && (d.mode === 'none' || d.mode === 'bp-paste') && !placingRef.current && !connectRef.current.kind) {
          const world = toWorld(event);
          bpGhost.ox = Math.floor(world.x - bpGhost.grabDx);
          bpGhost.oy = Math.floor(world.y - bpGhost.grabDy);
          let overlap = false;
          const bs = dataRef.current.buildings;
          for (let i = 0; i < bpGhost.buildings.length && !overlap; i++) {
            const gb = bpGhost.buildings[i];
            const gx = bpGhost.ox + gb.dx;
            const gy = bpGhost.oy + gb.dy;
            for (let j = 0; j < bs.length; j++) {
              const o = bs[j];
              if (gx < o.x + o.w && gx + gb.w > o.x && gy < o.y + o.h && gy + gb.h > o.y) {
                overlap = true;
                break;
              }
            }
          }
          bpGhost.valid = !overlap;
          dirtyRef.current = true;
        }

        cursorWorldRef.current = {
          x: (mx - size.w / 2) / camv.zoom + camv.x,
          y: (my - size.h / 2) / camv.zoom + camv.y,
        };
        if (placingRef.current || connectRef.current.kind || dragRef.current.mode !== 'none') {
          dirtyRef.current = true;
        }
        const wx = Math.floor((mx - size.w / 2) / camv.zoom + camv.x);
        const wy = Math.floor((my - size.h / 2) / camv.zoom + camv.y);
        if (!cursorRef.current || cursorRef.current.x !== wx || cursorRef.current.y !== wy) {
          cursorRef.current = { x: wx, y: wy };
          dirtyRef.current = true;
        }
      }

      function onPointerUp(event) {
        const el = canvasRef.current;
        if (el && el.hasPointerCapture && el.hasPointerCapture(event.pointerId)) {
          el.releasePointerCapture(event.pointerId);
        }
        const d = dragRef.current;
        dragRef.current = { mode: 'none', id: null, grabX: 0, grabY: 0, moved: 0, lastX: 0, lastY: 0, button: 0 };
        if (d.button === 2) {
          if (d.moved > 5 && props.onCameraChange) props.onCameraChange(cam.current);
          return;
        }
        if (d.mode === 'pan' && d.moved > 5 && props.onCameraChange) {
          props.onCameraChange(cam.current);
          return;
        }
        if (d.mode === 'building') {
          const dist = Math.hypot(
            event.clientX - (d.downX === undefined ? event.clientX : d.downX),
            event.clientY - (d.downY === undefined ? event.clientY : d.downY));
          if (dist <= 5) {
            if (props.onSelect) props.onSelect(d.id);
          } else if (props.onBuildingMove && d.targetX !== undefined) {
            const dragged = dataRef.current.buildings.filter(function (o) {
              return o.id === d.id;
            })[0] || null;
            const overlap = dragged && dataRef.current.buildings.some(function (o) {
              if (o.id === d.id) return false;
              return d.targetX < o.x + o.w && d.targetX + dragged.w > o.x
                && d.targetY < o.y + o.h && d.targetY + dragged.h > o.y;
            });
            if (overlap) {
              if (props.onMoveBlocked) props.onMoveBlocked();
            } else {
              props.onBuildingMove(d.id, d.targetX, d.targetY);
            }
          }
          return;
        }
        if (d.mode === 'groupmove') {
          const dist = Math.hypot(
            event.clientX - (d.downX === undefined ? event.clientX : d.downX),
            event.clientY - (d.downY === undefined ? event.clientY : d.downY));
          if (dist <= 5) {
            if (props.onSelect) props.onSelect(d.id);
            return;
          }
          const valid = [];
          let blocked = false;
          const bs = dataRef.current.buildings;
          const memberIds = (d.members || []).map(function (m) { return m.id; });
          (d.members || []).forEach(function (m) {
            let overlap = false;
            for (let j = 0; j < bs.length; j++) {
              const o = bs[j];
              if (memberIds.indexOf(o.id) !== -1) continue;
              if (m.targetX < o.x + o.w && m.targetX + m.w > o.x && m.targetY < o.y + o.h && m.targetY + m.h > o.y) {
                overlap = true;
                break;
              }
            }
            if (overlap) blocked = true;
            else valid.push({ id: m.id, x: m.targetX, y: m.targetY });
          });
          if (valid.length && props.onBuildingMoveMany) props.onBuildingMoveMany(valid);
          if (blocked && props.onMoveBlocked) props.onMoveBlocked();
          return;
        }
        if (d.mode === 'box') {
          boxRef.current = null;
          if (d.moved <= 5) {
            if (props.onSelectWire) {
              const world = toWorld(event);
              const wire = hitTestWire(world.x, world.y);
              if (wire) {
                props.onSelectWire(wire.id);
                return;
              }
            }
            if (props.onSelect) props.onSelect(null);
            if (props.onSelectWire) props.onSelectWire(null);
            if (props.onSelectMany) props.onSelectMany([]);
            dirtyRef.current = true;
            return;
          }
          const world = toWorld(event);
          const x0 = Math.min(d.wx0, world.x);
          const x1 = Math.max(d.wx0, world.x);
          const y0 = Math.min(d.wy0, world.y);
          const y1 = Math.max(d.wy0, world.y);
          const ids = dataRef.current.buildings.filter(function (b) {
            return b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;
          }).map(function (b) { return b.id; });
          if (props.onSelectMany) props.onSelectMany(ids);
          if (ids.length === 0 && props.onSelect) props.onSelect(null);
          dirtyRef.current = true;
          return;
        }
        if (d.mode === 'toolbox') {
          boxRef.current = null;
          const world = toWorld(event);
          const x0 = Math.min(d.wx0, world.x);
          const x1 = Math.max(d.wx0, world.x);
          const y0 = Math.min(d.wy0, world.y);
          const y1 = Math.max(d.wy0, world.y);
          if (d.tool === 'deconstruct') {
            const ids = dataRef.current.buildings.filter(function (b) {
              if (b.kind !== 'placed') return false;
              const bcx = b.x + b.w / 2;
              const bcy = b.y + b.h / 2;
              return bcx > x0 && bcx < x1 && bcy > y0 && bcy < y1;
            }).map(function (b) { return b.id; });
            pendingRef.current = ids;
            setPendingDeconstruct(ids);
            dirtyRef.current = true;
            return;
          }
          if (d.tool === 'blueprint') {
            const picked = dataRef.current.buildings.filter(function (b) {
              return b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;
            });
            const ox0 = picked.length ? Math.min.apply(null, picked.map(function (b) { return b.x; })) : 0;
            const oy0 = picked.length ? Math.min.apply(null, picked.map(function (b) { return b.y; })) : 0;
            const idx = {};
            picked.forEach(function (b, i) { idx[b.id] = i; });
            const ghostW = picked.reduce(function (acc, b) { return Math.max(acc, b.x + b.w - ox0); }, 0);
            const ghostH = picked.reduce(function (acc, b) { return Math.max(acc, b.y + b.h - oy0); }, 0);
            bpGhostRef.current = {
              buildings: picked.map(function (b) {
                return { typeId: b.typeId, dx: b.x - ox0, dy: b.y - oy0, w: b.w, h: b.h, config: b.config ? Object.assign({}, b.config) : undefined };
              }),
              wires: dataRef.current.wires
                .filter(function (w) { return idx[w.from] !== undefined && idx[w.to] !== undefined; })
                .map(function (w) { return { kind: w.kind, fromIdx: idx[w.from], toIdx: idx[w.to] }; }),
              ox: ox0,
              oy: oy0,
              grabDx: ghostW / 2,
              grabDy: ghostH / 2,
              valid: true,
            };
            dirtyRef.current = true;
            return;
          }
          return;
        }
        if (d.mode === 'toolcut') {
          cutPathRef.current = [];
          cutHitRef.current = {};
          dirtyRef.current = true;
          return;
        }
        if (d.mode === 'bp-paste') {
          const dist = Math.hypot(
            event.clientX - (d.downX === undefined ? event.clientX : d.downX),
            event.clientY - (d.downY === undefined ? event.clientY : d.downY));
          const bp = bpGhostRef.current;
          if (dist <= 5 && bp && props.onDeployBlueprint) {
            if (!bp.valid) {
              if (props.onMoveBlocked) props.onMoveBlocked();
            } else {
              props.onDeployBlueprint({
                ox: bp.ox,
                oy: bp.oy,
                buildings: bp.buildings.map(function (b) { return Object.assign({}, b); }),
                wires: bp.wires.map(function (w) { return Object.assign({}, w); }),
              });
            }
          }
          return;
        }
        if (placingRef.current && d.moved <= 5 && props.onPlace) {
          const world = toWorld(event);
          props.onPlace({ x: Math.floor(world.x), y: Math.floor(world.y) });
          return;
        }
        if (connectRef.current.kind && d.moved <= 5) {
          const world = toWorld(event);
          const hit = hitTest(world.x, world.y);
          if (hit && props.onConnectClick) props.onConnectClick(hit);
          else if (!hit && props.onConnectCancelFrom) props.onConnectCancelFrom();
          return;
        }
        if (d.mode === 'pan' && d.moved <= 5 && props.onSelect) {
          if (props.onSelectWire) {
            const world = toWorld(event);
            const wire = hitTestWire(world.x, world.y);
            if (wire) {
              props.onSelectWire(wire.id);
              return;
            }
          }
          props.onSelect(null);
          if (props.onSelectWire) props.onSelectWire(null);
        }
      }

      function onDoubleClick(event) {
        if (placingRef.current || connectRef.current.kind) return;
        const world = toWorld(event);
        const hit = hitTest(world.x, world.y);
        if (hit && props.onBuildingDoubleClick) props.onBuildingDoubleClick(hit);
      }

      return h('div', { ref: wrapRef, style: styles.canvasWrap },
        h('canvas', {
          ref: canvasRef, style: styles.canvas,
          onPointerDown: onPointerDown,
          onPointerMove: onPointerMove,
          onPointerUp: onPointerUp,
          onDoubleClick: onDoubleClick,
          onContextMenu: function (event) {
            event.preventDefault();
            if (connectRef.current.kind) {
              if (props.onConnectCancel) props.onConnectCancel();
              return;
            }
            if (placingRef.current) {
              if (props.onTogglePlacing) props.onTogglePlacing();
            }
            if (toolRef.current !== 'none') {
              if (props.onCancelTool) props.onCancelTool();
            }
          },
          onPointerLeave: function () {
            cursorRef.current = null;
            if (dragRef.current.mode === 'pan' || dragRef.current.mode === 'building') {
              dragRef.current = { mode: 'none', id: null, grabX: 0, grabY: 0, moved: 0, lastX: 0, lastY: 0, button: 0 };
            }
            dirtyRef.current = true;
          },
        }),
        pendingDeconstruct.length > 0 && props.onDeconstruct ? h('div', { style: styles.toolConfirmRow },
          h('button', {
            style: [styles.toolConfirmBtn, styles.toolConfirmGo],
            onClick: function () {
              if (props.onDeconstruct) props.onDeconstruct(pendingDeconstruct.slice());
              pendingRef.current = [];
              setPendingDeconstruct([]);
              dirtyRef.current = true;
            },
          }, '✓ 拆除 ' + pendingDeconstruct.length),
          h('button', {
            style: styles.toolConfirmBtn,
            onClick: function () {
              pendingRef.current = [];
              setPendingDeconstruct([]);
              dirtyRef.current = true;
            },
          }, '✕'),
        ) : null,
        props.children || null,
        drawError ? h('div', { style: styles.errorCard }, '渲染出错（已隔离）：' + drawError) : null,
      );
    }
export { CanvasView };

