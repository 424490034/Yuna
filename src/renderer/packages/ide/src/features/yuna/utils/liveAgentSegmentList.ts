/**
 * liveAgentSegmentList — 块级增量段列表。
 *
 * 以块数组引用为主键缓存上帧输出：无变化帧直接返回上次数组（下游 memo 短路）；
 * 有 changed 集时只重算变化块段、按块→段映射拼接复用未变块段引用；引用变化退化全量重建。
 * 段对象自身的块级 WeakMap 缓存在 liveAgentBlocks.ts 内，未变块段生成天然命中。
 */
import {
	liveBlockToAssistantSegments,
	type LiveAgentBlocksState,
} from '../../../../../agent-chat/src/utils/liveAgentBlocks';

/** 块状态类型 re-export：ChatMarkdown 等消费方统一从本模块取增量入口与类型 */
export type { LiveAgentBlocksState } from '../../../../../agent-chat/src/utils/liveAgentBlocks';
import { finalizeAssistantSegmentsForRender, type AssistantSegment } from '../../../../../agent-chat/src/utils/agentChatSegments';
import type { TFunction } from '../../../../../agent-chat/src/i18n';

/** 上帧缓存：state 对象引用为主键（发布间多次渲染消费同一 committed 快照） */
type SegListCache = {
	/** 上次 state 引用（同引用 = 内容与变化集均未变，直接短路） */
	state: LiveAgentBlocksState;
	/** 上次块数组引用（增量路径主键） */
	blocks: LiveAgentBlocksState['blocks'];
	/** 上次语言（切换即全量重建） */
	t: TFunction;
	/** 上次各块段数组（段引用复用唯一来源；下标与块数组一一对应） */
	spans: AssistantSegment[][];
	/** 上次 finalize 后输出（短路时直接返回此引用） */
	finalized: AssistantSegment[];
};

/** 模块级单缓存：主对话流式 UI 同一时刻单实例渲染 */
let cache: SegListCache | null = null;

/** 全量重建 spans（每块调块级段生成，段对象经 WeakMap 缓存复用） */
function buildSpans(blocks: LiveAgentBlocksState['blocks'], t: TFunction): AssistantSegment[][] {
	const spans: AssistantSegment[][] = [];
	for (const block of blocks) {
		spans.push(liveBlockToAssistantSegments(block, t));
	}
	return spans;
}

/** 拼接 spans 并 finalize（透传段引用，输出数组新建） */
function spliceAndFinalize(spans: AssistantSegment[][]): AssistantSegment[] {
	const merged: AssistantSegment[] = [];
	for (const span of spans) {
		for (const segment of span) {
			merged.push(segment);
		}
	}
	return finalizeAssistantSegmentsForRender(merged);
}

/**
 * 块级增量段列表入口：同一 state 对象重复调用直接短路返回上帧输出；
 * 新 state 按 changed 集只重算变化块段；块数组引用变化或语言切换退化全量重建。
 */
export function liveBlocksToAssistantSegmentsIncremental(
	state: LiveAgentBlocksState,
	t: TFunction
): AssistantSegment[] {
	// 同一 state 对象（发布间多次渲染）→ 上帧输出原样返回
	if (cache && cache.state === state && cache.t === t) {
		return cache.finalized;
	}
	const changed = state.changed;
	// 增量：块数组引用相同且语言未变且有变化集
	if (cache && cache.blocks === state.blocks && cache.t === t && changed && changed.size > 0) {
		for (const index of changed) {
			const block = state.blocks[index];
			cache.spans[index] = block ? liveBlockToAssistantSegments(block, t) : [];
		}
		cache.finalized = spliceAndFinalize(cache.spans);
		cache.state = state;
		return cache.finalized;
	}
	// 全量：引用变化或语言切换
	const spans = buildSpans(state.blocks, t);
	const finalized = spliceAndFinalize(spans);
	cache = { state, blocks: state.blocks, t, spans, finalized };
	return finalized;
}
