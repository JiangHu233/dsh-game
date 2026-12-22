/**
 * 生命周期：disposer 收集 + 定时器托管。
 * V7.1 的隐患修复（🟡）：所有 setTimeout 纳入托管，dispose 时统一清除
 * （原 index.js 的 boot 重试定时器 L456 与首跑定时器 L336 只靠 disposed 旗标兜底）。
 */
import type { Disposer } from './types/dsh';

export class Lifecycle {
  private disposed = false;
  private readonly disposers: Disposer[] = [];
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  get isDisposed(): boolean {
    return this.disposed;
  }

  add(disposer: Disposer): void {
    if (this.disposed) {
      try { disposer(); } catch { /* ignore */ }
      return;
    }
    this.disposers.push(disposer);
  }

  /** setTimeout 托管：dispose 时清除；回调在 dispose 后不执行。 */
  setTimeout(fn: () => void, ms: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (this.disposed) return;
      fn();
    }, ms);
    this.timers.add(timer);
  }

  setInterval(fn: () => void, ms: number): void {
    const timer = setInterval(() => {
      if (this.disposed) return;
      fn();
    }, ms);
    this.add(() => clearInterval(timer));
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers) {
      try { clearTimeout(timer); } catch { /* ignore */ }
    }
    this.timers.clear();
    for (const d of this.disposers) {
      try { d(); } catch { /* ignore */ }
    }
    this.disposers.length = 0;
  }
}
