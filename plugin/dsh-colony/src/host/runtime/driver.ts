/**
 * 殖民地自动化运行时（Host 常驻）：扫描周期驱动 + 动作执行器 + 运行态持久化。
 *
 * 页面关闭仍生效（用户拍板）。执行方唯一：信号触发的一切动作归 Host；
 * 页面手动按钮改调 /api/colony/{activate,probe,reset}。
 *
 * 驱动面（docs/04-dsh-research.md §四实勘）：
 *  - agent/status 事件（运行状态迁移）
 *  - sessionProjections.onChanged / onEventChanged（待决问题等投影变化）
 *  - approval/request waterfall 观察者（待审批开/关）
 *  - 0.5s 基础时钟兜底（延时到期、探测回填、边沿器件）
 *  - 5s 文件传感器轮询（workspaceFiles 指纹）
 *
 * 运行态持久化：bucket._runtime（Host 专用键；页面 POST 被剥离、Host 落盘合并）。
 * 会话绑定（boundSessionId）也由 Host 写（activate 创建后回填）——单一写者。
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Domain, HostContext, SessionListItem } from '../types/dsh';
import { Lifecycle } from '../lifecycle';
import { logInfo, logWarn, errorMessage } from '../log';
import { RUNTIME_KEY } from '../storage/schema';
import type { StoredBucket } from '../storage/schema';
import { scan } from '../../shared/signals/evaluator';
import { emptyRuntimeState, type RuntimeAction, type RuntimeState, type ScanInputs, type SessionView } from '../../shared/signals/types';
import { resolveObservedSessionId } from '../../shared/status';
import { connectedModelSpec, parseModelSpec, placedPromptText } from '../../shared/content';
import type { PlacedBuilding } from '../../shared/bucket';
import type { Wire } from '../../shared/definitions/wires';
import { SPAWN_PROMPT } from '../prompts';

const BASE_CLOCK_MS = 500;
const SENSOR_POLL_MS = 5000;
const RUNTIME_FLUSH_MS = 800;
const SCAN_DEBOUNCE_MS = 50;

interface Bundle {
  placedById: Record<string, PlacedBuilding>;
  wires: Wire[];
}

interface TurnWatchState {
  lastEnd: { turn: number; kind: string } | null;
}

const turnWatchSchema = z.object({
  lastEnd: z.object({ turn: z.number(), kind: z.string() }).nullable().default(null),
});

const turnWatchDefinition = {
  key: 'colonyTurnWatch',
  stateVersion: 1,
  stateSchema: turnWatchSchema,
  init: (): TurnWatchState => ({ lastEnd: null }),
  apply: (state: TurnWatchState, event: { type?: string; data?: Record<string, unknown> }): TurnWatchState => {
    if (event.type !== 'turn/end') return state;
    const data = event.data || {};
    const reason = (data.reason || {}) as { kind?: unknown };
    const kind = typeof reason.kind === 'string' ? reason.kind : 'completed';
    const turn = typeof data.turn === 'number' ? data.turn : 0;
    return { lastEnd: { turn, kind } };
  },
};

/** 可选增强服务（运行时探测，不进 inject —— 缺失自动降级，不致命）。 */
export interface OptionalServices {
  sessionProjections?: HostContext['sessionProjections'] | null;
  llm?: HostContext['llm'] | null;
  workspaceFiles?: HostContext['workspaceFiles'] | null;
  sessions?: HostContext['sessions'] | null;
}

export interface DriverDeps {
  ctx: HostContext;
  lifecycle: Lifecycle;
  getDomain: () => Domain | null;
  loadAllBuckets: () => Promise<Record<string, StoredBucket>>;
  /** 合并持久化：重读 bucket → 改字段 → parse → put（不整桶覆盖页面并发写） */
  patchBucket: (wsKey: string, patch: (bucket: StoredBucket) => StoredBucket) => Promise<void>;
  optional: OptionalServices;
}

export class AutomationRuntime {
  private readonly states = new Map<string, RuntimeState>();
  private readonly pendingApprovals = new Map<string, Set<string>>();
  private readonly probeResults = new Map<string, { result: '可用' | '不可用'; at: number }>();
  private readonly sensorFingerprints = new Map<string, string>();
  private readonly fileChanged = new Map<string, true>();
  private readonly dirtyRuntime = new Set<string>();
  private readonly recentHints: string[] = [];
  /** 最近一次扫描的脉冲线（页面行进动画用，key=wsKey） */
  private readonly lastPulses = new Map<string, string[]>();
  private scanning = false;
  private scanQueued = false;
  private started = false;
  private turnWatchFailedLogged = false;
  private turnWatchHandle: { stateOf?: (s: unknown) => TurnWatchState } | null = null;

