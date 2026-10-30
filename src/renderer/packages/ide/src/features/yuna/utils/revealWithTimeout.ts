/**
 * 定位尝试状态机（与主流编辑器 selection-with-open 语义配套）：
 * 「rAF 持续尝试直到模型就绪；5 秒超时才放弃并告警」。
 * 替换旧「60 帧静默清空」——大文件/分组布局下模型就绪慢时跳转不再丢失。
 */

/** rAF/时钟抽象（测试可注入桩） */
export type RevealAttemptScheduler = {
	requestFrame: (cb: () => void) => number;
	cancelFrame: (id: number) => void;
	now: () => number;
};

/** 定位尝试目标（编辑器实例的模型就绪探测 + 定位应用） */
export type RevealAttemptTarget = {
	/** 模型是否就绪（非空且可定位） */
	isReady: () => boolean;
	/** 当前内容行数（未就绪时返回 0） */
	lineCount: () => number;
	/** 执行定位（选区/滚动/装饰）；返回 false 表示应用失败需重试 */
	apply: () => boolean;
	/**
	 * 钳制定位（可选）：目标行超出已加载完成的内容行数时，以钳制到末行的方式定位。
	 * 行数稳定检测判定内容不再增长后调用；缺省时该调用方保持旧行为（等超时放弃）。
	 */
	clampApply?: () => boolean;
};

/** 定位尝试结束回调（success=true 表示已应用；false 表示超时放弃） */
export type RevealAttemptDone = (success: boolean) => void;

/** 超时上限：超过该时长模型仍未就绪才放弃（毫秒） */
export const REVEAL_ATTEMPT_TIMEOUT_MS = 5000;

/** 行数稳定帧数阈值：连续该帧数行数未变化且仍不足目标行时，判定内容已加载完成 */
export const REVEAL_LINE_COUNT_STABLE_FRAMES = 4;

/**
 * 启动一次定位尝试循环：首帧立即尝试；模型未就绪则持续 rAF 重试，
 * 超过 5 秒才放弃（done(false)）。
 *
 * 行数稳定检测：未就绪期间行数连续 REVEAL_LINE_COUNT_STABLE_FRAMES 帧不变时，
 * 判定内容已加载完成（文件行数不足目标行且不再增长），调用 clampApply 以钳制到
 * 末行的方式定位，避免「点了不跳」干等超时；行数再次变化则重置计数继续等待。
 *
 * @param scheduler rAF/时钟（生产环境传 requestAnimationFrame/cancelAnimationFrame/performance.now）
 * @param target 定位目标（就绪探测 + 应用）
 * @param done 结束回调（成功/超时各回调一次）
 * @returns 取消句柄（effect 卸载/tab 切换时停止循环）
 */
export function revealWithTimeout(
	scheduler: RevealAttemptScheduler,
	target: RevealAttemptTarget,
	done: RevealAttemptDone,
): { cancel: () => void } {
	// 终止标记：成功/超时/取消后置位，帧回调不再执行
	let cancelled = false;
	// 当前挂起的帧回调 id（卸载时取消）
	let rafId = 0;
	// 循环起点时间（超时计算基准）
	const startedAt = scheduler.now();
	// 行数稳定帧计数（行数变化时重置）
	let stableFrames = 0;
	// 上一帧观测的行数（稳定检测基准）
	let lastLineCount = -1;
	/** 单帧尝试：就绪即应用并结束；未就绪但超时则放弃；行数稳定则钳制定位；否则继续下一帧 */
	const attempt = (): void => {
		if (cancelled) {
			return;
		}
		// 模型就绪且应用成功：结束（成功）
		if (target.isReady() && target.apply()) {
			cancelled = true;
			done(true);
			return;
		}
		// info 钳制定位：行数连续稳定（内容加载完成）且调用方支持钳制时收尾，不再干等超时
		if (target.clampApply) {
			const lc = target.lineCount();
			if (lc === lastLineCount) {
				stableFrames += 1;
			} else {
				stableFrames = 0;
				lastLineCount = lc;
			}
			if (stableFrames >= REVEAL_LINE_COUNT_STABLE_FRAMES && target.clampApply()) {
				cancelled = true;
				done(true);
				return;
			}
		}
		// 未就绪但已超时：放弃并告警（替代旧静默清空）
		if (scheduler.now() - startedAt >= REVEAL_ATTEMPT_TIMEOUT_MS) {
			cancelled = true;
			// eslint-disable-next-line no-console
			console.warn('[reveal] 定位等待超时（5s）：模型未就绪，放弃本次跳转');
			done(false);
			return;
		}
		// 未就绪且未超时：下一帧继续
		rafId = scheduler.requestFrame(attempt);
	};
	rafId = scheduler.requestFrame(attempt);
	return {
		cancel: () => {
			cancelled = true;
			scheduler.cancelFrame(rafId);
		},
	};
}
