/**
 * 启动域动作 — 会话记录、快照构造、进程裁剪与 start/stop/list 调度。
 */

import {
  LaunchBroker,
  type LaunchExitResult,
  type LaunchProcess,
  type LaunchProviderPolicy,
} from '../../../../aiRuntime/ide/launch/launchBrokerCore';
import {
  LAUNCH_MAX_ARGS,
  LAUNCH_MAX_TIMEOUT_MS,
  mapLaunchError,
  readLaunchInput,
} from './launchInput';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
} from './types';
import { readOptionalString, readRequiredString } from './support';

/** 保留的启动记录上限 */
const LAUNCH_MAX_RETAINED = 50;

/** 启动记录 */
interface LaunchWriteRecord {
  /** 归属标识 */
  owner: string;
  /** 进程句柄 */
  process: LaunchProcess;
}

/** 启动快照 */
interface LaunchWriteSnapshot {
  /** 启动标识 */
  id: string;
  /** 归属标识 */
  owner: string;
  /** 提供方标识 */
  providerId: string;
  /** 子进程 pid */
  pid: number | undefined;
  /** 进程状态 */
  status: string;
  /** 是否仍在运行 */
  running: boolean;
  /** 工作目录 */
  cwd: string;
  /** 可执行命令 */
  command: string;
  /** 参数列表 */
  args: string[];
  /** 标准输出尾部 */
  stdout: string;
  /** 标准错误尾部 */
  stderr: string;
  /** 启动时间毫秒 */
  startedAt: number;
  /** 运行时长毫秒 */
  durationMs: number;
  /** 退出结果 */
  result?: LaunchExitResult;
}

/** 进程内启动记录表 */
const launches = new Map<string, LaunchWriteRecord>();

/** 构造启动快照 */
function toSnapshot(record: LaunchWriteRecord): LaunchWriteSnapshot {
  /** 进程句柄 */
  const processHandle = record.process;
  /** 已结算的退出结果 */
  const result = processHandle.result;
  return {
    id: processHandle.id,
    owner: record.owner,
    providerId: processHandle.request.providerId,
    pid: processHandle.pid,
    status: processHandle.status,
    running: processHandle.running,
    cwd: processHandle.request.cwd,
    command: processHandle.request.command,
    args: [...processHandle.request.args],
    stdout: processHandle.stdout,
    stderr: processHandle.stderr,
    startedAt: processHandle.startedAt,
    durationMs: result?.durationMs ?? Date.now() - processHandle.startedAt,
    ...(result === undefined ? {} : { result: { ...result } }),
  };
}

/** 裁剪已结束的历史记录 */
function pruneLaunches(): void {
  if (launches.size <= LAUNCH_MAX_RETAINED) {
    return;
  }
  /** 已结束的记录 */
  const finished = [...launches.entries()]
    .filter(([, record]) => !record.process.running)
    .sort((left, right) => left[1].process.startedAt - right[1].process.startedAt);
  for (const [id] of finished) {
    if (launches.size <= LAUNCH_MAX_RETAINED) {
      break;
    }
    launches.delete(id);
  }
}

/** 启动真实进程 */
function startLaunch(context: Phase7DomainContext): Record<string, unknown> {
  /** 已校验的启动输入 */
  const input = readLaunchInput(context.payload);
  if (input.launchId !== undefined && launches.has(input.launchId)) {
    throw new Phase7RuntimeDomainError(
      'invalid-payload',
      `launchId already exists: ${input.launchId}`,
    );
  }
  /** 提供方白名单策略 */
  const provider: LaunchProviderPolicy = {
    id: input.providerId,
    kind: 'terminal',
    executable: input.executable,
    maxArgs: LAUNCH_MAX_ARGS,
    maxTimeoutMs: LAUNCH_MAX_TIMEOUT_MS,
  };
  /** 安全启动代理 */
  const broker = new LaunchBroker({
    providers: [provider],
    defaultCwd: input.cwd,
    defaultTimeoutMs: input.timeoutMs,
    supportedKinds: ['terminal'],
  });
  try {
    /** 已启动进程 */
    const launched = broker.start(
      {
        providerId: input.providerId,
        command: input.executable,
        args: input.args,
        cwd: input.cwd,
        env: context.payload.env,
        timeoutMs: input.timeoutMs,
      },
      input.launchId,
    );
    launches.set(launched.id, { owner: input.owner, process: launched });
    void launched.wait().then(() => pruneLaunches()).catch(() => undefined);
    return {
      domain: 'launch',
      launch: toSnapshot({ owner: input.owner, process: launched }),
    };
  } catch (error) {
    throw mapLaunchError(error);
  }
}

/** 列举启动记录 */
function listLaunches(context: Phase7DomainContext): Record<string, unknown> {
  /** 归属过滤条件 */
  const owner = readOptionalString(context.payload, 'owner');
  /** 全部启动快照 */
  const processes = [...launches.values()]
    .filter((record) => owner === undefined || record.owner === owner)
    .map(toSnapshot);
  return {
    domain: 'launch',
    activeCount: processes.filter((snapshot) => snapshot.running).length,
    processes,
  };
}

/** 停止指定启动 */
async function stopLaunch(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 启动标识 */
  const launchId = readRequiredString(context.payload, 'launchId');
  /** 命中的启动记录 */
  const record = launches.get(launchId);
  if (!record) {
    throw new Phase7RuntimeDomainError('invalid-payload', `unknown launch id: ${launchId}`);
  }
  await record.process.stop();
  return { domain: 'launch', launch: toSnapshot(record) };
}

/** 启动域动作表 */
export const launchActions: Record<string, Phase7DomainAction> = {
  status: listLaunches,
  health: listLaunches,
  list: listLaunches,
  start: startLaunch,
  stop: stopLaunch,
};
