/**
 * serviceNotification — 常驻服务完成通知的落库接线。
 *
 * 守护进程推送完成事件 → 校验来源线程仍存在 → 复用既有系统事件投递通道落库。
 * 服务完成通知**不受对话代次约束**（服务跨对话边界存活，对话重写后仍需送达）。
 */

import { enqueueServiceCompletion, isIdeThreadKnown } from '../../chat/ideAsyncJobs';
import { shouldDeliverCompletion } from './completionCore';
import type { DaemonCompletionNotification } from './protocolTypes';

/** 线程存在性判定（由调用方注入：主进程持有线程表） */
export type ThreadExistsProbe = (threadId: string) => boolean;

/** 完成通知的处理结果 */
export type ServiceNotificationOutcome = {
	/** 是否已投递 */
	delivered: boolean;
	/** 未投递原因 */
	reason?: 'thread-missing' | 'enqueue-failed';
};

/**
 * 处理一条常驻服务完成通知。
 * @param notification 完成事件
 * @param threadExists 线程存在性判定（缺省用宿主装配的判据）
 * @returns 处理结果
 */
export async function handleServiceCompletion(
	notification: DaemonCompletionNotification,
	threadExists: ThreadExistsProbe = isIdeThreadKnown,
): Promise<ServiceNotificationOutcome> {
	const threadId = notification.owner;
	if (!shouldDeliverCompletion(threadExists(threadId))) {
		return { delivered: false, reason: 'thread-missing' };
	}
	const daemon = notification.daemon;
	const exited = daemon.exitCode === undefined ? 'exited' : `exited with code ${daemon.exitCode}`;
	const result = `persistent service "${daemon.name}" ${exited}.`;
	const delivered = await enqueueServiceCompletion({
		jobId: notification.completionId,
		threadId,
		type: 'bash',
		label: daemon.name,
		status: daemon.state === 'failed' ? 'failed' : 'completed',
		startTime: daemon.startedAt,
		result,
	});
	return delivered ? { delivered: true } : { delivered: false, reason: 'enqueue-failed' };
}
