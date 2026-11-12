// info eval 后台作业运行时：按会话持有作业管理器，并把结算结果回推为 async-result 帧
// info 管理器随会话释放（dispose/淘汰）关停，避免后台作业脱离会话生命周期

import {
  AsyncJobManager,
  type AsyncJob,
  type AsyncJobDeliverySink,
} from '@oh-my-pi/pi-coding-agent/async';

import type { IdeToolWorkerToMainFrame } from '../protocol';

/** eval 后台作业运行时对外能力 */
export interface EvalAsyncJobRuntime {
  /** 取（或懒创建）指定会话的作业管理器 */
  getManager: (sessionKey: string) => AsyncJobManager;
  /** 释放会话：关停管理器并丢弃实例 */
  release: (sessionKey: string) => void;
}

/** 组装结算帧（作业快照缺失字段按运行时可观测值兜底） */
function buildAsyncResultFrame(
  sessionKey: string,
  jobId: string,
  text: string,
  job: AsyncJob | undefined,
): IdeToolWorkerToMainFrame {
  return {
    type: 'async-result',
    sessionKey,
    job: {
      id: jobId,
      type: job?.type ?? 'eval',
      status: job?.status ?? 'completed',
      ...(job?.startTime !== undefined ? { startTime: job.startTime } : {}),
      ...(job?.label ? { label: job.label } : {}),
    },
    text,
  };
}

/** eval 会话 shim 字段（eval 工具按这些字段归属后台作业与内核状态） */
export interface EvalSessionShim {
  /** 本会话后台作业管理器 */
  asyncJobManager: AsyncJobManager;
  /** 代理标识（后台作业归属键） */
  getAgentId: () => string;
  /** eval 执行会话标识 */
  getEvalSessionId: () => string;
  /** eval 内核归属标识 */
  getEvalKernelOwnerId: () => string;
}

/** 组装 eval 会话 shim（管理器与三个标识统一指向会话键） */
export function createEvalSessionShim(
  sessionKey: string,
  runtime: EvalAsyncJobRuntime,
): EvalSessionShim {
  return {
    asyncJobManager: runtime.getManager(sessionKey),
    getAgentId: () => sessionKey,
    getEvalSessionId: () => sessionKey,
    getEvalKernelOwnerId: () => sessionKey,
  };
}

/** 创建 eval 后台作业运行时（帧写出由宿主注入，便于单测观测） */
export function createEvalAsyncJobRuntime(
  send: (frame: IdeToolWorkerToMainFrame) => void,
): EvalAsyncJobRuntime {
  /** 会话作业管理器表 */
  const managers = new Map<string, AsyncJobManager>();

  /** 取（或懒创建）会话管理器并注册结果投递 sink */
  const getManager = (sessionKey: string): AsyncJobManager => {
    const existing = managers.get(sessionKey);
    if (existing) return existing;
    // info 上游构造器要求显式 options（缺省解构即报错）：投递走 owner sink，无需全局 complete 回调
    const manager = new AsyncJobManager({});
    const sink: AsyncJobDeliverySink = (jobId, text, job) => {
      send(buildAsyncResultFrame(sessionKey, jobId, text, job));
    };
    manager.registerDeliverySink(sessionKey, sink);
    managers.set(sessionKey, manager);
    return manager;
  };

  /** 释放会话管理器（后台作业随会话结束关停，失败不影响会话释放） */
  const release = (sessionKey: string): void => {
    const manager = managers.get(sessionKey);
    if (!manager) return;
    managers.delete(sessionKey);
    void manager.dispose().catch(() => undefined);
  };

  return { getManager, release };
}
