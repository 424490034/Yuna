/**
 * 进程级暂停门（暂停门核心）
 *
 * 语义口径：
 * - 暂停是**进程级协作动作**：所有 agent loop（主会话 / 子代理）在动作边界驻留；
 * - 暂停**不打断**在途 provider 流与已启动的工具，只在边界处冻结后续动作；
 * - 单运行 abort 只唤醒该运行的驻留，**不解除全局门**（取消与暂停语义分离）；
 * - `pause()` 严格幂等，重复调用不计数、不刷新起始时刻；
 * - `resume()` 返回本次暂停时长（毫秒），未暂停时返回 undefined。
 */
import { raceGateRelease } from './pauseAbortRelease';

/** 暂停门监听：状态变化时通知（入参为新状态） */
export type PauseListener = (paused: boolean) => void;

/** 驻留边界类型 */
export type PauseBoundaryKind = 'model-call' | 'tool-start';

/** 驻留记录（对外只读快照） */
export interface PauseHoldInfo {
  /** 驻留序号（进程内单调递增） */
  holdId: number;
  /** 驻留边界类型 */
  boundary: PauseBoundaryKind;
  /** 会话标识（缺省表示进程级驻留） */
  threadId?: string;
}

/** 驻留等待入参 */
export interface PauseWaitOptions {
  /** 单运行中止信号：中止只唤醒本次驻留，不解除全局门 */
  signal?: AbortSignal;
  /** 驻留边界类型 */
  boundary?: PauseBoundaryKind;
  /** 会话标识 */
  threadId?: string;
}

/** 门闩：pending promise + 解除函数（避免依赖较新的 Promise.withResolvers 类型） */
interface PauseGateLatch {
  /** 待释放的 promise */
  promise: Promise<void>;
  /** 解除门闩 */
  release: () => void;
}

/** 创建门闩 */
function createPauseGateLatch(): PauseGateLatch {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  return { promise, release };
}

/** 判定入参是否为中止信号（结构判定，避免依赖 instanceof） */
function isAbortSignal(value: PauseWaitOptions | AbortSignal): value is AbortSignal {
  const candidate = value as AbortSignal;
  return typeof candidate?.aborted === 'boolean' && typeof candidate?.addEventListener === 'function';
}

/** 进程级暂停门：所有 agent loop 共用单例 */
export class AgentPauseGate {
  /** 门闩：存在即表示处于暂停态（暂停中 pending，恢复时释放并清空） */
  #gate: PauseGateLatch | undefined;
  /** 本次暂停起始时刻（毫秒） */
  #pausedAt = 0;
  /** 状态监听集合 */
  #listeners = new Set<PauseListener>();
  /** 驻留登记表（序号 → 记录） */
  #holds = new Map<number, PauseHoldInfo>();
  /** 驻留序号自增器 */
  #holdSeq = 0;
  /** 暂停持有者（窗口/入口标识；缺省表示系统级） */
  #holder: string | undefined;
  /** 豁免线程集合：命中 threadId 的驻留直接放行（Super Agent 委派线程不受 IDE 暂停影响） */
  #exemptThreads = new Set<string>();

  /** 当前是否处于暂停 */
  get paused(): boolean {
    return this.#gate !== undefined;
  }

  /** 标记一条线程豁免暂停（origin 为 osa 的委派线程注册） */
  exemptThread(threadId: string): void {
    if (threadId) {
      this.#exemptThreads.add(threadId);
    }
  }

  /** 取消豁免（线程结束/删除时清理） */
  unexemptThread(threadId: string): void {
    this.#exemptThreads.delete(threadId);
  }

  /** threadId 是否豁免 */
  isExempt(threadId?: string): boolean {
    return !!threadId && this.#exemptThreads.has(threadId);
  }

  /** 暂停持有者；未暂停时为 undefined */
  get holder(): string | undefined {
    return this.#gate ? this.#holder : undefined;
  }

  /** 本次暂停起始时刻（毫秒）；未暂停时为 undefined */
  get pausedAt(): number | undefined {
    return this.#gate ? this.#pausedAt : undefined;
  }

  /** 当前驻留中的运行数 */
  get activeHolds(): number {
    return this.#holds.size;
  }

