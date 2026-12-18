// info IdeToolWorkerClient 单元测试专用 mock：模拟 IDE Bun worker 的握手/应答/流式/崩溃行为
// info 纯 EventEmitter 实现 IdeToolWorkerProcess 最小行为面，不启动真实进程

import { EventEmitter } from 'node:events';

import type { IdeToolSpawnImpl, IdeToolWorkerProcess } from '../../clientTypes';
import { encodeOmpFrame, type IdeToolRpcErrorCode } from '../../protocol';

/** mock worker 句柄（测试驱动下行帧并观测上行帧） */
export interface MockOmpWorker {
  /** 伪造子进程（spawnImpl 返回值） */
  readonly child: IdeToolWorkerProcess;
  /** 发送 ready 握手帧 */
  emitReady(ideToolVersion?: string): void;
  /** 发送成功应答帧 */
  emitOk(id: number, result: unknown): void;
  /** 发送错误应答帧 */
  emitError(id: number, code: IdeToolRpcErrorCode, message: string, recoverable: boolean): void;
  /** 发送流式增量帧 */
  emitUpdate(id: number, partial: unknown): void;
  /** 发送内核 LSP 管理应答帧 */
  emitLspManageResult(id: number, ok: boolean, result?: unknown, error?: string): void;
  /** 发送内核 LSP 事件帧 */
  emitLspEvent(event: 'deferred-diagnostics' | 'startup', payload: unknown): void;
  /** 发送任意原始 stdout 文本（含损坏行） */
  emitRaw(text: string): void;
  /** 发送一行编码后的 stdout 帧（反向帧等语义化写入入口） */
  emitLine(text: string): void;
  /** 发送 stderr 输出 */
  emitStderr(text: string): void;
  /** 触发进程退出事件 */
  emitExit(code: number | null): void;
  /** 收集的全部 stdin 写入（编码帧字符串） */
  readonly writes: string[];
  /** 解析后的上行帧列表 */
  frames(): unknown[];
  /** 收到 call/dispose 帧自动回 ok（LRU 批量用例） */
  autoReply: boolean;
  /** 子进程是否已被 kill */
  isKilled(): boolean;
}

/** 创建 mock worker 与配套 spawnImpl */
export function createMockOmpWorker(): { worker: MockOmpWorker; spawnImpl: IdeToolSpawnImpl } {
  // info 生命周期事件总线（exit/error）
  const lifecycle = new EventEmitter();
  // info stdout/stderr 数据总线
  const stdout = new EventEmitter();
  const stderr = new EventEmitter();
  // info stdin 写入收集器
  const writes: string[] = [];
  // info mock 内部状态（autoReply 开关 / kill 标记）
  const state = { autoReply: false, killed: false };

  /** 向 stdout 推一行文本 */
  const emitLine = (text: string): void => {
    stdout.emit('data', text);
  };

  /** 解析上行帧并执行 autoReply（call/dispose 自动回 ok） */
  const handleUpstream = (chunk: string): void => {
    for (const line of chunk.split('\n')) {
      if (line.trim() === '') continue;
      let frame: { op?: string; id?: number };
      try {
        frame = JSON.parse(line) as { op?: string; id?: number };
      } catch {
        continue;
      }
      if (state.autoReply && typeof frame.id === 'number' && (frame.op === 'call' || frame.op === 'dispose' || frame.op === 'lsp-manage')) {
        // info 异步回包，模拟真实执行延迟
        setTimeout(() => emitLine(encodeOmpFrame({ type: 'ok', id: frame.id as number, result: { auto: true } })), 0);
      }
    }
  };

  const child: IdeToolWorkerProcess = {
    stdout: {
      on: (event, listener) => {
        stdout.on(event, listener);
      },
    },
    stderr: {
      on: (event, listener) => {
        stderr.on(event, listener);
      },
    },
    stdin: {
      write: (chunk) => {
        writes.push(chunk);
        handleUpstream(chunk);
      },
    },
    kill: () => {
      state.killed = true;
      return true;
    },
    on: (event, listener) => {
      lifecycle.on(event, listener);
      return child;
    },
  };

  const worker: MockOmpWorker = {
    child,
    emitReady: (ideToolVersion = 'test-IDE') => {
      emitLine(encodeOmpFrame({ type: 'ready', ideToolVersion, tools: ['read', 'write', 'edit', 'grep', 'glob'] }));
    },
    emitOk: (id, result) => {
      emitLine(encodeOmpFrame({ type: 'ok', id, result }));
    },
    emitError: (id, code, message, recoverable) => {
      emitLine(encodeOmpFrame({ type: 'error', id, code, message, recoverable }));
    },
    emitUpdate: (id, partial) => {
      emitLine(encodeOmpFrame({ type: 'update', id, partial }));
    },
    emitLspManageResult: (id, ok, result, error) => {
      emitLine(encodeOmpFrame({ type: 'lsp-manage-result', id, ok, ...(result !== undefined ? { result } : {}), ...(error !== undefined ? { error } : {}) }));
    },
    emitLspEvent: (event, payload) => {
      emitLine(encodeOmpFrame({ type: 'lsp-event', event, payload }));
    },
    emitRaw: emitLine,
  emitLine,
    emitStderr: (text) => {
      stderr.emit('data', text);
    },
    emitExit: (code) => {
      lifecycle.emit('exit', code, null);
    },
    writes,
    frames: () =>
      writes
        .flatMap((written) => written.split('\n'))
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as unknown),
    get autoReply() {
      return state.autoReply;
    },
    set autoReply(value) {
      state.autoReply = value;
    },
    isKilled: () => state.killed,
  };

  const spawnImpl: IdeToolSpawnImpl = () => child;

  return { worker, spawnImpl };
}
