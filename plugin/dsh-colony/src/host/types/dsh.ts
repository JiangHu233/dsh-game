/**
 * 宿主服务面的最小类型声明（按实际用法从 app.asar 实勘录得，
 * 证据见 docs/04-dsh-research.md §四）。只声明本插件消费到的成员。
 */

export type Disposer = () => void;

export interface Logger {
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  info(...args: unknown[]): void;
}

/* ---------- storageDomain ---------- */

export interface DomainTable {
  keys(): Iterable<string>;
  get(key: string): unknown;
  put(key: string, value: unknown): Promise<void> | void;
}

export interface Domain {
  table(name: string): DomainTable;
  close(): void;
}

export interface StorageDomainService {
  open(spec: unknown): Promise<Domain>;
}

/* ---------- webServer ---------- */

export interface HostRequest {
  method?: string;
  [Symbol.asyncIterator](): AsyncIterableIterator<unknown>;
}

export interface HostResponse {
  writeHead(code: number, headers?: Record<string, string>): unknown;
  end(body?: string): unknown;
}

export interface RouteDef {
  kind: 'exact';
  path: string;
  handler(req: HostRequest, res: HostResponse): Promise<void> | void;
}

export interface WebServerService {
  register(route: RouteDef): Disposer;
}

/* ---------- sessionController ---------- */

export interface SessionListItem {
  sessionId?: string;
  id?: string;
  running?: boolean;
  agentAvailable?: boolean;
  blank?: boolean;
  archived?: boolean;
  cwd?: string;
  parentSessionId?: string;
  updatedAt?: number;
  title?: string;
  origin?: string;
}

export interface SessionRecordPage {
  records?: { event?: { type?: string; data?: Record<string, unknown> } }[];
}

export interface SessionControllerService {
  list(request?: Record<string, unknown>, tag?: unknown): Promise<{ items?: SessionListItem[] } | undefined>;
  state(
    request: { sessionId: string },
    tag?: unknown,
  ): Promise<{ cursor?: number } | undefined>;
  events(
    request: { address: { kind: string; sessionId: string }; maxMessages?: number },
    tag?: unknown,
  ): Promise<SessionRecordPage | undefined>;
  create(request: Record<string, unknown>): Promise<string>;
  prompt(request: Record<string, unknown>): Promise<{ accepted?: boolean } | undefined>;
  cancel(request: { sessionId: string }): Promise<unknown>;
  selectModel(request: { sessionId: string; provider: string; model: string }): Promise<unknown>;
}

/* ---------- systemPrompt / agentPresets / persistence / changes ---------- */

export interface SystemPromptAssembleContext {
  session?: { header?: { id?: string } };
}

export interface SystemPromptService {
  section(section: {
    name: string;
    order: number;
    interpolate: boolean;
    text(assembleContext: SystemPromptAssembleContext): string;
  }): Disposer;
}

export interface AgentPresetsService {
  list(): Promise<{ id?: string; name?: string; description?: string; broken?: unknown }[]>;
}

export interface SessionPersistenceService {
  stat(
    sessionId: string,
    tag?: unknown,
  ): Promise<{ location?: { path?: string } } | undefined>;
}

export interface WorkspaceChangesService {
  summary(
    peerId: string,
    seq: number,
  ): Promise<{ files?: { path?: string; display?: string; name?: string }[] } | undefined>;
}

/* ---------- llm / sessionProjections / workspaceFiles ---------- */

export interface LlmService {
  isModelInCatalog(provider: string, model: string): Promise<boolean>;
}

export interface WorkspaceFilesService {
  list(scopeId: string, watchPath?: string, tag?: unknown): Promise<unknown>;
}

export interface ProjectionValueView {
  values?: Record<string, unknown>;
}

export interface SessionProjectionsService {
  /** live session 句柄（ctx.sessions.get(id)）→ 投影值 */
  getProjections(session: unknown, keys?: string[]): ProjectionValueView | undefined;
  onChanged(listener: (session: unknown, key: string) => void): Disposer;
  onEventChanged(listener: (session: unknown, changes: unknown, seq: number) => void): Disposer;
  register(definition: unknown): Promise<unknown>;
}

/** live session 句柄面（仅需存在性）。 */
export interface SessionsService {
  get(sessionId: string): unknown | undefined;
}

/* ---------- 事件（cordis Events，无需 inject） ---------- */

export interface AgentStatusPayload {
  agent: { id?: string };
  status: string;
}

export interface ApprovalRequestEvent {
  agent: { id?: string };
  toolName?: string;
  callId?: string;
  reason?: string;
}

export interface HostContext {
  storageDomain?: StorageDomainService;
  webServer?: WebServerService;
  sessionController?: SessionControllerService;
  systemPrompt?: SystemPromptService;
  agentPresets?: AgentPresetsService;
  sessionPersistence?: SessionPersistenceService;
  workspaceChanges?: WorkspaceChangesService;
  sessionProjections?: SessionProjectionsService;
  sessions?: SessionsService;
  llm?: LlmService;
  workspaceFiles?: WorkspaceFilesService;
  logger: Logger;
  /** cordis 事件订阅；waterfall 事件（approval/request）监听器带 next 参数。 */
  on(event: string, listener: (...args: any[]) => unknown): Disposer;
}
