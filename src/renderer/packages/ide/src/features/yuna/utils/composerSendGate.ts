import { segmentsTrimmedEmpty, type ComposerSegment } from '../../../../../agent-chat/src/utils/composerSegments';

/** 输入区发送门控参数 */
export interface ComposerSendGateParams {
	/** 全局默认模型是否已选 */
	hasSelectedModel: boolean;
	/** 当前会话模型覆盖（空串表示无覆盖） */
	threadModelId: string;
	/** 当前槽位的输入片段 */
	segments: ComposerSegment[];
}

/**
 * 输入区是否允许发送：模型来源（全局默认或会话覆盖）任一有效，且内容非空。
 * 会话模型覆盖有效时不受设置广播重读造成的全局默认短暂空窗影响。
 */
export function isComposerSendable(params: ComposerSendGateParams): boolean {
	// 是否存在任一有效模型来源
	const modelReady = params.hasSelectedModel || String(params.threadModelId ?? '').trim().length > 0;
	return modelReady && !segmentsTrimmedEmpty(params.segments);
}
