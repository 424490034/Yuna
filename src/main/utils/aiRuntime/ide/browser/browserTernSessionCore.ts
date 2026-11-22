// info Tern 会话：把线路客户端与已选目标绑定，负责断线重连、目标复核与过期拒绝
// info 不伪造选择：目标必须来自真实目标列表，过期编号以显式原因拒绝

import { type TernTarget } from './browserTernCore';
import { type TernWireClient } from './browserTernWireCore';
import {
  TernOperationError,
  TernOperations,
  type TernClickPoint,
  type TernOperationOptions,
  type TernStatus,
} from './browserTernOperationsCore';
import {
  createTernTargetState,
  markTargetStale,
  resolveTargetFromState,
  revalidateTargetAfterReconnect,
  selectTargetFromState,
  type TernTargetState,
} from './browserTernSessionTargets';
import {
  TernSessionError,
  errorMessage,
  isClosedError,
  isStaleRemoteMessage,
  type TernSessionOptions,
  type TernSessionSnapshot,
} from './browserTernSessionTypes';

export { TernSessionError } from './browserTernSessionTypes';
export type {
  TernSessionErrorCode,
  TernSessionOptions,
  TernSessionSnapshot,
  TernSessionState,
} from './browserTernSessionTypes';

/** Tern 会话 */
export class TernSession {
  /** 线路客户端 */
  readonly client: TernWireClient;
  /** 目标操作客户端 */
  readonly #operations: TernOperations;
  /** 目标与选择状态 */
  readonly #targets: TernTargetState = createTernTargetState();
  /** 累计重连次数 */
  #reconnects = 0;

  constructor(options: TernSessionOptions) {
    this.client = options.client;
    this.#operations =
      options.operations ??
      new TernOperations({
        transport: options.client,
        ...(options.requestTimeoutMs !== undefined
          ? { requestTimeoutMs: options.requestTimeoutMs }
          : {}),
      });
  }

  /** 当前会话快照 */
  get snapshot(): TernSessionSnapshot {
    return {
      state: this.#targets.state,
      targets: [...this.#targets.targets],
      reconnects: this.#reconnects,
      selectedTarget: this.#targets.selected?.target,
      ...(this.#targets.staleReason ? { staleReason: this.#targets.staleReason } : {}),
    };
  }

  /** 当前已选目标 */
  get selectedTarget(): TernTarget | undefined {
    return this.#targets.selected;
  }

  /** 建立连接并读取真实目标 */
  async connect(): Promise<TernSessionSnapshot> {
    await this.client.connect();
    await this.#refreshTargets();
    this.#targets.state = 'ready';
    return this.snapshot;
  }

  /** 主动重连并复核已选目标 */
  async reconnect(): Promise<TernSessionSnapshot> {
    await this.#reconnectInternal();
    return this.snapshot;
  }

  /** 读取并缓存真实目标列表 */
  async listTargets(options?: TernOperationOptions): Promise<TernTarget[]> {
    await this.#withReconnect(async () => {
      await this.#refreshTargets(options);
    });
    return [...this.#targets.targets];
  }

  /** 读取面板状态 */
  async status(options?: TernOperationOptions): Promise<TernStatus> {
    return await this.#withReconnect(async () => await this.#operations.status(options));
  }

  /** 选择目标；过期编号以 stale-target 拒绝 */
  async selectTarget(query: string, options?: TernOperationOptions): Promise<TernTarget> {
    await this.#withReconnect(async () => {
      await this.#refreshTargets(options);
    });
    return selectTargetFromState(this.#targets, query);
  }

  /** 打开目标；缺省作用于已选目标 */
  async openTarget(
    target?: string,
    url?: string,
    options?: TernOperationOptions,
  ): Promise<TernTarget> {
    return await this.#runTarget(target, (selected) =>
      this.#operations.openTarget(selected.target, url, options));
  }

  /** 关闭目标；缺省作用于已选目标 */
  async closeTarget(target?: string, options?: TernOperationOptions): Promise<TernTarget> {
    return await this.#runTarget(target, (selected) =>
      this.#operations.closeTarget(selected.target, options));
  }

