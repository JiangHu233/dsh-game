/**
 * 页面服务句柄（V7.1 L16 模块级 state 原样移植）：apply 时写入，组件树读取。
 * 可变对象（非响应式）——与 V7.1 行为一致。
 */

export interface ClientState {
  services: string[];
  uiWorkspace: Record<string, unknown> | null;
  layout: Record<string, unknown> | null;
  t: ((key: string) => unknown) | null;
  remote: Record<string, any> | null;
  sessionsSvc: Record<string, unknown> | null;
  workspaces: Record<string, unknown> | null;
  providers: unknown[];
}

export const clientState: ClientState = {
  services: [],
  uiWorkspace: null,
  layout: null,
  t: null,
  remote: null,
  sessionsSvc: null,
  workspaces: null,
  providers: [],
};
