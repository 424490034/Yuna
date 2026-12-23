/**
 * 流式尾部渲染指纹判等：仅在影响输出的数据变化时重建尾部节点。
 *
 * 思考心跳等周期性重渲染若数据未变，指纹判等直接复用上次节点，避免整条尾部重建。
 */

/** 尾部渲染指纹：覆盖影响尾部输出的全部数据 */
export interface LiveTailFrameData {
	variant: string; // 渲染变体
	composerMode: string; // 输入模式
	awaitingReply: boolean; // 是否等待回复
	awaitingAsyncWork: boolean; // 是否只剩后台任务
	agentStreaming: boolean; // 是否 agent/plan 流式
	hasActiveSubAgent: boolean; // 是否有活跃子代理
	workspace: string | null; // 工作区根
	focusFillPx: number; // 补高像素
	thoughtPhase: string; // 思考阶段
	thoughtElapsed: number; // 量化后的思考耗时
	thoughtStreamingThinking: string; // 实时思考文本
	streaming: string; // 流式正文
	streamingThinking: string; // 流式思考
	requestStatus: string | null; // 请求诊断状态补充文案
	toolPreview: unknown; // 工具预览（按引用判等）
	liveBlocks: unknown; // 实时块状态（按引用判等）
	revertedFiles: unknown; // 回退文件集（按引用判等）
	revertedChangeKeys: unknown; // 回退变更键集（按引用判等）
	callbacks: readonly unknown[]; // 尾部回调，按引用判等避免旧闭包
}

/** 比较两帧数据是否等价；等价时跳过尾部重建 */
export function isSameLiveTailFrame(prev: LiveTailFrameData, next: LiveTailFrameData): boolean {
	if (
		prev.variant !== next.variant ||
		prev.composerMode !== next.composerMode ||
		prev.awaitingReply !== next.awaitingReply ||
		prev.awaitingAsyncWork !== next.awaitingAsyncWork ||
		prev.agentStreaming !== next.agentStreaming ||
		prev.hasActiveSubAgent !== next.hasActiveSubAgent ||
		prev.workspace !== next.workspace ||
		prev.focusFillPx !== next.focusFillPx ||
		prev.thoughtPhase !== next.thoughtPhase ||
		prev.thoughtElapsed !== next.thoughtElapsed ||
		prev.thoughtStreamingThinking !== next.thoughtStreamingThinking ||
		prev.streaming !== next.streaming ||
		prev.streamingThinking !== next.streamingThinking ||
		prev.requestStatus !== next.requestStatus
	) {
		return false;
	}
	if (
		!Object.is(prev.toolPreview, next.toolPreview) ||
		!Object.is(prev.liveBlocks, next.liveBlocks) ||
		!Object.is(prev.revertedFiles, next.revertedFiles) ||
		!Object.is(prev.revertedChangeKeys, next.revertedChangeKeys)
	) {
		return false;
	}
	if (prev.callbacks.length !== next.callbacks.length) {
		return false;
	}
	for (let index = 0; index < prev.callbacks.length; index += 1) {
		if (!Object.is(prev.callbacks[index], next.callbacks[index])) {
			return false;
		}
	}
	return true;
}

/** 量化思考耗时：10 秒内一位小数，之后整秒，与可见文本精度一致 */
export function quantizeThoughtElapsed(seconds: number): number {
	const safe = Math.max(0, seconds);
	return safe < 10 ? Math.round(safe * 10) / 10 : Math.round(safe);
}
