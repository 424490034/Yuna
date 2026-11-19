/**
 * waitKernelDelivery — 任务目标选择与结果投递四态（纯逻辑）。
 */

import { formatWaitDuration } from './waitKernelFormat';

/** 后台作业等待视图 */
export interface WaitJobView {
	/** 任务 id */
	id: string;
	/** 任务状态 */
	status: 'running' | 'completed' | 'failed' | 'cancelled';
	/** 任务标签 */
	label: string;
	/** 完成结果文本 */
	resultText?: string;
	/** 失败原因文本 */
	errorText?: string;
	/** 结果是否已投递/消费 */
	delivered?: boolean;
	/** 结算时刻（毫秒；running 时缺省） */
	settledAtMs?: number;
	/** 进入本次调用时是否仍有排队中的完成推送 */
	deliveryPending?: boolean;
}

/** 投递四态：结果如何到达本次调用方 */
export type WaitDeliveryState = 'consumed' | 'delivered-now' | 'snapshot-handover' | 'late';

/** 投递四态判定事实 */
export interface WaitDeliveryFacts {
	/** 进入本次调用时任务是否已结算 */
	settledAtEntry: boolean;
	/** 进入本次调用时结果是否已被消费 */
	deliveredAtEntry: boolean;
	/** 进入本次调用时是否仍有排队中的完成推送 */
	deliveryPending: boolean;
	/** 本次快照是否取代了排队中的完成推送 */
	deliverySuperseded?: boolean;
	/** 任务结算时刻（毫秒） */
	settledAtMs?: number;
	/** 本次调用开始时刻（毫秒） */
	startedAtMs: number;
}

/** 投递文案 */
export interface WaitDeliveryLabel {
	/** 四态 */
	state: WaitDeliveryState;
	/** 面向模型的单行说明 */
	line: string;
}

/**
 * 选择本次 wait 的目标：
 * - 指定 jobId：命中即返回（含已结算/已消费，供调用方直接回报状态）；
 * - 未指定：返回全部运行中 + 已结算未消费任务（已投递结果不再重复等待）。
 * @param jobs 当前线程作业视图
 * @param jobId 可选指定任务 id
 * @returns 目标列表（保持输入顺序）
 */
export function resolveWaitTargets(jobs: readonly WaitJobView[], jobId?: string): WaitJobView[] {
	const id = jobId?.trim();
	if (id) {
		return jobs.filter((job) => job.id === id);
	}
	return jobs.filter(
		(job) => job.status === 'running' || (job.status !== 'cancelled' && job.delivered !== true),
	);
}

/** 目标中可立即消费的已结算结果 id（completed/failed 且未投递） */
export function selectConsumableWaitJobIds(targets: readonly WaitJobView[]): string[] {
	return targets
		.filter(
			(job) =>
				(job.status === 'completed' || job.status === 'failed') &&
				job.delivered !== true,
		)
		.map((job) => job.id);
}

/** 目标中是否已有结算结果（running 之外均算结算） */
export function hasSettledWaitTarget(targets: readonly WaitJobView[]): boolean {
	return targets.some((job) => job.status !== 'running');
}

/**
 * 判定投递四态：入口已消费 / 本次调用送达 / 快照接管排队推送 / 迟交付。
 * @param facts 判定事实
 * @returns 四态
 */
export function resolveWaitDeliveryState(facts: WaitDeliveryFacts): WaitDeliveryState {
	if (facts.deliveredAtEntry) {
		return 'consumed';
	}
	if (!facts.settledAtEntry) {
		return 'delivered-now';
	}
	if (facts.deliveryPending || facts.deliverySuperseded === true) {
		return 'snapshot-handover';
	}
	return 'late';
}

/**
 * 生成单个已结算任务的投递说明。
 * @param facts 判定事实
 * @returns 四态与说明文案
 */
export function formatWaitDeliveryLabel(facts: WaitDeliveryFacts): WaitDeliveryLabel {
	const state = resolveWaitDeliveryState(facts);
	const ageMs =
		facts.settledAtMs !== undefined && facts.startedAtMs > facts.settledAtMs
			? facts.startedAtMs - facts.settledAtMs
			: undefined;
	const before = ageMs === undefined ? '' : ` (it finished ${formatWaitDuration(ageMs)} before this call)`;
	const tail = ageMs === undefined ? '' : ` — it had already finished ${formatWaitDuration(ageMs)} before this call`;
	switch (state) {
		case 'consumed':
			return { state, line: 'Delivery: already delivered or recovered.' };
		case 'delivered-now':
			return {
				state,
				line: 'Delivery: delivered by this wait — it finished while you were waiting.',
			};
		case 'snapshot-handover':
			return {
				state,
				line:
					`Delivery: handed over by this snapshot${before} — ` +
					'this snapshot superseded its queued completion push, so no duplicate result follows.',
			};
		case 'late':
		default:
			return {
				state: 'late',
				line: `Delivery: not auto-delivered; recovered by this snapshot${tail}.`,
			};
	}
}
