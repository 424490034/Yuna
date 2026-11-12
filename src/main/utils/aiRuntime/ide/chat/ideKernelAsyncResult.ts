/**
 * worker 后台作业结果投递：把 async-result 帧转换为会话系统事件消息。
 * 复用常驻服务完成通知通道（豁免对话代次），来源线程已删除时直接丢弃。
 */

import type { IdeAsyncResultFrame } from '../../../ai/tools/ide/protocol';
import type { IdeAsyncJobType } from './asyncJobManagerCore';
import { enqueueServiceCompletion, isIdeThreadKnown } from './ideAsyncJobs';

/** 作业类型归一（当前回推 eval 作业；未识别的类型按后台命令展示） */
function normalizeAsyncJobType(value: string): IdeAsyncJobType {
  return value === 'eval' ? 'eval' : 'bash';
}

/** 作业状态归一（结算帧仅完成/失败两态；取消按失败展示） */
function normalizeAsyncJobStatus(value: string): 'completed' | 'failed' {
  return value === 'completed' ? 'completed' : 'failed';
}

/**
 * 投递 worker 后台作业结果到会话消息流。
 * @param frame worker 结算帧
 * @returns 是否已入队
 */
export async function deliverKernelAsyncResult(
  frame: IdeAsyncResultFrame,
): Promise<boolean> {
  if (!isIdeThreadKnown(frame.sessionKey)) {
    return false;
  }
  return enqueueServiceCompletion({
    jobId: frame.job.id,
    threadId: frame.sessionKey,
    type: normalizeAsyncJobType(frame.job.type),
    ...(frame.job.label ? { label: frame.job.label } : {}),
    status: normalizeAsyncJobStatus(frame.job.status),
    startTime: frame.job.startTime ?? Date.now(),
    result: frame.text,
  });
}
