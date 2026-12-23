/**
 * dshGatewayClient — gateway 客户端流协议面的宿主等价实现（渲染层）。
 *
 * 覆盖已安装官方客户端 bundle 实际消费的符号：RemoteSnapshotStream、RemoteStreamCarrierError、
 * isRemoteStreamCarrierFailure、isRemoteFailure、carrierFailure、cancelledFailure。
 * 流帧与宿主 ctx.remote.$stream 输出同形（{ generation, value, signal, accept }）。
 */
import { DshRemoteError, isDshRemoteError } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshRemoteError';
import { DshRemoteJournalStream } from './dshGatewayJournalStream';

/** 携带物理代际的流帧（与宿主 $stream 输出同形） */
export interface DshGatewayStreamItem<Item> {
  /** 单调递增的物理代际号 */
  readonly generation: number;
  /** 解码后的流值 */
  readonly value: Item;
  /** 该代际的取消信号 */
  readonly signal?: AbortSignal;
  /** 接受该代际的开场基准或游标 */
  readonly accept?: () => void;
}

/** 载体失败错误（官方同码 gateway/carrier-lost） */
export class DshRemoteStreamCarrierError extends Error {
  /** 重连分类错误码 */
  readonly code = 'gateway/carrier-lost' as const;

  /**
   * @param message 载体失败描述
   * @param options 可选因果错误
   */
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options as ErrorOptions | undefined);
    this.name = 'RemoteStreamCarrierError';
  }
}

/**
 * 判断是否为可重试的载体失败（按错误码而非类判断）
 *
 * @param error 任意错误值
 * @returns 是否载体失败
 */
export function isRemoteStreamCarrierFailure(error: unknown): boolean {
  return error instanceof Error
    && !isDshRemoteError(error)
    && (error as { code?: unknown }).code === 'gateway/carrier-lost';
}

/**
 * 判断值是否为远端失败（宿主 RemoteError 形态）
 *
 * @param error 任意错误值
 * @returns 是否远端失败
 */
export function isRemoteFailure(error: unknown): error is Error & { code: string } {
  return isDshRemoteError(error);
}

/**
 * 载体抛错折叠为远端失败应答（gateway/internal）
 *
 * @param endpoint `<namespace>/<method>`
 * @param error 载体抛出的错误
 * @returns 失败应答
 */
export function carrierFailure(
  endpoint: string,
  error: unknown,
): { readonly ok: false; readonly error: DshRemoteError } {
  /** 载体错误消息 */
  const detail = error instanceof Error ? error.message : String(error);
  return { ok: false, error: new DshRemoteError('gateway/internal', `client api: ${endpoint} failed: ${detail}`) };
}

/**
 * 调用方取消折叠为远端失败应答（gateway/cancelled）
 *
 * @param endpoint `<namespace>/<method>`
 * @param cause 取消时载体抛出的错误
 * @returns 失败应答
 */
export function cancelledFailure(
  endpoint: string,
  cause: unknown,
): { readonly ok: false; readonly error: DshRemoteError } {
  /** 取消失败错误 */
  const error = new DshRemoteError('gateway/cancelled', `client api: Remote invocation "${endpoint}" was aborted`);
  (error as { cause?: unknown }).cause = cause;
  return { ok: false, error };
}

/** 快照流消费选项 */
export interface DshRemoteSnapshotStreamOptions<Snapshot, Delta> {
  /** 诊断流名 */
  readonly name: string;
  /** 区分开场快照与后续增量 */
  readonly isSnapshot: (value: Snapshot | Delta) => value is Snapshot;
  /** 用完整快照原子替换域模型 */
  readonly replace: (snapshot: Snapshot) => void;
  /** 应用一条增量 */
  readonly update: (delta: Delta) => void;
  /** 发布终局失败 */
  readonly failed: (error: unknown) => void;
}

/** 基线快照 + 增量流消费者（官方 RemoteSnapshotStream 等价） */
export class DshRemoteSnapshotStream<Snapshot, Delta> {
  /** 是否已启动 */
  private started = false;
  /** 是否已释放 */
  private disposed = false;
  /** 消费循环 Promise */
  private done: Promise<void> | undefined;

  /**
   * @param stream 物理代际流（宿主 $stream 产物）
   * @param options 帧判别与域状态回调
   */
  constructor(
    private readonly stream: AsyncIterable<DshGatewayStreamItem<Snapshot | Delta>> & {
      restart?: () => void;
      dispose?: () => Promise<void> | void;
    },
    private readonly options: DshRemoteSnapshotStreamOptions<Snapshot, Delta>,
  ) {}

