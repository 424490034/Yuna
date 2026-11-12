// info 桌面 worker 拉起：独立线程承载桌面原生会话与脚本运行时
// info worker 工厂自建（不走共享浏览器路径）：IDE 为无 broker 的嵌入式宿主，自建工厂让电脑操作 worker 复用本入口自调度
// info 本文件负责线程拉起、消息桥接与监督器契约，超时与重启语义由桌面会话控制器编排

import { ComputerSupervisor } from '@oh-my-pi/pi-coding-agent/tools/computer/supervisor';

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

/** 上游监督器最小面（与上游 ComputerSupervisor 同形，便于注入替身） */
export interface DesktopSessionSupervisor {
  /** 执行脚本 */
  run(
    code: string,
    timeoutMs: number,
    snapshot: DesktopSessionSnapshot,
    signal?: AbortSignal,
  ): Promise<unknown>;
  /** 读取桌面能力 */
  capabilities(snapshot: DesktopSessionSnapshot, signal?: AbortSignal): Promise<unknown>;
  /** 关闭会话 */
  close(): Promise<void>;
}

/** 监督器工厂（测试可注入） */
export type DesktopSessionSupervisorFactory = (
  session: CapabilityToolSession,
  createWorker: () => ComputerWorkerChannel,
  timeouts: { startMs: number; closeMs: number },
) => DesktopSessionSupervisor;

/** 电脑操作 worker 选择器（自调度入口按该值派发） */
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
type BunWorkerConstructor = new (url: string, options: BunWorkerOptions) => BunWorkerInstance;

/** 桌面 worker 通道（上层监督器消费的最小面） */
export interface ComputerWorkerChannel {
  /** 向线程投递消息 */
  send(message: unknown): void;
  /** 订阅线程消息（返回退订函数） */
  onMessage(handler: (message: unknown) => void): () => void;
  /** 订阅线程错误（返回退订函数） */
  onError(handler: (error: Error) => void): () => void;
  /** 终止线程 */
  terminate(): Promise<void>;
}

/**
 * 解析 Bun Worker 构造器（单点受控转换：全部类型假设集中于此）。
 * info DOM Worker 声明不含 Bun 扩展的 argv 选项，此处按运行时契约收窄。
 */
function resolveBunWorkerConstructor(): BunWorkerConstructor {
  const candidate: unknown = globalThis.Worker;
  if (typeof candidate !== 'function') {
    throw new Error('当前运行时不支持 Worker 构造');
  }
  // info 单点受控转换：DOM Worker 声明缺少 argv 选项，扩展契约集中于本函数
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
export async function desktopToolCaller(): Promise<never> {
  throw new Error('桌面脚本暂不支持回调 IDE 工具');
}

/** 默认监督器工厂：拉起独立 worker 并用统一超时约束启动与关闭 */
export const defaultDesktopSupervisorFactory: DesktopSessionSupervisorFactory = (
  session,
  createWorker,
  timeouts,
) => new ComputerSupervisor(session, createWorker, timeouts, desktopToolCaller);

/**
 * 包装 worker 通道：异常退出时回调，主动终止前先退订避免误判
 * info 监督器自身仍持有原始事件订阅，本包装只追加一个用于生命周期判断的监听
 */
export function watchComputerWorker(
  channel: ComputerWorkerChannel,
  onFailure: () => void,
): ComputerWorkerChannel {
  const stopWatching = channel.onError(() => {
    onFailure();
  });
  return {
    send: (message) => channel.send(message),
    onMessage: (handler) => channel.onMessage(handler),
    onError: (handler) => channel.onError(handler),
    terminate: async () => {
      stopWatching();
      await channel.terminate();
    },
  };
}

/** 拉起电脑操作 worker（独立线程：入口为本 worker 自身，argv 选择器触发自调度） */
export function spawnComputerWorker(): ComputerWorkerChannel {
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
