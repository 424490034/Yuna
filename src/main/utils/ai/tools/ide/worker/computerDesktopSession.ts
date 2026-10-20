// info 桌面会话进程内承载：命令直投桌面内核 + 结果回传
// info 不 spawn 嵌套子进程——规避嵌套入口路径解析问题，崩溃隔离降级为 worker 级
// info 传输协议严格采用上游 ComputerWorkerTransport 的帧形状（入站命令 / 出站应答 / closed 收口）

import type {
  IdeComputerRunOk,
  IdeComputerSessionSnapshot,
} from '@oh-my-pi/pi-coding-agent/tools/computer';
import type {
  ComputerWorkerCore,
  IdeComputerWorkerInbound,
  IdeComputerWorkerOutbound,
  IdeComputerWorkerTransport,
} from '@oh-my-pi/pi-coding-agent/tools/computer/worker';

/** 待应答的桌面命令 */
interface PendingCommand {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** 桌面内核启动超时（毫秒）：原生会话加载卡住时的有界收口 */
export const DESKTOP_START_TIMEOUT_MS = 10_000;

/** 桌面能力探测超时（毫秒） */
export const DESKTOP_CAPABILITIES_TIMEOUT_MS = 10_000;

/** 桌面会话关闭超时（毫秒） */
export const DESKTOP_CLOSE_TIMEOUT_MS = 1_500;

/** 桌面内核启动冒烟自检超时（毫秒） */
export const DESKTOP_SMOKE_TIMEOUT_MS = 5_000;

/** 给 Promise 加超时收口（超时以错误结算） */
function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** 进程内桌面传输：命令直投内核，出站消息回传等待者 */
class InProcessDesktopTransport implements IdeComputerWorkerTransport {
  /** 内核入站处理（内核创建后注册） */
  #handler: ((message: IdeComputerWorkerInbound) => void) | null = null;

  /** 待应答命令表（按命令 id 索引） */
  readonly #pending = new Map<string, PendingCommand>();

  /** 关闭应答等待者 */
  #closedWaiter: (() => void) | null = null;

  /** 注册内核入站处理（内核构造时调用） */
  onMessage(handler: (message: IdeComputerWorkerInbound) => void): () => void {
    this.#handler = handler;
    return () => {
      this.#handler = null;
    };
  }

  /** 接收内核出站消息 */
  send(message: IdeComputerWorkerOutbound): void {
    if (message.type === 'result') {
      const waiter = this.#pending.get(message.id);
      if (!waiter) {
        return;
      }
      this.#pending.delete(message.id);
      if (message.ok) {
        waiter.resolve(message.payload);
        return;
      }
      waiter.reject(new Error(message.error?.message ?? '桌面会话执行失败'));
      return;
    }
    if (message.type === 'capabilities') {
      const waiter = this.#pending.get(message.id);
      if (!waiter) {
        return;
      }
      this.#pending.delete(message.id);
      if (message.ok) {
        waiter.resolve(message.capabilities);
        return;
      }
      waiter.reject(new Error(message.error?.message ?? '桌面能力探测失败'));
      return;
    }
    if (message.type === 'pong') {
      const waiter = this.#pending.get(message.id);
      if (!waiter) {
        return;
      }
      this.#pending.delete(message.id);
      waiter.resolve(message);
      return;
    }
    if (message.type === 'closed') {
      this.#closedWaiter?.();
      this.#closedWaiter = null;
    }
  }

  /** 关闭传输（释放入站处理） */
  close(): void {
    this.#handler = null;
  }

  /** 投递带 id 的命令并等待应答 */
  request(message: IdeComputerWorkerInbound & { id: string }): Promise<unknown> {
    const promise = new Promise<unknown>((resolve, reject) => {
      this.#pending.set(message.id, { resolve, reject });
    });
    this.#handler?.(message);
    return promise;
  }

  /** 中止进行中的命令 */
  abort(id: string): void {
    this.#handler?.({ type: 'abort', id });
  }

  /** 请求内核关闭并等待 closed 应答（上游 close 命令不带 id） */
  requestClose(): Promise<void> {
    const promise = new Promise<void>((resolve) => {
      this.#closedWaiter = resolve;
    });
    this.#handler?.({ type: 'close' });
    return promise;
  }

  /** 启动冒烟自检：ping/pong 往返（内核就绪的最小证明） */
  ping(id: string): Promise<unknown> {
    return this.request({ type: 'ping', id });
  }
}

/** 桌面会话控制器（实现上游控制器最小面） */
export class InProcessDesktopSession {
  /** 进程内传输通道 */
  readonly #transport = new InProcessDesktopTransport();

  /** 桌面会话内核（懒加载：能力包仅随 worker 打包链路分发） */
  #core: ComputerWorkerCore | null = null;

