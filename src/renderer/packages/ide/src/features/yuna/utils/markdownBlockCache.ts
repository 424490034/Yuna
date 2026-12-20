/**
 * 聊天 markdown 渲染缓存核心：官方增量块定界、已定稿块节点复用与流式尾部判等。
 *
 * 块边界由 GFM 语法解析器与官方增量解析器共同确定；定稿块按「源文本 + 明暗主题」
 * 复用已解析节点，节点缓存使用有界 LRU，长会话不会无界增长。
 */

import type { ReactNode } from 'react';
import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { IncrementalMarkdownParser } from '@deepseek-ai/dsh-client-ui-primitives/src/client/markdown/incremental.ts';
import { BoundedLruCache, hashRenderKey } from './agentRenderCache';

/** 已定稿块节点缓存上限：覆盖常见长会话，超出按最近最少使用淘汰 */
export const MARKDOWN_BLOCK_CACHE_LIMIT = 500;

/** 链接引用定义：作用域是整篇，拆分后跨块引用会失效 */
const REFERENCE_DEFINITION = /^ {0,3}\[[^\]]+\]:[ \t]*\S/;

/** 增量解析状态：包装官方解析器并记录块缓存相关状态 */
export interface MarkdownBlocksState {
	/** 上次完整源文本 */
	source: string;
	/** 已定稿块原文 */
	stableBlocks: string[];
	/** 已定稿块摘要（提交时算一次，避免每帧重算） */
	stableHashes: string[];
	/** 当前解析代次；非追加输入会递增 */
	generation: number;
	/** 是否因整篇引用定义等原因禁用拆分 */
	disabled: boolean;
	/** 已扫描引用定义的源下标 */
	referenceScanOffset: number;
	/** 尚未遇到换行的引用定义扫描残片 */
	referenceLineBuffer: string;
	/** 官方增量 Markdown 解析器 */
	parser: IncrementalMarkdownParser;
}

/** 拆分结果 */
export interface MarkdownBlocks {
	/** 已定稿块列表 */
	stableBlocks: string[];
	/** 已定稿块摘要，与 stableBlocks 同序 */
	stableHashes: string[];
	/** 尚未定稿的尾部原文 */
	liveTail: string;
}

/** 轻量 GFM 解析器：只提供块边界语法，不引入客户端图标与样式模块 */
function parseIncrementalGfm(text: string): Root {
	return fromMarkdown(text, {
		extensions: [gfm({ singleTilde: false })],
		mdastExtensions: [gfmFromMarkdown()],
	});
}

/** 创建空拆分状态 */
export function createMarkdownBlocksState(): MarkdownBlocksState {
	return {
		source: '',
		stableBlocks: [],
		stableHashes: [],
		generation: 0,
		disabled: false,
		referenceScanOffset: 0,
		referenceLineBuffer: '',
		parser: new IncrementalMarkdownParser(parseIncrementalGfm),
	};
}

/** 构造仅整篇渲染的禁用状态 */
function buildDisabledState(source: string): MarkdownBlocksState {
	return {
		...createMarkdownBlocksState(),
		source,
		referenceScanOffset: source.length,
		disabled: true,
	};
}

/** 扫描新增文本中的链接引用定义；命中时回退整篇尾部渲染 */
function hasNewReferenceDefinition(
	state: MarkdownBlocksState,
	nextSource: string,
): boolean {
	let lineBuffer = state.referenceLineBuffer;
	for (let index = state.referenceScanOffset; index < nextSource.length; index += 1) {
		const char = nextSource[index]!;
		if (char === '\n') {
			if (REFERENCE_DEFINITION.test(lineBuffer)) {
				return true;
			}
			lineBuffer = '';
			continue;
		}
		if (char !== '\r') {
			lineBuffer += char;
		}
	}
	return REFERENCE_DEFINITION.test(lineBuffer);
}

/** 消费引用定义扫描进度，避免下一帧重复扫描已检查文本 */
function commitReferenceScan(
	state: MarkdownBlocksState,
	nextSource: string,
): Pick<MarkdownBlocksState, 'referenceScanOffset' | 'referenceLineBuffer'> {
	let lineBuffer = state.referenceLineBuffer;
	for (let index = state.referenceScanOffset; index < nextSource.length; index += 1) {
		const char = nextSource[index]!;
		if (char === '\n') {
			lineBuffer = '';
		} else if (char !== '\r') {
			lineBuffer += char;
		}
	}
	return { referenceScanOffset: nextSource.length, referenceLineBuffer: lineBuffer };
}