  /** 已暂停时长（毫秒）；未暂停时为 0 */
  pausedForMs(now: number = Date.now()): number {
    return this.#gate ? Math.max(0, now - this.#pausedAt) : 0;
  }

  /**
   * 开启暂停（幂等）
   *
   * @param holder 持有者标识（窗口/入口）；缺省表示系统级
   * @returns 是否本次实际开启
   */
  pause(holder?: string): boolean {
    if (this.#gate) {
      return false;
    }
    this.#gate = createPauseGateLatch();
    this.#pausedAt = Date.now();
    this.#holder = holder;
    this.#notify(true);
    return true;
  }

  /** 解除暂停并唤醒全部驻留者；返回本次暂停时长（毫秒），未暂停时返回 undefined */
  resume(): number | undefined {
    const gate = this.#gate;
    if (!gate) {
      return undefined;
    }
    this.#gate = undefined;
    this.#holder = undefined;
    gate.release();
    this.#notify(false);
    return Date.now() - this.#pausedAt;
  }

  /**
   * 按持有者解除暂停
   *
   * @param holder 调用者标识；双方均有标识且不一致时拒绝
   * @returns 解除结果
   */
  resumeByHolder(holder?: string): 'ok' | 'not-paused' | 'holder-mismatch' {
    if (!this.#gate) {
      return 'not-paused';
    }
    if (holder && this.#holder && holder !== this.#holder) {
      return 'holder-mismatch';
    }
    this.resume();
    return 'ok';
  }

  /**
   * 持有者失效时强制释放（窗口销毁等）
   *
   * @param holder 失效的持有者标识
   * @returns 是否释放了暂停
   */
  releaseIfHolder(holder: string): boolean {
    if (!this.#gate) {
      return false;
    }
    if (this.#holder && this.#holder !== holder) {
      return false;
    }
    this.resume();
    return true;
  }

  /** 订阅状态变化；返回退订闭包 */
  subscribe(listener: PauseListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * 订阅状态变化（状态跳变监听）
   *
   * 与 `subscribe` 等价，保留该命名便于与宿主侧订阅契约直接对接。
   *
   * @param listener 状态监听
   * @returns 退订闭包
   */
  onChange(listener: PauseListener): () => void {
    return this.subscribe(listener);
  }

  /** 列出当前驻留记录（快照副本） */
  listHolds(): PauseHoldInfo[] {
    return [...this.#holds.values()];
  }

  /**
   * 驻留等待：暂停中等待恢复；单运行 abort 只解除本次等待
   *
   * 语义细节：
   * - 未暂停时立即返回（零开销）；
   * - abort 先到 → 立即返回，全局门保持暂停（其它运行继续冻结）；
   * - 恢复与「同刻再次暂停」竞态时重新驻留，不穿透。
   *
   * 入参支持两种写法：驻留选项对象，或直接传 `AbortSignal`。
   */
  async waitUntilResumed(options: PauseWaitOptions | AbortSignal = {}): Promise<void> {
    const normalized: PauseWaitOptions = isAbortSignal(options) ? { signal: options } : options;
    const { signal, boundary = 'model-call', threadId } = normalized;
    while (this.#gate) {
      // info 豁免线程（SA 委派）不驻留：IDE 侧暂停不打断 Super Agent 派来的任务
      if (this.isExempt(threadId)) {
        return;
      }
      if (signal?.aborted) {
        return;
      }
      const gate = this.#gate.promise;
      const holdId = this.#registerHold(boundary, threadId);
      try {
        await raceGateRelease(gate, signal);
      } finally {
        this.#holds.delete(holdId);
      }
    }
  }

  /** 登记一条驻留记录 */
  #registerHold(boundary: PauseBoundaryKind, threadId?: string): number {
    this.#holdSeq += 1;
    const holdId = this.#holdSeq;
    const info: PauseHoldInfo = threadId ? { holdId, boundary, threadId } : { holdId, boundary };
    this.#holds.set(holdId, info);
    return holdId;
  }

  /** 通知监听者（监听者异常不得影响门本身） */
  #notify(paused: boolean): void {
    for (const listener of this.#listeners) {
      try {
        listener(paused);
      } catch {
        // info 监听者异常仅记录不外抛：门状态优先于订阅方
      }
    }
  }
}

/** 进程级单例（主进程内所有 agent loop 共用） */
export const agentPauseGate = new AgentPauseGate();