  /** 启动唯一消费者；重复调用无效 */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.done = this.consume();
  }

  /** 替换当前物理代际（保留已发布快照） */
  restart(): void {
    this.stream.restart?.();
  }

  /**
   * 永久停止并等待消费者静止
   *
   * @returns 停止完成
   */
  async dispose(): Promise<void> {
    this.disposed = true;
    await this.stream.dispose?.();
    await this.done;
  }

  /** 消费各代际：恰好一条开场快照 + 若干增量 */
  private async consume(): Promise<void> {
    /** 当前代际号 */
    let generation = 0;
    /** 本代际是否已见开场快照 */
    let snapshotSeen = false;
    try {
      for await (const item of this.stream) {
        if (item.generation !== generation) {
          generation = item.generation;
          snapshotSeen = false;
        }
        if (this.options.isSnapshot(item.value)) {
          if (snapshotSeen) {
            throw new DshRemoteError('gateway/internal', `${this.options.name} emitted more than one opening snapshot`);
          }
          this.options.replace(item.value);
          snapshotSeen = true;
          item.accept?.();
          continue;
        }
        if (!snapshotSeen) {
          throw new DshRemoteError('gateway/internal', `${this.options.name} emitted an update before its opening snapshot`);
        }
        this.options.update(item.value);
      }
    } catch (error) {
      if (!this.disposed) this.options.failed(error);
    }
  }
}

/** 可观察物理连接代际；与官方 ConnectionHandle.generation 的消费面一致。 */
export interface DshRemoteStreamGeneration {
  getSnapshot(): unknown;
  subscribe(listener: () => void): () => void;
}

/** RemoteStream 所需的连接最小面。 */
export interface DshRemoteStreamConnection {
  readonly generation: DshRemoteStreamGeneration;
}

/** 一条带物理代际的远端流帧（官方 RemoteStreamItem 等价）。 */
export interface DshRemoteStreamItem<Item> {
  readonly generation: number;
  readonly value: Item;
  readonly signal: AbortSignal;
  accept(): void;
}

/** 域拥有的重连逻辑流选项。 */
export interface DshRemoteStreamOptions<Item> {
  readonly name: string;
  readonly open: (signal: AbortSignal) => AsyncIterable<Item>;
  readonly ended: (accepted: boolean) => Error;
  readonly carrierFailed?: (error: DshRemoteStreamCarrierError) => void;
}

/** 合并取消信号；保留原生 AbortSignal.any，旧运行环境使用等价桥。 */
function combineDshStreamSignals(signals: readonly AbortSignal[]): AbortSignal {
  const nativeAny = (AbortSignal as unknown as { any?: (values: readonly AbortSignal[]) => AbortSignal }).any;
  if (typeof nativeAny === 'function') return nativeAny.call(AbortSignal, signals);
  const controller = new AbortController();
  const abort = (signal: AbortSignal): void => {
    if (!controller.signal.aborted) controller.abort(signal.reason);
  };
  for (const signal of signals) {
    if (signal.aborted) {
      abort(signal);
      break;
    }
    signal.addEventListener('abort', () => abort(signal), { once: true });
  }
  return controller.signal;
}

