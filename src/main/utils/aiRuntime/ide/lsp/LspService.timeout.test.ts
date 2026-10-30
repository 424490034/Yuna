/**
 * LspService 超时分层测试 — warm 请求短超时（仅约束握手）、常规请求 30s 自愈
 *
 * mock 面：worker_threads（假 worker 回显请求）、electron、logger；
 * 真实 LspService 实例 + 真实 p-queue 串行语义。
 */
jest.mock('node:worker_threads', () => {
  /** 已创建的假 worker 实例（测试探查用） */
  const instances: Array<FakeWorker> = [];
  /** 模块级吞答标记：置位时所有 worker 的下一次 ok 应答被吞（模拟握手挂死） */
  const swallow = { nextOk: false };
  class FakeWorker {
    /** 消息监听器（LspService 注册） */
    listeners: Array<(msg: unknown) => void> = [];
    /** 已 postMessage 到 worker 的消息 */
    sent: Array<Record<string, unknown>> = [];
    constructor() {
      instances.push(this);
    }
    /** 模拟 worker 回消息给主进程 */
    emitMessage(msg: unknown): void {
      for (const l of this.listeners) l(msg);
    }
    on(event: string, cb: (msg: unknown) => void): void {
      if (event === 'message') this.listeners.push(cb);
    }
    postMessage(msg: Record<string, unknown>): void {
      this.sent.push(msg);
      // info 模块级吞答：swallow.nextOk 置位时吞掉本次 ok 应答（跨 worker 实例生效）
      if (swallow.nextOk) {
        swallow.nextOk = false;
        return;
      }
      if (msg.op === 'warm' || msg.op === 'change' || msg.op === 'close') {
        setImmediate(() => this.emitMessage({ type: 'result', id: msg.id, ok: true }));
      }
    }
    unref(): void {}
    terminate(): Promise<number> {
      return Promise.resolve(0);
    }
  }
  return { Worker: FakeWorker, __instances: instances, __swallow: swallow };
});

jest.mock('electron', () => ({
  app: { getAppPath: () => '/test-app' },
}));
jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { LSP_WARM_TIMEOUT_MS, LSP_REQUEST_TIMEOUT_MS } from './LspService';
import { lspService } from './LspService';

/** 取当前假 worker 实例（测试辅助） */
function fakeWorker(): {
  sent: Array<Record<string, unknown>>;
} {
  // info 从 mock 模块注册表中取最新假 worker 实例
  const mod = jest.requireMock('node:worker_threads') as { __instances: Array<Record<string, unknown>> };
  const inst = mod.__instances[mod.__instances.length - 1];
  if (!inst) throw new Error('worker not created');
  return inst as { sent: Array<Record<string, unknown>> };
}

/** 取 lspWorkerSource 源码字符串（测试辅助） */
function workerSource(): string {
  // info 弱断言需读取 worker 源码字符串常量
  const src = jest.requireActual('./lspWorkerSource') as { lspWorkerSource: string };
  return src.lspWorkerSource;
}

describe('LspService 请求超时分层', () => {
  it('常量导出：warm 握手超时短于常规请求超时', () => {
    expect(LSP_WARM_TIMEOUT_MS).toBe(5000);
    expect(LSP_REQUEST_TIMEOUT_MS).toBe(30000);
    expect(LSP_WARM_TIMEOUT_MS).toBeLessThan(LSP_REQUEST_TIMEOUT_MS);
  });

  it('warm 请求按 5s 超时入队并正常应答', async () => {
    await lspService.warm('/ws-timeout-test');
    // info worker 已收到 warm 请求且主进程未超时
    const w = fakeWorker();
    expect(w.sent.some((m) => m.op === 'warm')).toBe(true);
    await lspService.terminate();
  });

  it('worker 无应答时常规请求 30s 超时自愈（fake worker 不回显 diagnostics）', async () => {
    jest.useFakeTimers();
    const p = lspService.diagnostics('/ws-timeout-test', 'src/a.ts');
    // info 队列微任务排空让请求真正入队（setTimeout 定时器已挂上）
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(LSP_REQUEST_TIMEOUT_MS + 1);
    await expect(p).rejects.toThrow('lsp request timeout: diagnostics');
    // info 排空超时回调内 terminate 的异步链，避免泄漏到下一用例
    await Promise.resolve();
    await Promise.resolve();
    // info fake microtask 队列排空：p-queue 任务收尾走 queueMicrotask(#next)，
    // info useRealTimers 会丢弃 fake 队列中未执行的 microtask——不排空会让 #pending 永卡 1
    jest.runAllTicks();
    jest.useRealTimers();
    // info 宏任务级排空：确保 p-queue 内部微任务链完成（否则残留 pending 卡住后续用例）
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    // info 超时回调内部已 terminate worker，清理残留
    await lspService.terminate();
  });

  it('worker 无应答时 warm 握手按 5s 超时（快于常规请求，不阻塞预热感知）', async () => {
    // info 置位模块级吞答标记：任何 worker 的下一次 ok 应答被吞，模拟握手挂死
    const mod = jest.requireMock('node:worker_threads') as unknown as { __swallow: { nextOk: boolean } };
    mod.__swallow.nextOk = true;

    // info 真实定时器走完整 5s 握手超时：warm 内部 catch 并 settle 失败（不向上抛）
    await lspService.warm('/ws-warm-hang');
    // info 握手超时 → warmTracker settle 失败，预热状态非 warming
    expect(lspService.isWarming('/ws-warm-hang')).toBe(false);
    // info 超时回调内部已 terminate worker，清理残留
    await lspService.terminate();
  }, 12000);
});

describe('lspWorkerSource warm 立即应答弱断言', () => {
  it('warm 分支先应答后构建 program（源码含先 postMessage result 再 getProgram 的顺序标记）', () => {
    const src = workerSource();
    const warmIdx = src.indexOf("op === 'warm'");
    const answerIdx = src.indexOf("type: 'result', id, ok: true", warmIdx);
    const buildIdx = src.indexOf('getProgram()', warmIdx);
    expect(warmIdx).toBeGreaterThanOrEqual(0);
    expect(answerIdx).toBeGreaterThan(warmIdx);
    expect(buildIdx).toBeGreaterThan(answerIdx);
  });

  it('per-file version：getScriptVersion 走条目版本而非全局序列（源码含版本回落标记）', () => {
    const src = workerSource();
    // info 全局序列直返形态已被移除（String(versionSeq) 直出会让全文件版本失效）
    expect(src).not.toMatch(/return String\(versionSeq\)/);
    expect(src).toContain('UNSNAPSHOT_VERSION_FALLBACK');
  });
});
