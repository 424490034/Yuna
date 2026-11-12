// info 桌面会话控制器：对外提供脚本执行 / 能力读取 / 关闭，生命周期编排委托独立模块
// info 只读快照原样透传，不改动只读分档与审批语义

import type { IdeComputerRunOk } from '@oh-my-pi/pi-coding-agent/tools/computer';

import type { CapabilityToolSession } from './capabilityToolTypes';
import type { DesktopSessionSnapshot } from './computerDesktopWorker';
import {
  ComputerSessionLifecycle,
  type DesktopSessionOptions,
} from './computerSessionLifecycle';
import {
  resolveComputerSessionTimeouts,
  withTimeout,
  type ComputerSessionTimeouts,
} from './computerSessionTimeout';

// info 对外保持既有导入面：快照、超时常量与监督器契约集中维护在各自模块
export { COMPUTER_SESSION_DEFAULT_TIMEOUTS } from './computerSessionTimeout';
export type { ComputerSessionTimeouts } from './computerSessionTimeout';
export type {
  DesktopSessionSnapshot,
  DesktopSessionSupervisor,
  DesktopSessionSupervisorFactory,
} from './computerDesktopWorker';
export {
  ComputerSessionRestartingError,
  ComputerSessionUnavailableError,
  type DesktopSessionOptions,
} from './computerSessionLifecycle';

/** 桌面会话控制器（包装上游监督器：按需重建 + 有限次数崩溃恢复 + 有界超时） */
export class DesktopSessionController {
  /** 超时预算 */
  readonly #timeouts: ComputerSessionTimeouts;

  /** 会话生命周期 */
  readonly #lifecycle: ComputerSessionLifecycle;

  constructor(session: CapabilityToolSession, options: DesktopSessionOptions = {}) {
    // info 超时预算与生命周期使用同一份规整结果
    this.#lifecycle = new ComputerSessionLifecycle(session, options);
    this.#timeouts = resolveComputerSessionTimeouts(options.timeouts);
  }

  /** 是否处于关闭待重建态 */
  isClosed(): boolean {
    return this.#lifecycle.isClosed();
  }

  /** 执行脚本并返回运行结果 */
  async run(
    code: string,
    timeoutMs: number,
    snapshot: DesktopSessionSnapshot,
    signal?: AbortSignal,
  ): Promise<IdeComputerRunOk> {
    const { supervisor, generation } = await this.#lifecycle.acquire();
    try {
      const result = await withTimeout(
        supervisor.run(code, timeoutMs, snapshot, signal),
        timeoutMs + this.#timeouts.runGraceMs,
        '桌面脚本执行超时',
      );
      return result as IdeComputerRunOk;
    } catch (error) {
      throw this.#lifecycle.toInvocationError(error, generation);
    }
  }

  /** 读取桌面能力 */
  async capabilities(snapshot: DesktopSessionSnapshot, signal?: AbortSignal): Promise<unknown> {
    const { supervisor, generation } = await this.#lifecycle.acquire();
    try {
      return await withTimeout(
        supervisor.capabilities(snapshot, signal),
        this.#timeouts.capabilitiesMs,
        '读取桌面能力超时',
      );
    } catch (error) {
      throw this.#lifecycle.toInvocationError(error, generation);
    }
  }

  /** 关闭桌面会话（幂等；关闭超时不阻塞退出） */
  async close(): Promise<void> {
    await this.#lifecycle.close();
  }
}

/** 创建桌面会话控制器 */
export function createDesktopController(
  session: CapabilityToolSession,
  options?: DesktopSessionOptions,
): DesktopSessionController {
  return new DesktopSessionController(session, options);
}
