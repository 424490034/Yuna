/**
 * cordisAgentMessaging — 插件向 IDE 会话编程发消息的桥接层。
 *
 * 背景：DSH 的 `Agent.followup|steer|inject` 是「向运行中的 agent 投递消息」的编程面。
 * IDE 的会话驱动不是 cordis agent，因此由宿主提供等价语义：
 *
 *   - `inject`  → 投递到下一 step 的附加上下文（不唤醒会话）
 *   - `steer`   → 投递为下一步的插话文本，并唤醒在该线程等待的竞速门
 *   - `followup`→ 投递为下一轮的用户消息（唤醒条件是用户真的发起下一轮）
 *
 * 约束：
 *   - 本层只入队，不触发模型调用：IDE 轮次生命周期始终由用户/事件循环掌控
 *   - 无活动会话作用域时投递被丢弃（与 DSH「空闲 agent 保留到下次唤醒」语义的差异点）
 *   - 三条通道复用既有队列，避免引入第二套消息缓存
 */
import {
  buildHookContextScopeKey,
  enqueueHookAdditionalContext,
} from '../../hooks/hookContextCore';
import { enqueueThreadStepReport } from '../../chat/taskStepReportInbox';
import { fireSteer } from '../../chat/ideAsyncJobs';

/** 投递方式（与 DSH Agent 编程面一致） */
export type CordisAgentDeliveryMode = 'followup' | 'steer' | 'inject';

/** 投递请求 */
export interface CordisAgentDeliveryRequest {
  /** 目标会话线程 id */
  threadId: string;
  /** 投递方式 */
  mode: CordisAgentDeliveryMode;
  /** 消息正文 */
  text: string;
  /** 投递来源（写入上下文时标注来源） */
  source?: string;
}

/** 投递结果 */
export interface CordisAgentDeliveryResult {
  /** 是否成功入队 */
  delivered: boolean;
  /** 未投递原因 */
  reason?: string;
}

/**
 * 向 IDE 会话投递一条插件消息
 *
 * @param request 投递请求
 * @returns 投递结果
 */
export function deliverCordisAgentMessage(
  request: CordisAgentDeliveryRequest,
): CordisAgentDeliveryResult {
  const body = typeof request.text === 'string' ? request.text.trim() : '';
  if (!request.threadId) {
    return { delivered: false, reason: 'missing threadId' };
  }
  if (!body) {
    return { delivered: false, reason: 'empty message' };
  }
  const labelled = request.source ? `【插件消息 ${request.source}】\n${body}` : body;
  switch (request.mode) {
    case 'inject':
      // info 附加上下文：只进下一 step，不唤醒会话
      enqueueHookAdditionalContext(buildHookContextScopeKey({ threadId: request.threadId }), [
        labelled,
      ]);
      return { delivered: true };
    case 'steer':
      // info 插话：入步骤报告队列 + 唤醒该线程在等的工具竞速门
      enqueueThreadStepReport(request.threadId, labelled);
      fireSteer(request.threadId);
      return { delivered: true };
    case 'followup':
      // info 后续轮：入同一收件箱，下一次 prepareStep 作为用户消息注入
      enqueueThreadStepReport(request.threadId, labelled);
      return { delivered: true };
    default:
      return { delivered: false, reason: `unknown delivery mode "${String(request.mode)}"` };
  }
}