  /** 内核创建中的共享 Promise（并发首调只创建一次） */
  #corePromise: Promise<ComputerWorkerCore> | null = null;

  /** 命令序号 */
  #seq = 0;

  /** 关闭标记 */
  #closed = false;

  /** 原生会话是否已就绪（首次能力探测后置真） */
  #sessionReady = false;

  /** 能力探测用的工作目录 */
  #probeCwd = process.cwd();

  /** 懒加载桌面会话内核（创建后跑一次 ping/pong 冒烟自检） */
  async #ensureCore(): Promise<ComputerWorkerCore> {
    if (this.#core) {
      return this.#core;
    }
    this.#corePromise ??= (async () => {
      const upstream = await import('@oh-my-pi/pi-coding-agent/tools/computer/worker');
      const core = new upstream.ComputerWorkerCore(this.#transport);
      // info 启动冒烟自检：内核必须在有界时间内回应 ping（等价上游 supervisor 的 worker 启动握手）
      await withTimeout(
        this.#transport.ping(`smoke-${++this.#seq}`),
        DESKTOP_SMOKE_TIMEOUT_MS,
        '桌面内核启动自检超时',
      );
      this.#core = core;
      return core;
    })();
    return this.#corePromise;
  }

  /** 桌面内核异常后重建（进程内重启等价物：下次调用新建内核，捕获与无障碍引用随之重置） */
  #resetCore(): void {
    this.#core = null;
    this.#corePromise = null;
    this.#sessionReady = false;
  }

  /**
   * 确保原生桌面会话已就绪（首次使用时以能力探测预热）。
   * 上游监督器以 worker 启动握手（10s 预算）保证有界就绪；进程内承载以同预算的能力探测等效。
   */
  async #ensureSessionReady(): Promise<void> {
    if (this.#sessionReady) {
      return;
    }
    await this.capabilities(this.#snapshotForProbe());
    this.#sessionReady = true;
  }

  /** 构造能力探测用的会话快照（只读探测，不产生输入副作用） */
  #snapshotForProbe(): IdeComputerSessionSnapshot {
    return {
      cwd: this.#probeCwd,
      sessionId: 'probe',
      captureMaxWidth: 1280,
      captureMaxHeight: 896,
      display: 'all',
      readOnly: true,
    };
  }

  /** 执行脚本并返回运行结果 */
  async run(
    code: string,
    timeoutMs: number,
    snapshot: IdeComputerSessionSnapshot,
    signal?: AbortSignal,
  ): Promise<IdeComputerRunOk> {
    this.#assertOpen();
    await this.#ensureCore();
    // info 首次执行前预热原生会话（启动预算内完成，避免会话创建无限等待）
    await this.#ensureSessionReady();
    const id = `run-${++this.#seq}`;
    const pending = this.#transport.request({
      type: 'run',
      id,
      code,
      timeoutMs,
      session: snapshot,
    });
    const onAbort = (): void => {
      this.#transport.abort(id);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return (await pending) as IdeComputerRunOk;
    } catch (error) {
      // info 桌面内核执行失败：重建内核，避免坏会话被后续调用复用
      this.#resetCore();
      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** 读取桌面能力 */
  async capabilities(
    snapshot: IdeComputerSessionSnapshot,
    signal?: AbortSignal,
  ): Promise<unknown> {
    this.#assertOpen();
    await this.#ensureCore();
    const id = `caps-${++this.#seq}`;
    const onAbort = (): void => {
      this.#transport.abort(id);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      // info 能力探测有界收口：原生加载卡住时按时失败而非永久挂起
      return await withTimeout(
        this.#transport.request({
          type: 'capabilities',
          id,
          session: snapshot,
        }),
        DESKTOP_CAPABILITIES_TIMEOUT_MS,
        '桌面能力探测超时',
      );
    } catch (error) {
      // info 能力探测失败同样重建内核
      this.#resetCore();
      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** 关闭桌面会话（有界收口：内核无响应时按超时结束，不挂起释放路径） */
  async close(): Promise<void> {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    try {
      if (this.#core) {
        await withTimeout(
          this.#transport.requestClose(),
          DESKTOP_CLOSE_TIMEOUT_MS,
          '桌面会话关闭超时',
        );
      }
    } catch {
      // info 内核已退出或无响应时无需再报错（释放路径不挂起）
    }
    this.#transport.close();
  }

  /** 关闭态断言 */
  #assertOpen(): void {
    if (this.#closed) {
      throw new Error('桌面会话已关闭');
    }
  }
}

/** 创建桌面会话控制器 */
export function createDesktopController(): InProcessDesktopSession {
  return new InProcessDesktopSession();
}