  constructor(private readonly deps: DriverDeps) {}

  /* ---------- 生命周期 ---------- */

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const { lifecycle, ctx, optional: opt } = this.deps;

    // 从存档种子运行态
    try {
      const buckets = await this.deps.loadAllBuckets();
      for (const [key, bucket] of Object.entries(buckets)) {
        const rt = (bucket as unknown as Record<string, unknown>)[RUNTIME_KEY] as RuntimeState | undefined;
        if (rt && typeof rt === 'object') {
          this.states.set(key, { ...emptyRuntimeState(), ...rt });
        }
      }
    } catch (error) {
      logWarn('runtime: 首次读取存档失败（以空运行态启动）', errorMessage(error));
    }

    // 事件驱动
    try {
      this.deps.lifecycle.add(ctx.on('agent/status', () => this.scheduleScan()));
    } catch (error) {
      logWarn('runtime: agent/status 订阅失败', errorMessage(error));
    }
    const proj = opt.sessionProjections;
    if (proj) {
      try {
        lifecycle.add(proj.onChanged(() => this.scheduleScan()));
      } catch (error) {
        logWarn('runtime: projections.onChanged 订阅失败', errorMessage(error));
      }
    } else {
      logWarn('runtime: sessionProjections 未挂载，待决策状态不可见');
    }
    this.wireApprovalWatcher();
    this.registerTurnWatch();

    // 传感器轮询 + 基础时钟
    lifecycle.setInterval(() => { void this.pollSensors(); }, SENSOR_POLL_MS);
    lifecycle.setInterval(() => this.scheduleScan(), BASE_CLOCK_MS);

