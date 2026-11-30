/**
 * 聊天 markdown 渲染缓存核心：块定界拆分、已定稿块节点复用、流式尾部指纹判等。
 *
 * 拆分只消费追加增量；稳定块按「源文本 + 明暗主题」键复用已解析节点；
 * 节点缓存使用有界 LRU，长会话不会无界增长。
 */

import type { ReactNode } from 'react';
import { BoundedLruCache, hashRenderKey } from './agentRenderCache';

/** 已定稿块节点缓存上限：覆盖常见长会话，超出按最近最少使用淘汰 */
export const MARKDOWN_BLOCK_CACHE_LIMIT = 500;

/** 围栏起始行：最多三空格缩进后 3 个以上反引号或波浪号 */
const FENCE_START = /^ {0,3}(`{3,}|~{3,})/;
/** 围栏闭合行：仅标记与可选空白 */
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*(?:\r?\n)?$/;
/** 顶层列表项起始 */
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]/;
/** 链接引用定义：作用域是整篇，拆分后跨块引用会失效 */
const REFERENCE_DEFINITION = /^ {0,3}\[[^\]]+\]:[ \t]*\S/;
/** 缩进行：多为上一块的延续（列表子项 / 缩进代码），保持合并 */
const INDENTED_LINE = /^[ \t]/;

/** 拆分状态：跨渲染延续，仅消费追加字符 */
export interface MarkdownBlocksState {
	source: string; // 上次完整源文本
	stableBlocks: string[]; // 已定稿块原文
	stableHashes: string[]; // 已定稿块摘要（提交时算一次，避免每帧重算）
	currentLines: string[]; // 当前未定稿块已收行的内容
	pendingBlanks: string[]; // 内容之后等待判定的空行
	lineBuffer: string; // 尚未收行的半行文本
	fenceOpen: boolean; // 是否处于未闭合围栏
	fenceChar: string; // 围栏标记字符
	fenceLength: number; // 围栏标记长度
	disabled: boolean; // 是否因整篇定义等原因禁用拆分
	scanOffset: number; // 已消费到的源下标
}

/** 拆分结果 */
export interface MarkdownBlocks {
	stableBlocks: string[]; // 已定稿块列表
	stableHashes: string[]; // 已定稿块摘要，与 stableBlocks 同序
	liveTail: string; // 尚未定稿的尾部原文
}

/** 创建空拆分状态 */
export function createMarkdownBlocksState(): MarkdownBlocksState {
	return {
		source: '',
		stableBlocks: [],
		stableHashes: [],
		currentLines: [],
		pendingBlanks: [],
		lineBuffer: '',
		fenceOpen: false,
		fenceChar: '',
		fenceLength: 0,
		disabled: false,
		scanOffset: 0,
	};
}

/** 下一行是否可作为新块起点（缩进延续与列表项不拆） */
function canPromoteBlock(line: string): boolean {
	if (INDENTED_LINE.test(line)) return false;
	return !LIST_ITEM.test(line);
}

/** 当前未定稿块是否已有可见内容（避免提交纯空行块） */
function hasBlockContent(lines: readonly string[]): boolean {
	return lines.some((line) => line.trim().length > 0);
}

/** 提交当前块并清空待定空行（摘要只在此处计算一次） */
function commitBlock(draft: MarkdownBlocksState): void {
	const text = draft.currentLines.join('');
	draft.stableBlocks.push(text);
	draft.stableHashes.push(hashRenderKey([text]));
	draft.currentLines = [];
	draft.pendingBlanks = [];
}

/** 消费一整行：维护围栏状态、待定空行与块晋升 */
function consumeLine(draft: MarkdownBlocksState, line: string): void {
	// info 围栏内的空行属于围栏内容，不参与块定界
	if (draft.fenceOpen) {
		draft.currentLines.push(line);
		const close = FENCE_CLOSE.exec(line);
		if (close && close[1]![0] === draft.fenceChar && close[1]!.length >= draft.fenceLength) {
			draft.fenceOpen = false;
		}
		return;
	}
	const trimmed = line.trim();
	if (trimmed === '') {
		// info 内容后的空行先挂起，等下一条非空行决定是否晋升
		if (draft.currentLines.length > 0) {
			draft.pendingBlanks.push(line);
		} else {
			draft.currentLines.push(line);
		}
		return;
	}
	// info 引用定义作用域是整篇，命中后退回整段尾部渲染，保证引用可见
	if (REFERENCE_DEFINITION.test(line)) {
		draft.disabled = true;
		return;
	}
	if (draft.pendingBlanks.length > 0) {
		if (canPromoteBlock(line) && hasBlockContent(draft.currentLines)) {
			commitBlock(draft);
		} else {
			draft.currentLines.push(...draft.pendingBlanks);
		}
		draft.pendingBlanks = [];
	}
	const fence = FENCE_START.exec(line);
	if (fence) {
		draft.fenceOpen = true;
		draft.fenceChar = fence[1]![0]!;
		draft.fenceLength = fence[1]!.length;
	}
	draft.currentLines.push(line);
}

/** 从既有状态继续消费 nextSource（要求 nextSource 以 state.source 为前缀） */
function consumeAppend(prev: MarkdownBlocksState, nextSource: string): MarkdownBlocksState {
	const draft: MarkdownBlocksState = {
		...prev,
		source: nextSource,
		stableBlocks: prev.stableBlocks.slice(),
		stableHashes: prev.stableHashes.slice(),
		currentLines: prev.currentLines.slice(),
		pendingBlanks: prev.pendingBlanks.slice(),
	};
	for (let index = prev.scanOffset; index < nextSource.length; index += 1) {
		const char = nextSource[index]!;
		if (char === '\n') {
			const line = `${draft.lineBuffer}\n`;
			draft.lineBuffer = '';
			consumeLine(draft, line);
			if (draft.disabled) {
				return buildDisabledState(nextSource);
			}
		} else {
			draft.lineBuffer += char;
		}
	}
	draft.scanOffset = nextSource.length;
	return draft;
}

/** 禁用拆分状态：整篇作为实时尾部一次性渲染 */
function buildDisabledState(source: string): MarkdownBlocksState {
	return { ...createMarkdownBlocksState(), source, scanOffset: source.length, disabled: true };
}

/**
 * 推进拆分状态：追加文本只扫描增量；非追加变化（切换消息/回退）重扫全量。
 */
export function advanceMarkdownBlocks(
	state: MarkdownBlocksState,
	nextSource: string
): MarkdownBlocksState {
	if (state.source === nextSource) {
		return state;
	}
	if (state.disabled) {
		return nextSource.startsWith(state.source)
			? { ...state, source: nextSource, scanOffset: nextSource.length }
			: buildDisabledState(nextSource);
	}
	if (!nextSource.startsWith(state.source)) {
		return consumeAppend(createMarkdownBlocksState(), nextSource);
	}
	return consumeAppend(state, nextSource);
}

/** 读取拆分结果：已定稿块列表与实时尾部原文 */
export function getMarkdownBlocks(state: MarkdownBlocksState): MarkdownBlocks {
	if (state.disabled) {
		return { stableBlocks: [], stableHashes: [], liveTail: state.source };
	}
	const liveTail = `${state.currentLines.join('')}${state.pendingBlanks.join('')}${state.lineBuffer}`;
	return { stableBlocks: state.stableBlocks, stableHashes: state.stableHashes, liveTail };
}

/** 缓存条目：保留源文本用于摘要碰撞兜底校验 */
interface MarkdownFrameEntry {
	source: string; // 块原文
	frame: ReactNode; // 已解析节点
}

/** 已定稿块节点缓存：有界 LRU，避免长会话无界驻留 */
const frameCache = new BoundedLruCache<MarkdownFrameEntry>(MARKDOWN_BLOCK_CACHE_LIMIT);

/** 构建块缓存键：主题 + 源长度 + 源摘要，主题切换自然换键失效 */
export function buildMarkdownBlockKey(
	source: string,
	colorScheme: string,
	sourceHash?: string
): string {
	return `${colorScheme}:${source.length}:${sourceHash ?? hashRenderKey([source])}`;
}

/** 解析块节点入参 */
export interface ResolveMarkdownFrameArgs {
	source: string; // 块原文
	colorScheme: string; // 明暗主题
	sourceHash?: string; // 预计算摘要（稳定块提交时算好，避免每帧重算）
	render: () => ReactNode; // 未命中时创建节点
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