/** 等待物理连接换代；无代际快照的宿主按一次立即重试处理。 */
async function waitForDshRemoteStreamGeneration(
  connection: DshRemoteStreamConnection,
  observed: unknown,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return;
  const current = connection.generation.getSnapshot();
  if (current !== observed || (current === undefined && observed === undefined)) return;
  await new Promise<void>((resolve) => {
    const finish = (): void => {
      dispose();
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const inspect = (): void => {
      if (connection.generation.getSnapshot() !== observed) finish();
    };
    const dispose = connection.generation.subscribe(inspect);
    signal.addEventListener('abort', finish, { once: true });
    inspect();
  });
}

/** 将非远端终局错误标成 gateway/internal，避免被消费方误判为本地代码错误。 */
function markDshRemoteStreamTerminal(error: unknown): Error {
  if (isDshRemoteError(error)) return error;
  const message = error instanceof Error ? error.message : String(error);
  const marked = new DshRemoteError('gateway/internal', message);
  if (error instanceof Error) (marked as { cause?: unknown }).cause = error;
  return marked;
}

/**
 * 官方 RemoteStream 的宿主等价实现：为单个逻辑流跨物理代际重开、重试载体失败，
 * 并在每帧标注 generation 与取消信号。restart 可打断当前代际或重试等待。
 */
export class DshRemoteStream<Item> implements AsyncIterable<DshRemoteStreamItem<Item>> {
  private readonly lifetime = new AbortController();
  private generationAbort: AbortController | undefined;
  private iterator: AsyncGenerator<DshRemoteStreamItem<Item>> | undefined;
  private closing: Promise<void> | undefined;
  private revision = 0;
  private taken = false;

  constructor(
    private readonly connection: DshRemoteStreamConnection,
    private readonly options: DshRemoteStreamOptions<Item>,
  ) {}

  get signal(): AbortSignal {
    return this.lifetime.signal;
  }

  restart(): void {
    if (this.lifetime.signal.aborted) return;
    this.revision += 1;
    this.generationAbort?.abort(new Error(`${this.options.name} generation restarted`));
  }

  dispose(): Promise<void> {
    if (this.closing !== undefined) return this.closing;
    if (!this.lifetime.signal.aborted) {
      const reason = new Error(`${this.options.name} disposed`);
      this.lifetime.abort(reason);
      this.generationAbort?.abort(reason);
    }
    if (this.iterator === undefined) return Promise.resolve();
    this.closing = Promise.resolve(this.iterator.return(undefined)).then(() => undefined, () => undefined);
    return this.closing;
  }

  [Symbol.asyncIterator](): AsyncIterator<DshRemoteStreamItem<Item>> {
    if (this.taken) throw new Error(`${this.options.name} already has a consumer`);
    this.taken = true;
    const iterator = this.read();
    this.iterator = iterator;
    return iterator;
  }

  private async *read(): AsyncGenerator<DshRemoteStreamItem<Item>> {
    let generationId = 0;
    let observedRevision = this.revision;
    try {
      while (!this.lifetime.signal.aborted) {
        if (observedRevision !== this.revision) observedRevision = this.revision;
        const revision = this.revision;
        const generationAbort = new AbortController();
        this.generationAbort = generationAbort;
        const signal = combineDshStreamSignals([this.lifetime.signal, generationAbort.signal]);
        const generation = ++generationId;
        let accepted = false;
        const connectionGeneration = this.connection.generation.getSnapshot();
        try {
          for await (const value of this.options.open(signal)) {
            if (this.lifetime.signal.aborted) return;
            if (revision !== this.revision) break;
            yield {
              generation,
              value,
              signal,
              accept: () => {
                if (this.generationAbort !== generationAbort || revision !== this.revision) return;
                accepted = true;
              },
            };
          }
          if (this.lifetime.signal.aborted) return;
          if (revision !== this.revision) continue;
          throw this.options.ended(accepted);
        } catch (error) {
          if (this.lifetime.signal.aborted) return;
          if (revision !== this.revision) continue;
          if (!isRemoteStreamCarrierFailure(error)) throw markDshRemoteStreamTerminal(error);
          this.options.carrierFailed?.(error as DshRemoteStreamCarrierError);
          if (revision !== this.revision) continue;
          generationAbort.abort(new Error(`${this.options.name} generation ended`));
          const retryAbort = new AbortController();
          this.generationAbort = retryAbort;
          await waitForDshRemoteStreamGeneration(
            this.connection,
            connectionGeneration,
            combineDshStreamSignals([this.lifetime.signal, retryAbort.signal]),
          );
        } finally {
          this.generationAbort = undefined;
          if (!generationAbort.signal.aborted) {
            generationAbort.abort(new Error(`${this.options.name} generation ended`));
          }
        }
      }
    } finally {
      if (!this.lifetime.signal.aborted) {
        this.lifetime.abort(new Error(`${this.options.name} consumer closed`));
      }
      this.generationAbort?.abort(this.lifetime.signal.reason);
      this.generationAbort = undefined;
    }
  }
}

/** gateway client 模块导出（宿主 require 表注册用） */
export const dshGatewayClientModule: Record<string, unknown> = {
  RemoteStreamCarrierError: DshRemoteStreamCarrierError,
  isRemoteStreamCarrierFailure,
  isRemoteFailure,
  carrierFailure,
  cancelledFailure,
  RemoteStream: DshRemoteStream,
  RemoteSnapshotStream: DshRemoteSnapshotStream,
  RemoteJournalStream: DshRemoteJournalStream,
};