    // 首次扫描
    this.scheduleScan();
    logInfo('automation runtime started');
  }

  /** approval/request waterfall 观察者：只记录，不改判（next() 原样透传）。 */
  private wireApprovalWatcher(): void {
    const { ctx, lifecycle } = this.deps;
    try {
      lifecycle.add(
        ctx.on('approval/request', async (req: { agent?: { id?: string }; callId?: string }, next: () => Promise<unknown>) => {
          const sessionId = String((req && req.agent && req.agent.id) || '');
          if (sessionId) {
            const set = this.pendingApprovals.get(sessionId) || new Set<string>();
            set.add(String(req.callId || 'pending'));
            this.pendingApprovals.set(sessionId, set);
            this.scheduleScan();
          }
          try {
            return await next();
          } finally {
            if (sessionId) {
              const set = this.pendingApprovals.get(sessionId);
              if (set) {
                set.delete(String((req && req.callId) || 'pending'));
                if (!set.size) this.pendingApprovals.delete(sessionId);
              }
              this.scheduleScan();
            }
          }
        }),
      );
    } catch (error) {
      logWarn('runtime: approval/request 观察者注册失败（待审批分量不可见）', errorMessage(error));
    }
  }

  /** 自注册 turn 投影：完成/失败沿的 Host 侧事实源。 */
  private registerTurnWatch(): void {
    const proj = this.deps.optional.sessionProjections;
    if (!proj) return;
    try {
      void proj
        .register(turnWatchDefinition)
        .then((handle) => {
          this.turnWatchHandle = handle as { stateOf?: (s: unknown) => TurnWatchState };
          logInfo('turn watch projection registered');
        })
        .catch((error: unknown) => {
          if (!this.turnWatchFailedLogged) {
            this.turnWatchFailedLogged = true;
            logWarn('runtime: turn watch 投影注册失败（失败沿不可见）', errorMessage(error));
          }
        });
    } catch (error) {
      logWarn('runtime: turn watch 投影注册异常', errorMessage(error));
    }
  }

  /* ---------- 手动操作（页面按钮走这里，单一执行方） ---------- */

  async manualActivate(wsKey: string, buildingId: string): Promise<{ ok: boolean; hint?: string }> {
    const bucket = await this.bucketOf(wsKey);
    if (!bucket) return { ok: false, hint: '存档不存在' };
    const raw = (bucket.placed || []).find((b) => b && b.id === buildingId);
    if (!raw) return { ok: false, hint: '建筑不存在' };
    // 手动启动语义只属于会话建筑（其他器件没有「启动」概念）
    if (raw.typeId !== 'session.building') {
      return { ok: false, hint: '只有会话建筑支持手动启动（该器件由信号自动驱动）' };
    }
    const ctxBundle = await this.bundleOf(wsKey, bucket);
    await this.executeActivate(wsKey, ctxBundle, raw, true);
    return { ok: true };
  }

  async manualProbe(wsKey: string, buildingId: string): Promise<{ ok: boolean; hint?: string }> {
    const bucket = await this.bucketOf(wsKey);
    if (!bucket) return { ok: false, hint: '存档不存在' };
    const raw = (bucket.placed || []).find((b) => b && b.id === buildingId);
    if (!raw || raw.typeId !== 'probe.model') return { ok: false, hint: '探测建筑不存在' };
    await this.startProbe(wsKey, bucket, raw);
    return { ok: true };
  }

  async manualReset(wsKey: string, buildingId: string): Promise<{ ok: boolean }> {
    const state = this.states.get(wsKey);
    if (state && state.exhausted[buildingId]) {
      delete state.exhausted[buildingId];
      this.markRuntimeDirty(wsKey);
      this.scheduleScan();
    }
    return { ok: true };
  }

  /* ---------- /api/colony/runtime ---------- */

  snapshot(): { runtime: Record<string, RuntimeState>; pulseListByWs: Record<string, string[]>; hints: string[] } {
    const runtime: Record<string, RuntimeState> = {};
    for (const [key, state] of this.states) runtime[key] = state;
    const pulseListByWs: Record<string, string[]> = {};
    for (const [key, ids] of this.lastPulses) pulseListByWs[key] = ids;
    return { runtime, pulseListByWs, hints: [...this.recentHints] };
  }

  getRuntime(wsKey: string): unknown {
    return this.states.get(wsKey);
  }

  /* ---------- 扫描驱动 ---------- */

  private scheduleScan(): void {
    if (this.scanQueued || this.scanning) {
      this.scanQueued = true;
      return;
    }
    this.scanQueued = true;
    this.deps.lifecycle.setTimeout(() => {
      this.scanQueued = false;
      void this.runScan();
    }, SCAN_DEBOUNCE_MS);
  }

  private async runScan(): Promise<void> {
    if (this.scanning) {
      this.scanQueued = true;
      return;
    }
    this.scanning = true;
    try {
      const buckets = await this.deps.loadAllBuckets();
      const sessionViews = await this.buildSessionViews(buckets);
      const now = Date.now();

      for (const [wsKey, bucket] of Object.entries(buckets)) {
        const wires = (bucket.wires || []) as Wire[];
        const hasSignal = wires.some((w) => w && w.kind === 'signal');
        const hasPendingDelay = this.states.get(wsKey) && Object.keys(this.states.get(wsKey)!.delayUntil).length > 0;
        if (!hasSignal && !hasPendingDelay) continue;
        const prev = this.states.get(wsKey) || emptyRuntimeState();
        const inputs: ScanInputs = {
          now,
          sessions: sessionViews,
          fileChanged: Object.fromEntries([...this.fileChanged].map(([k]) => [k, true as const])),
          probeResults: Object.fromEntries(this.probeResults),
        };
        let out;
        try {
          out = scan(bucket.placed || [], wires, prev, inputs);
        } catch (error) {
          logWarn('runtime: scan failed', errorMessage(error));
          continue;
        }
        this.states.set(wsKey, out.state);
        this.lastPulses.set(wsKey, out.pulses.map((p) => p.wireId));
        if (out.hints.length) {
          for (const hint of out.hints) this.pushHint(hint);
        }
        if (out.actions.length) {
          const ctxBundle = await this.bundleOf(wsKey, bucket);
          for (const action of out.actions) {
            try {
              await this.executeAction(wsKey, ctxBundle, action);
            } catch (error) {
              logWarn('runtime: action failed', action.type, errorMessage(error));
            }
          }
        }
        this.markRuntimeDirty(wsKey);
      }
      this.fileChanged.clear();
    } finally {
      this.scanning = false;
      if (this.scanQueued) {
        this.scanQueued = false;
        this.scheduleScan();
      }
    }
  }

  private pushHint(hint: string): void {
    this.recentHints.push(hint);
    if (this.recentHints.length > 20) this.recentHints.shift();
    logInfo(hint);
  }

  /* ---------- 输入构建 ---------- */

  private async buildSessionViews(buckets: Record<string, StoredBucket>): Promise<Record<string, SessionView>> {
    const views: Record<string, SessionView> = {};
    const ids = new Set<string>();
    for (const bucket of Object.values(buckets)) {
      const placedById: Record<string, PlacedBuilding> = {};
      for (const p of bucket.placed || []) placedById[p.id] = p;
      const wires = (bucket.wires || []) as Wire[];
      for (const p of bucket.placed || []) {
        if (p.boundSessionId) ids.add(p.boundSessionId);
        if (p.typeId === 'sensor.session') {
          const observed = resolveObservedSessionId(p, wires, placedById);
          if (observed) ids.add(observed);
        }
      }
    }
    if (!ids.size) return views;

    let items: SessionListItem[] = [];
    try {
      const page = await this.deps.ctx.sessionController?.list({});
      items = (page && page.items) || [];
    } catch { items = []; }
    const byId = new Map<string, SessionListItem>();
    for (const s of items) {
      const id = String(s.sessionId || s.id || '');
      if (id) byId.set(id, s);
    }

    for (const id of ids) {
      const item = byId.get(id);
      const running = Boolean(item && item.running);
      let pending = this.pendingApprovals.get(id)?.size ? true : false;
      try {
        const live = this.deps.optional.sessions?.get(id);
        const proj = this.deps.optional.sessionProjections?.getProjections(live, ['userQuestions']);
        const uq = proj?.values?.userQuestions as { active?: unknown[] } | undefined;
        if (uq && Array.isArray(uq.active) && uq.active.length > 0) pending = true;
      } catch { /* 投影不可读时按无待决 */ }
      views[id] = { id, running, pendingInteraction: pending, failed: this.isFailedSession(id) };
    }
    return views;
  }

  /** 失败口径：自注册 turn 投影的 lastEnd.kind === 'error'（不可用时恒 false）。 */
  private isFailedSession(sessionId: string): boolean {
    try {
      if (!this.turnWatchHandle || !this.turnWatchHandle.stateOf) return false;
      const live = this.deps.optional.sessions?.get(sessionId);
      const state = this.turnWatchHandle.stateOf(live);
      return Boolean(state && state.lastEnd && state.lastEnd.kind === 'error');
    } catch {
      return false;
    }
  }

  /* ---------- 传感器轮询 ---------- */

  private async pollSensors(): Promise<void> {
    const wf = this.deps.optional.workspaceFiles;
    if (!wf || !wf.list) return;
    let buckets: Record<string, StoredBucket>;
    try {
      buckets = await this.deps.loadAllBuckets();
    } catch {
      return;
    }
    for (const bucket of Object.values(buckets)) {
      const placedById: Record<string, PlacedBuilding> = {};
      for (const p of bucket.placed || []) placedById[p.id] = p;
      const wires = (bucket.wires || []) as Wire[];
      for (const sensor of bucket.placed || []) {
        if (sensor.typeId !== 'sensor.file') continue;
        const scopeId = resolveObservedSessionId(sensor, wires, placedById);
        if (!scopeId) continue;
        const watchPath = String((sensor.config || {} as Record<string, unknown>).watchPath || '');
        try {
          const listing = await wf.list(scopeId, watchPath, undefined);
          const res = (listing && typeof listing === 'object' ? listing : null) as
            { entries?: unknown[]; items?: unknown[]; files?: unknown[] } | null;
          const entries = res && (res.entries || res.items || res.files);
          if (!Array.isArray(entries)) continue;
          const fp = entries
            .map((e) => {
              const entry = (e || {}) as { name?: string; mtimeMs?: number; mtime?: number; size?: number };
              return (entry.name || '') + ':' + String(entry.mtimeMs || entry.mtime || 0) + ':' + String(entry.size || 0);
            })
            .sort()
            .join('|');
          const prev = this.sensorFingerprints.get(sensor.id);
          this.sensorFingerprints.set(sensor.id, fp);
          if (prev !== undefined && prev !== fp) {
            this.fileChanged.set(sensor.id, true);
            this.scheduleScan();
          }
        } catch { /* 传感器失败静默重试 */ }
      }
    }
  }

  /* ---------- 动作执行器 ---------- */

  private async bundleOf(_wsKey: string, bucket: StoredBucket): Promise<Bundle> {
    const placedById: Record<string, PlacedBuilding> = {};
    for (const p of bucket.placed || []) placedById[p.id] = p;
    return { placedById, wires: (bucket.wires || []) as Wire[] };
  }

  private async bucketOf(wsKey: string): Promise<StoredBucket | null> {
    const buckets = await this.deps.loadAllBuckets();
    return buckets[wsKey] || null;
  }

  private async executeAction(wsKey: string, bundle: Bundle, action: RuntimeAction): Promise<void> {
    switch (action.type) {
      case 'activate':
        await this.executeActivate(wsKey, bundle, bundle.placedById[action.buildingId], false);
        break;
      case 'prompt':
        await this.sendPrompt(action.sessionId, action.text, action.modelSpec || null);
        break;
      case 'selectModel':
        await this.deps.ctx.sessionController?.selectModel({
          sessionId: action.sessionId,
          provider: action.provider,
          model: action.model,
        });
        break;
      case 'cancel':
        await this.deps.ctx.sessionController?.cancel({ sessionId: action.sessionId });
        break;
      case 'probe': {
        const bucket = await this.bucketOf(wsKey);
        const raw = bucket && (bucket.placed || []).find((b) => b.id === action.buildingId);
        if (bucket && raw) await this.startProbe(wsKey, bucket, raw);
        break;
      }
      case 'requestSpawn': {
        // 槽位模板提示词（槽位的 prompt 覆盖或默认话术，V7.1 同）
        const bucket = await this.bucketOf(wsKey);
        const slot = bucket && (bucket.placed || []).find((b) => b.id === action.slotId);
        const cfg = ((slot && slot.config) || {}) as { prompt?: string };
        const text = cfg.prompt
          ? '〔子代理槽】请按以下模板派生一个子代理执行任务：' + cfg.prompt
          : SPAWN_PROMPT;
        await this.sendPrompt(action.parentSessionId, text, null);
        break;
      }
    }
  }

  /** 激活（V7.1 activatePlaced/startPlacedSession 语义）：已认领 → 重发；未认领 → 创建并认领。 */
  private async executeActivate(
    wsKey: string,
    bundle: Bundle,
    raw: PlacedBuilding | undefined,
    manual: boolean,
  ): Promise<void> {
    if (!raw) return;
    const cfg = (raw.config || {}) as { model?: string; preset?: string };
    const text = placedPromptText({ wires: bundle.wires, placedById: bundle.placedById }, raw);
    const modelSpec =
      // 连线优先（统一规则）：模型线 > 建筑自身配置
      connectedModelSpec({ wires: bundle.wires, placedById: bundle.placedById }, raw.id) || parseModelSpec(cfg.model);

    if (raw.boundSessionId) {
      // 已认领 → 向同一会话重发 prompt（多次性复用，绝不另开新会话）
      if (!text) {
        this.pushHint('未配置输入提示词');
        return;
      }
      await this.sendPrompt(raw.boundSessionId, text, modelSpec);
      return;
    }
    // 未认领 → 创建真实会话并认领（复用空白会话，三种创建方式逐个尝试）
    const sessionId = await this.createSessionFor(raw, cfg, wsKey, manual);
    if (!sessionId) return;
    await this.deps.patchBucket(wsKey, (bucket) => ({
      ...bucket,
      placed: (bucket.placed || []).map((b) => (b.id === raw.id ? { ...b, boundSessionId: sessionId } : b)),
    }));
    if (text) await this.sendPrompt(sessionId, text, modelSpec);
    else this.pushHint('会话已创建，本建筑已认领');
  }

  private async createSessionFor(
    raw: PlacedBuilding,
    cfg: { model?: string; preset?: string },
    wsKey: string,
    manual: boolean,
  ): Promise<string | null> {
    void manual;
    const sc = this.deps.ctx.sessionController;
    if (!sc) {
      this.pushHint('创建失败：sessionController 不可用');
      return null;
    }
    const ws = await this.workspaceOf(wsKey);
    const blankId = await this.findReusableBlank(ws ? ws.path : undefined);
    const baseAttempt: Record<string, unknown> = { agentPreset: cfg.preset || undefined };
    if (blankId) baseAttempt.sessionId = blankId;
    const attempts: Record<string, unknown>[] = [];
    if (ws && ws.id) attempts.push({ workspaceId: ws.id, ...baseAttempt });
    if (ws && ws.path) attempts.push({ cwd: ws.path, ...baseAttempt });
    if (!attempts.length) attempts.push(baseAttempt);

    let lastError: unknown = null;
    for (const attempt of attempts) {
      try {
        const sessionId = await sc.create(attempt);
        return String(sessionId);
      } catch (error) {
        lastError = error;
      }
    }
    this.pushHint('创建失败：' + errorMessage(lastError));
    return null;
  }

  /** 工作区解析：存档键 = workspaceKey(ws.id || ws.workspaceId)；合成键（ws-*）无工作区身份。 */
  private workspaceOf(wsKey: string): { id?: string; path?: string } | null {
    if (wsKey.startsWith('ws-')) return null;
    return { id: wsKey };
  }

  private async findReusableBlank(cwd?: string): Promise<string | null> {
    try {
      const page = await this.deps.ctx.sessionController?.list({});
      const items = (page && page.items) || [];
      for (const s of items) {
        if (!s.blank || s.archived) continue;
        if (cwd && s.cwd && s.cwd !== cwd && !s.cwd.startsWith(cwd)) continue;
        return String(s.sessionId || s.id);
      }
    } catch { /* ignore */ }
    return null;
  }

  private async sendPrompt(
    sessionId: string,
    text: string,
    modelSpec: { provider: string; model: string } | null,
  ): Promise<void> {
    const sc = this.deps.ctx.sessionController;
    if (!sc) {
      this.pushHint('消息通道不可用（sessionController 未挂载）');
      return;
    }
    if (modelSpec) {
      try {
        await sc.selectModel({ sessionId, provider: modelSpec.provider, model: modelSpec.model });
      } catch (error) {
        this.pushHint('模型选择失败（继续默认模型）：' + errorMessage(error));
      }
    }
    try {
      const res = await sc.prompt({
        requestId: randomUUID(),
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text }],
        clientTimeZone: Intl.DateTimeFormat ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
      });
      if (res && res.accepted === false) this.pushHint('消息未被接受');
    } catch (error) {
      this.pushHint('发送失败：' + errorMessage(error));
    }
  }

  /** 🛰 探测：模型线来源 → isModelInCatalog 判活 → 结果回填（下一扫描消费）。 */
  private async startProbe(_wsKey: string, bucket: StoredBucket, raw: PlacedBuilding): Promise<void> {
    const placedById: Record<string, PlacedBuilding> = {};
    for (const p of bucket.placed || []) placedById[p.id] = p;
    const wires = (bucket.wires || []) as Wire[];
    const modelWire = wires.find((w) => w.kind === 'model' && w.to === raw.id);
    const src = modelWire ? placedById[modelWire.from] : null;
    const modelStr = String(((src && src.config) || {} as Record<string, unknown>).model || '');
    if (!modelStr) {
      this.pushHint('🛰 未接入模型建筑，或模型建筑未配置模型');
      return;
    }
    const spec = parseModelSpec(modelStr);
    if (!spec) {
      this.pushHint('🛰 模型标识缺少 provider 前缀：' + modelStr);
      return;
    }
    if (this.probeResults.get(raw.id)) {
      this.probeResults.delete(raw.id); // 允许重测同一建筑（at 变化驱动）
    }
    this.deps.optional.llm?.isModelInCatalog(spec.provider, spec.model).then((found) => {
      this.probeResults.set(raw.id, { result: found ? '可用' : '不可用', at: Date.now() });
      this.scheduleScan();
    }).catch((error: unknown) => {
      this.pushHint('🛰 探测失败：' + errorMessage(error));
    });
  }

  /* ---------- 运行态持久化 ---------- */

  private markRuntimeDirty(wsKey: string): void {
    if (this.dirtyRuntime.has(wsKey)) return;
    this.dirtyRuntime.add(wsKey);
    this.deps.lifecycle.setTimeout(() => {
      this.dirtyRuntime.delete(wsKey);
      void this.flushRuntime(wsKey);
    }, RUNTIME_FLUSH_MS);
  }

  private async flushRuntime(wsKey: string): Promise<void> {
    const state = this.states.get(wsKey);
    if (!state) return;
    const domain = this.deps.getDomain();
    if (!domain) return;
    try {
      await this.deps.patchBucket(wsKey, (bucket) => ({ ...bucket, [RUNTIME_KEY]: state }));
    } catch (error) {
      logWarn('runtime: 运行态落盘失败', errorMessage(error));
    }
  }
}
