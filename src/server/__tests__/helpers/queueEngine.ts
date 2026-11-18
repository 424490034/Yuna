import {
  Aria2RpcError,
  type Aria2RpcClient,
} from '../../core/aria2RpcClient';
import type { Aria2TaskRaw } from '../../core/taskMapper';
import { createFakeRpc, type FakeRpcCall } from './fakeRpc';

/** 队列引擎任务状态 */
export type QueueEngineStatus =
  | 'active'
  | 'waiting'
  | 'paused'
  | 'complete'
  | 'error'
  | 'removed';

/** 队列引擎初始任务 */
export interface QueueEngineTask {
  /** 任务 ID */
  gid: string;
  /** 初始状态 */
  status: QueueEngineStatus;
}

/** 队列引擎初始化参数 */
export interface QueueEngineInit {
  /** 按等待队列顺序排列的任务，活动与已停止任务按状态归类 */
  tasks: QueueEngineTask[];
}

/** 队列引擎测试句柄 */
export interface QueueEngineHarness {
  /** 供下载核心使用的 RPC 客户端 */
  rpc: Aria2RpcClient;
  /** 假 RPC 方法与调用记录 */
  fake: ReturnType<typeof createFakeRpc>;
  /** 当前等待队列（含暂停任务） */
  queue: () => string[];
  /** 当前活动任务 */
  active: () => string[];
  /** 读取单个任务状态 */
  statusOf: (gid: string) => QueueEngineStatus | undefined;
  /** 读取全部任务状态 */
  statuses: () => Record<string, QueueEngineStatus>;
  /** 读取调用记录 */
  calls: () => FakeRpcCall[];
}

/** 已停止任务状态 */
const STOPPED_STATUSES: ReadonlySet<QueueEngineStatus> = new Set([
  'complete',
  'error',
  'removed',
]);

/**
 * 创建带可变等待队列与状态机的假 aria2 引擎
 * 复用 fakeRpc 的方法记录，仅覆盖队列调度相关方法
 * @param init 初始任务
 * @returns 队列引擎测试句柄
 */
export const createQueueEngine = (
  init: QueueEngineInit,
): QueueEngineHarness => {
  /** 任务状态表 */
  const statuses = new Map<string, QueueEngineStatus>();
  /** 活动任务顺序 */
  const active: string[] = [];
  /** 等待队列顺序，含暂停任务 */
  const queue: string[] = [];
  /** 已停止任务顺序 */
  const stopped: string[] = [];

  init.tasks.forEach((task) => {
    statuses.set(task.gid, task.status);
    if (task.status === 'active') {
      active.push(task.gid);
      return;
    }
    if (STOPPED_STATUSES.has(task.status)) {
      stopped.push(task.gid);
      return;
    }
    queue.push(task.gid);
  });

  /** 按当前状态构造原始任务 */
  const rawFor = (gid: string): Aria2TaskRaw => {
    const status = statuses.get(gid);
    if (!status) {
      throw new Aria2RpcError(`GID ${gid} is not found`);
    }
    return { gid, status };
  };

  /** 读取任务状态 */
  const requireStatus = (gid: string): QueueEngineStatus => {
    const status = statuses.get(gid);
    if (!status) {
      throw new Aria2RpcError(`GID ${gid} is not found`);
    }
    return status;
  };

  const fake = createFakeRpc({
    active: init.tasks
      .filter((task) => task.status === 'active')
      .map((task) => ({ gid: task.gid, status: 'active' })),
    waiting: init.tasks
      .filter((task) => task.status === 'waiting' || task.status === 'paused')
      .map((task) => ({ gid: task.gid, status: task.status })),
    stopped: init.tasks
      .filter((task) => STOPPED_STATUSES.has(task.status))
      .map((task) => ({ gid: task.gid, status: task.status })),
  });

  fake.tellActive.mockImplementation(async () => active.map(rawFor));

  fake.tellWaiting.mockImplementation(async (offset: number, num: number) => {
    const start = Math.max(0, offset);
    return queue.slice(start, start + num).map(rawFor);
  });

  fake.tellStopped.mockImplementation(async () => stopped.map(rawFor));

  fake.tellStatus.mockImplementation(async (gid: string) => rawFor(gid));

  fake.changePosition.mockImplementation(
    async (gid: string, pos: number, how: string) => {
      const index = queue.indexOf(gid);
      const status = requireStatus(gid);
      if (index < 0 || (status !== 'waiting' && status !== 'paused')) {
        throw new Aria2RpcError(`GID ${gid} is not in waiting queue`);
      }
      const destination =
        how === 'POS_SET'
          ? pos
          : how === 'POS_END'
            ? queue.length - 1 + pos
            : index + pos;
      const clamped = Math.max(
        0,
        Math.min(queue.length - 1, destination),
      );
      queue.splice(index, 1);
      queue.splice(clamped, 0, gid);
      return clamped;
    },
  );

  fake.forcePause.mockImplementation(async (gid: string) => {
    const status = requireStatus(gid);
    if (status === 'active') {
      const index = active.indexOf(gid);
      if (index >= 0) {
        active.splice(index, 1);
      }
      statuses.set(gid, 'paused');
      queue.unshift(gid);
      return gid;
    }
    if (status === 'waiting') {
      statuses.set(gid, 'paused');
      return gid;
    }
    if (status === 'paused') {
      return gid;
    }
    // 已停止任务不可暂停，状态保持不变
    throw new Aria2RpcError(`GID ${gid} cannot be paused`);
  });

  fake.unpause.mockImplementation(async (gid: string) => {
    const status = requireStatus(gid);
    if (status === 'paused') {
      statuses.set(gid, 'waiting');
      return gid;
    }
    if (status === 'waiting' || status === 'active') {
      return gid;
    }
    // 已停止任务不可恢复，状态保持不变
    throw new Aria2RpcError(`GID ${gid} cannot be unpaused`);
  });

  fake.pauseAll.mockImplementation(async () => {
    const pausedActive = [...active];
    active.splice(0, active.length);
    pausedActive.forEach((gid) => {
      statuses.set(gid, 'paused');
    });
    queue.unshift(...pausedActive);
    queue.forEach((gid) => {
      if (statuses.get(gid) === 'waiting') {
        statuses.set(gid, 'paused');
      }
    });
    return 'OK';
  });

  fake.unpauseAll.mockImplementation(async () => {
    queue.forEach((gid) => {
      if (statuses.get(gid) === 'paused') {
        statuses.set(gid, 'waiting');
      }
    });
    return 'OK';
  });

  fake.getGlobalStat.mockImplementation(async () => ({
    downloadSpeed: '0',
    uploadSpeed: '0',
    numActive: String(active.length),
    numWaiting: String(queue.length),
    numStopped: String(stopped.length),
    numStoppedTotal: String(stopped.length),
  }));

  return {
    rpc: fake.rpc,
    fake,
    queue: () => [...queue],
    active: () => [...active],
    statusOf: (gid: string) => statuses.get(gid),
    statuses: () => Object.fromEntries(statuses),
    calls: () => [...fake.calls],
  };
};
