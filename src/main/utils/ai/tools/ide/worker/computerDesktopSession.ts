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

/** Bun Worker 构造选项（最小面：DOM 声明不含 Bun 扩展的 argv） */
interface BunWorkerOptions {
  /** 线程入口模块类型 */
  type?: 'module';
  /** 线程入口参数（自调度入口按选择器派发） */
  argv?: string[];
}

/** Bun Worker 实例最小面（仅本模块实际使用的成员） */
interface BunWorkerInstance {
  /** 向线程投递消息 */
  postMessage(message: unknown): void;
  /** 订阅线程事件（负载类型由调用点守卫收窄） */
  addEventListener(type: string, listener: (event: unknown) => void): void;
  /** 退订线程事件 */
  removeEventListener(type: string, listener: (event: unknown) => void): void;
  /** 终止线程 */
  terminate(): void;
}

/** Bun Worker 构造签名（最小面：构造选项含 argv） */
type BunWorkerConstructor = new (
  url: string,
  options: BunWorkerOptions,
) => BunWorkerInstance;

/**
 * 解析 Bun Worker 构造器（单点受控转换：全部类型假设集中于此）。
 * info DOM Worker 声明不含 Bun 扩展的 argv 选项，此处按 Bun Worker 运行时契约收窄。
 */
function resolveBunWorkerConstructor(): BunWorkerConstructor {
  const candidate: unknown = globalThis.Worker;
  if (typeof candidate !== 'function') {
    throw new Error('当前运行时不支持 Worker 构造');
  }
  // info 单点受控转换：DOM Worker 声明缺少 argv 选项，Bun Worker 扩展契约集中于本函数
  return candidate as BunWorkerConstructor;
}

/** Bun Worker 实例能力守卫（运行时校验实例成员齐备） */
function isBunWorkerInstance(value: unknown): value is BunWorkerInstance {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return (
    'postMessage' in value &&
    typeof value.postMessage === 'function' &&
    'addEventListener' in value &&
    typeof value.addEventListener === 'function' &&
    'removeEventListener' in value &&
    typeof value.removeEventListener === 'function' &&
    'terminate' in value &&
    typeof value.terminate === 'function'
  );
}

/** 创建 Bun Worker（构造参数与实例成员的假设在此集中并做运行时校验） */
function createBunWorker(url: string, options: BunWorkerOptions): BunWorkerInstance {
  const worker = new (resolveBunWorkerConstructor())(url, options);
  if (!isBunWorkerInstance(worker)) {
    throw new Error('Bun Worker 实例能力缺失：消息通道方法不可用');
  }
  return worker;
}

/** 消息事件负载守卫（确认负载为带 data 字段的对象） */
function hasEventData(event: unknown): event is { data: unknown } {
  return typeof event === 'object' && event !== null && 'data' in event;
}

/** 错误事件负载守卫（确认负载为对象） */
function isErrorEvent(event: unknown): event is { error?: unknown; message?: string } {
  return typeof event === 'object' && event !== null;
}

/** 消息事件负载提取（形状不符时按空负载处理） */
function extractEventData(event: unknown): unknown {
  return hasEventData(event) ? event.data : undefined;
}

/** 错误事件转异常对象（负载形状异常时回退为空消息错误） */
function toErrorEvent(event: unknown): Error {
  if (!isErrorEvent(event)) {
    return new Error('');
  }
  if (event.error instanceof Error) {
    return event.error;
  }
  return new Error(typeof event.message === 'string' ? event.message : '');
}

/** 桌面脚本回调 IDE 工具的桥（当前 IDE 侧桌面脚本不回调 IDE 工具，显式拒绝而非静默） */
async function desktopToolCaller(): Promise<never> {
  throw new Error('桌面脚本暂不支持回调 IDE 工具');
}

/** 拉起电脑操作 worker（独立线程：入口为本 worker 自身，argv 选择器触发自调度） */
function spawnComputerWorker(): unknown {
  const worker = createBunWorker(Bun.main, {
    type: 'module',
    argv: [COMPUTER_WORKER_SELECTOR],
  });
  return {
    send(message: unknown): void {
      worker.postMessage(message);
    },
    onMessage(handler: (message: unknown) => void): () => void {
      const listener = (event: unknown): void => {
        handler(extractEventData(event));
      };
      worker.addEventListener('message', listener);
      return () => worker.removeEventListener('message', listener);
    },
    onError(handler: (error: Error) => void): () => void {
      const onErrorEvent = (event: unknown): void => {
        handler(toErrorEvent(event));
      };
      const onClose = (): void => handler(new Error('电脑操作 worker 已退出'));
      worker.addEventListener('error', onErrorEvent);
      worker.addEventListener('close', onClose);
      return () => {
        worker.removeEventListener('error', onErrorEvent);
        worker.removeEventListener('close', onClose);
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
