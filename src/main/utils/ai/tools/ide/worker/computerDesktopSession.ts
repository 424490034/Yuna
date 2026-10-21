// info 桌面会话承载：采用上游监督器（独立 worker 线程 + 启动/能力/关闭超时 + 崩溃重启）
// info 独立线程使桌面原生会话与脚本运行时的堆与本 IDE worker 隔离；崩溃由监督器重启
// info worker 工厂自建（不用上游的 workerHostEntry 机制）：置位该标志会把浏览器切到需要
// info daemon broker 的共享浏览器路径，而 IDE 是无 broker 的嵌入式宿主（上游为这类宿主
// info 保留进程内自起路径）。自建工厂同时让电脑操作 worker 复用本入口自调度。
// info 本文件只做会话外壳与能力层适配，不重复实现上游已具备的超时与重启语义

import { ComputerSupervisor } from '@oh-my-pi/pi-coding-agent/tools/computer/supervisor';
import type { IdeComputerRunOk } from '@oh-my-pi/pi-coding-agent/tools/computer';

import type { CapabilityToolSession } from './capabilityToolTypes';

/** 桌面会话快照（上游 ComputerSessionSnapshot 形状） */
export interface DesktopSessionSnapshot {
  cwd: string;
  sessionId: string;
  captureMaxWidth: number;
  captureMaxHeight: number;
  display: string;
  readOnly: boolean;
}

/** 电脑操作 worker 选择器（与上游 CLI 派发同构） */
const COMPUTER_WORKER_SELECTOR = '__omp_worker_computer';

/** Bun Worker 构造签名（DOM 类型不含 argv 选项） */
interface BunWorkerCtor {
  new (url: string, options?: { type?: 'module'; argv?: string[] }): {
    postMessage(message: unknown): void;
    addEventListener(type: string, listener: (event: never) => void): void;
    removeEventListener(type: string, listener: (event: never) => void): void;
    terminate(): void;
  };
}

/** 桌面脚本回调 IDE 工具的桥（当前 IDE 侧桌面脚本不回调 IDE 工具，显式拒绝而非静默） */
async function desktopToolCaller(): Promise<never> {
  throw new Error('桌面脚本暂不支持回调 IDE 工具');
}

/** 拉起电脑操作 worker（独立线程：入口为本 worker 自身，argv 选择器触发自调度） */
function spawnComputerWorker(): unknown {
  const worker = new (Worker as unknown as BunWorkerCtor)(Bun.main, {
    type: 'module',
    argv: [COMPUTER_WORKER_SELECTOR],
  });
  return {
    send(message: unknown): void {
      worker.postMessage(message);
    },
    onMessage(handler: (message: unknown) => void): () => void {
      const listener = (event: MessageEvent) => handler(event.data);
      worker.addEventListener('message', listener as never);
      return () => worker.removeEventListener('message', listener as never);
    },
    onError(handler: (error: Error) => void): () => void {
      const onErrorEvent = (event: ErrorEvent) =>
        handler(event.error instanceof Error ? event.error : new Error(event.message));
      const onClose = (): void => handler(new Error('电脑操作 worker 已退出'));
      worker.addEventListener('error', onErrorEvent as never);
      worker.addEventListener('close', onClose as never);
      return () => {
        worker.removeEventListener('error', onErrorEvent as never);
        worker.removeEventListener('close', onClose as never);
      };
    },
    async terminate(): Promise<void> {
      worker.terminate();
    },
  };
}

/** 桌面会话控制器（包装上游监督器：独立线程 + 崩溃重启 + 有界超时） */
export class DesktopSessionController {
  /** 上游监督器 */
  readonly #supervisor: ComputerSupervisor;

  /** 监督器是否已关闭 */
  #closed = false;

  constructor(session: CapabilityToolSession) {
    this.#supervisor = new ComputerSupervisor(
      session,
      spawnComputerWorker,
      undefined,
      desktopToolCaller,
    );
  }

  /** 执行脚本并返回运行结果 */
  async run(
    code: string,
    timeoutMs: number,
    snapshot: DesktopSessionSnapshot,
    signal?: AbortSignal,
  ): Promise<IdeComputerRunOk> {
    this.#assertOpen();
    return (await this.#supervisor.run(
      code,
      timeoutMs,
      snapshot,
      signal,
    )) as IdeComputerRunOk;
  }

  /** 读取桌面能力 */
  async capabilities(snapshot: DesktopSessionSnapshot, signal?: AbortSignal): Promise<unknown> {
    this.#assertOpen();
    return this.#supervisor.capabilities(snapshot, signal);
  }

  /** 关闭桌面会话 */
  async close(): Promise<void> {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    await this.#supervisor.close();
  }

  /** 关闭态断言 */
  #assertOpen(): void {
    if (this.#closed) {
      throw new Error('桌面会话已关闭');
    }
  }
}

/** 创建桌面会话控制器 */
export function createDesktopController(session: CapabilityToolSession): DesktopSessionController {
  return new DesktopSessionController(session);
}
