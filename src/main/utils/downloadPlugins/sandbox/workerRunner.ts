import { Worker } from 'node:worker_threads';
import { SANDBOX_BOOTSTRAP_SOURCE } from './bootstrapSource';
import {
  MAX_SANDBOX_BRIDGE_BYTES,
  SANDBOX_BRIDGE_HEADER_BYTES,
} from './sandboxTypes';
import type { SandboxHostCall } from './sandboxTypes';
import type { QuickJsSandboxAssets } from './wasmAssets';
import { SANDBOX_WORKER_SOURCE } from './workerSource';

/** 工作线程超时宽限（毫秒） */
const WORKER_GRACE_MS = 5000;

/** 沙箱工作线程参数 */
export interface SandboxWorkerOptions {
  /** QuickJS 资源 */
  assets: QuickJsSandboxAssets;
  /** 脚本源码 */
  scriptSource: string;
  /** 钩子名称 */
  hookName: string;
  /** 命令标识 */
  commandId?: string;
  /** 上下文 JSON */
  contextJson: string;
  /** 执行超时 */
  timeoutMs: number;
  /** 内存上限 */
  memoryLimitBytes: number;
  /** 宿主调用桥 */
  host: SandboxHostCall;
}

/** 工作线程返回结果 */
interface WorkerDoneMessage {
  /** 消息类型 */
  type: 'done';
  /** 是否成功 */
  ok: boolean;
  /** 结果 JSON */
  resultJson?: string;
  /** 错误信息 */
  error?: string;
}

/** 工作线程宿主调用消息 */
interface WorkerHostMessage {
  /** 消息类型 */
  type: 'host-call';
  /** 操作名称 */
  operation: string;
  /** 载荷长度 */
  payloadLength: number;
}

/**
 * 执行 QuickJS 沙箱钩子
 * @param options 工作线程参数
 * @returns 钩子结果
 */
export const runSandboxWorker = (
  options: SandboxWorkerOptions,
): Promise<unknown> => {
  const buffer = new SharedArrayBuffer(
    SANDBOX_BRIDGE_HEADER_BYTES + MAX_SANDBOX_BRIDGE_BYTES,
  );
  const state = new Int32Array(buffer, 0, 4);
  const data = new Uint8Array(
    buffer,
    SANDBOX_BRIDGE_HEADER_BYTES,
    MAX_SANDBOX_BRIDGE_BYTES,
  );
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const worker = new Worker(SANDBOX_WORKER_SOURCE, {
    eval: true,
    workerData: {
      wasm: options.assets.wasm,
      moduleUrl: options.assets.moduleUrl,
      scriptSource: options.scriptSource,
      bootstrapSource: SANDBOX_BOOTSTRAP_SOURCE,
      hookName: options.hookName,
      commandId: options.commandId,
      contextJson: options.contextJson,
      timeoutMs: options.timeoutMs,
      memoryLimitBytes: options.memoryLimitBytes,
      hostBuffer: buffer,
      hostHeaderBytes: SANDBOX_BRIDGE_HEADER_BYTES,
      hostCapacity: MAX_SANDBOX_BRIDGE_BYTES,
    },
  });

  return new Promise<unknown>((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    /** 写入宿主响应 */
    const writeResponse = (status: number, text: string): void => {
      let bytes = encoder.encode(text);
      let nextStatus = status;
      if (bytes.length > data.length) {
        nextStatus = 1;
        bytes = encoder.encode(
          JSON.stringify({ message: '宿主返回数据超过沙箱桥上限' }),
        );
      }
      const length = Math.min(bytes.length, data.length);
      data.set(bytes.subarray(0, length));
      Atomics.store(state, 1, length);
      Atomics.store(state, 2, nextStatus);
      Atomics.store(state, 0, 1);
      Atomics.notify(state, 0);
    };

    /** 结束并回收工作线程 */
    const finish = (handler: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      worker.removeAllListeners();
      void worker.terminate();
      handler();
    };

    /** 处理宿主调用 */
    const handleHostCall = (message: WorkerHostMessage): void => {
      const length = Math.min(message.payloadLength, data.length);
      const payload = decoder.decode(data.subarray(0, length));
      void options
        .host(message.operation, payload)
        .then((result) => writeResponse(0, result))
        .catch((error: unknown) => {
          const text = error instanceof Error ? error.message : String(error);
          const code =
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            typeof (error as { code: unknown }).code === 'string'
              ? (error as { code: string }).code
              : undefined;
          writeResponse(1, JSON.stringify({ code, message: text }));
        });
    };

    timer = setTimeout(() => {
      finish(() => reject(new Error('插件钩子执行超时')));
    }, options.timeoutMs + WORKER_GRACE_MS);
    timer.unref?.();

    worker.on('message', (message: WorkerHostMessage | WorkerDoneMessage) => {
      if (message.type === 'host-call') {
        handleHostCall(message);
        return;
      }
      if (message.type !== 'done') {
        return;
      }
      if (!message.ok) {
        finish(() => reject(new Error(message.error ?? '插件钩子执行失败')));
        return;
      }
      try {
        const result =
          message.resultJson === undefined
            ? null
            : (JSON.parse(message.resultJson) as unknown);
        finish(() => resolve(result));
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        finish(() => reject(new Error(`插件钩子返回结果无法解析：${text}`)));
      }
    });
    worker.once('error', (error: Error) => {
      finish(() => reject(error));
    });
    worker.once('exit', (code: number) => {
      if (!settled) {
        finish(() =>
          reject(new Error(`插件沙箱异常退出（代码 ${code}）`)),
        );
      }
    });
  });
};
