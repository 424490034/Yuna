// info 桌面会话测试替身：上游监督器替身与最小会话夹具（供桌面会话相关用例共用）
// info 上游监督器不在主仓依赖树内，故以内核替身驱动行为

import type { CapabilityToolSession } from '../../capabilityToolTypes';

/** 监督器替身行为开关（测试驱动） */
export const mockSupervisor = {
  /** 实例计数 */
  instances: 0,
  /** run 调用记录 */
  runs: [] as Array<{ code: string; timeoutMs: number }>,
  /** capabilities 调用次数 */
  capabilityCalls: 0,
  /** close 调用次数 */
  closeCalls: 0,
  /** 最近一次构造传入的 worker 工厂（桌面 worker 拉起入口） */
  lastCreateWorker: null as (() => unknown) | null,
  /** 最近一次构造传入的超时配置 */
  lastTimeouts: null as { startMs?: number; closeMs?: number } | null,
};

/** 上游监督器替身（实现控制器最小行为面） */
export class MockComputerSupervisor {
  constructor(
    readonly session: unknown,
    readonly createWorker?: unknown,
    readonly timeouts?: unknown,
    readonly callSessionTool?: unknown,
  ) {
    mockSupervisor.instances += 1;
    mockSupervisor.lastCreateWorker =
      typeof createWorker === 'function' ? (createWorker as () => unknown) : null;
    mockSupervisor.lastTimeouts =
      typeof timeouts === 'object' && timeouts !== null
        ? (timeouts as { startMs?: number; closeMs?: number })
        : null;
  }

  /** 执行脚本 */
  async run(code: string, timeoutMs: number): Promise<unknown> {
    mockSupervisor.runs.push({ code, timeoutMs });
    return { displays: [], returnValue: 1, screenshots: [] };
  }

  /** 读取能力 */
  async capabilities(): Promise<unknown> {
    mockSupervisor.capabilityCalls += 1;
    return { backend: 'test' };
  }

  /** 关闭会话 */
  async close(): Promise<void> {
    mockSupervisor.closeCalls += 1;
  }
}

/** 构造最小能力会话（单测用） */
export function makeSession(): CapabilityToolSession {
  return {
    cwd: process.cwd(),
    hasUI: false,
    settings: {},
    getSessionFile: () => null,
    getSessionSpawns: () => null,
    getSessionId: () => 'session-test',
  };
}

/** 构造合法桌面会话快照（上游四个必填字段齐备） */
export function makeSnapshot() {
  return {
    cwd: process.cwd(),
    sessionId: 'session-test',
    captureMaxWidth: 1280,
    captureMaxHeight: 896,
    display: 'all',
    readOnly: true,
  };
}