/**
 * 推进拆分状态：追加文本只解析未定稿尾部；非追加变化重置官方解析器并重新扫描。
 */
export function advanceMarkdownBlocks(
	state: MarkdownBlocksState,
	nextSource: string,
): MarkdownBlocksState {
	if (state.source === nextSource) {
		return state;
	}
	if (state.disabled) {
		if (nextSource.startsWith(state.source)) {
			return { ...state, source: nextSource, referenceScanOffset: nextSource.length };
		}
		return advanceMarkdownBlocks(createMarkdownBlocksState(), nextSource);
	}
	if (!nextSource.startsWith(state.source)) {
		return advanceMarkdownBlocks(createMarkdownBlocksState(), nextSource);
	}
	if (hasNewReferenceDefinition(state, nextSource)) {
		return buildDisabledState(nextSource);
	}
	const parsed = state.parser.update(nextSource);
	const reset = parsed.generation !== state.generation;
	const frozen = parsed.frozen;
	const stableBlocks = reset ? [] : state.stableBlocks.slice(0, frozen.length);
	const stableHashes = reset ? [] : state.stableHashes.slice(0, frozen.length);
	const firstTailKey = parsed.tail[0]?.key;
	for (let index = stableBlocks.length; index < frozen.length; index += 1) {
		const start = frozen[index]!.key;
		const nextFrozenKey = frozen[index + 1]?.key;
		const end = nextFrozenKey ?? firstTailKey ?? nextSource.length;
		const block = nextSource.slice(start, end);
		stableBlocks.push(block);
		stableHashes.push(hashRenderKey([block]));
	}
	const scan = commitReferenceScan(state, nextSource);
	return {
		...state,
		...scan,
		source: nextSource,
		generation: parsed.generation,
		stableBlocks,
		stableHashes,
	};
}

/** 读取拆分结果：已定稿块列表与实时尾部原文 */
export function getMarkdownBlocks(state: MarkdownBlocksState): MarkdownBlocks {
	if (state.disabled) {
		return { stableBlocks: [], stableHashes: [], liveTail: state.source };
	}
	const parsed = state.parser.update(state.source);
	const firstTailKey = parsed.tail[0]?.key;
	return {
		stableBlocks: state.stableBlocks,
		stableHashes: state.stableHashes,
		liveTail: firstTailKey === undefined ? '' : state.source.slice(firstTailKey),
	};
}

/** 缓存条目：保留源文本用于摘要碰撞兜底校验 */
interface MarkdownFrameEntry {
	/** 块原文 */
	source: string;
	/** 已解析节点 */
	frame: ReactNode;
}

/** 已定稿块节点缓存：有界 LRU，避免长会话无界驻留 */
const frameCache = new BoundedLruCache<MarkdownFrameEntry>(MARKDOWN_BLOCK_CACHE_LIMIT);

/** 构建块缓存键：主题 + 源长度 + 源摘要，主题切换自然换键失效 */
export function buildMarkdownBlockKey(
	source: string,
	colorScheme: string,
	sourceHash?: string,
): string {
	return `${colorScheme}:${source.length}:${sourceHash ?? hashRenderKey([source])}`;
}

/** 解析块节点入参 */
export interface ResolveMarkdownFrameArgs {
	/** 块原文 */
	source: string;
	/** 明暗主题 */
	colorScheme: string;
	/** 预计算摘要（稳定块提交时算好，避免每帧重算） */
	sourceHash?: string;
	/** 未命中时创建节点 */
	render: () => ReactNode;
}

/** 命中缓存返回既有节点，未命中创建并写入（主题变化由缓存键区分） */
export function resolveMarkdownFrame(args: ResolveMarkdownFrameArgs): ReactNode {
	const key = buildMarkdownBlockKey(args.source, args.colorScheme, args.sourceHash);
	const cached = frameCache.get(key);
	// info 摘要碰撞时源文本不一致按未命中处理，保证渲染内容正确
	if (cached !== undefined && cached.source === args.source) {
		return cached.frame;
	}
	const frame = args.render();
	frameCache.set(key, { source: args.source, frame });
	return frame;
}

/** 当前块缓存条目数（测试与诊断用） */
export function getMarkdownBlockCacheSize(): number {
	return frameCache.size;
}

/** 清空块缓存 */
export function clearMarkdownBlockCache(): void {
	frameCache.clear();
}