  /** 聚焦目标；缺省作用于已选目标 */
  async focusTarget(target?: string, options?: TernOperationOptions): Promise<TernTarget> {
    return await this.#runTarget(target, (selected) =>
      this.#operations.focusTarget(selected.target, options));
  }

  /** 点击目标内坐标；缺省作用于已选目标 */
  async clickTarget(
    target: string | undefined,
    point: TernClickPoint,
    options?: TernOperationOptions,
  ): Promise<TernTarget> {
    return await this.#runTarget(target, (selected) =>
      this.#operations.clickTarget(selected.target, point, options));
  }

  /** 向目标输入文本；缺省作用于已选目标 */
  async typeTarget(
    target: string | undefined,
    text: string,
    options?: TernOperationOptions,
  ): Promise<TernTarget> {
    return await this.#runTarget(target, (selected) =>
      this.#operations.typeTarget(selected.target, text, options));
  }

  /** 向目标按键；缺省作用于已选目标 */
  async keyTarget(
    target: string | undefined,
    key: string,
    options?: TernOperationOptions,
  ): Promise<TernTarget> {
    return await this.#runTarget(target, (selected) =>
      this.#operations.keyTarget(selected.target, key, options));
  }

  /** 关闭会话并清空选择 */
  close(): void {
    this.#operations.close();
    this.#targets.state = 'idle';
    this.#targets.targets = [];
    this.#targets.selected = undefined;
    this.#targets.staleTargetId = undefined;
    this.#targets.staleReason = undefined;
  }

  /** 重连、刷新列表并复核已选目标 */
  async #reconnectInternal(): Promise<void> {
    this.#operations.close();
    await this.client.connect();
    this.#reconnects += 1;
    await this.#refreshTargets();
    this.#targets.state = 'ready';
    revalidateTargetAfterReconnect(this.#targets);
  }

  /** 在连接关闭时重连并重试一次 */
  async #withReconnect<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (!isClosedError(error)) throw error;
      await this.#reconnectInternal();
      return await run();
    }
  }

  /** 读取真实目标列表 */
  async #refreshTargets(options?: TernOperationOptions): Promise<void> {
    this.#targets.targets = await this.#operations.listTargets(options);
  }

  /** 执行目标操作并在断线时重连重试 */
  async #runTarget(
    query: string | undefined,
    run: (target: TernTarget) => Promise<TernTarget>,
  ): Promise<TernTarget> {
    if (this.client.connected) {
      await this.#resolveTarget(query);
    } else {
      await this.#reconnectInternal();
    }
    return await this.#withReconnect(async () => {
      /** 重连后复核的目标 */
      const target = await this.#resolveTarget(query);
      try {
        /** 操作返回的目标 */
        const updated = await run(target);
        this.#targets.selected = updated;
        this.#targets.state = 'ready';
        return updated;
      } catch (error) {
        if (isClosedError(error)) throw error;
        throw this.#mapOperationError(error, target);
      }
    });
  }

  /** 解析或复核目标 */
  async #resolveTarget(query?: string): Promise<TernTarget> {
    return await resolveTargetFromState({
      state: this.#targets,
      ...(query !== undefined ? { query } : {}),
      refresh: async () => {
        await this.#refreshTargets();
      },
    });
  }

  /** 把操作错误映射为会话错误，并识别过期目标 */
  #mapOperationError(error: unknown, target: TernTarget): Error {
    if (error instanceof TernOperationError) {
      if (error.kind === 'remote' && isStaleRemoteMessage(error.message)) {
        /** 目标失效原因 */
        const reason = `目标 ${target.target} 已失效：${error.message}`;
        markTargetStale(this.#targets, target.target, reason);
        return new TernSessionError('stale-target', reason, target.target);
      }
      return new TernSessionError('operation-failed', error.message, target.target);
    }
    if (error instanceof TernSessionError) return error;
    return new TernSessionError('operation-failed', errorMessage(error), target.target);
  }
}
