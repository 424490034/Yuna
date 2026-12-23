/**
 * 渲染性能缓存核心契约：块拆分边界、节点缓存命中/主题失效、尾部指纹短路与有界长流。
 */
import type { ReactNode } from 'react';
import {
	advanceMarkdownBlocks,
	buildMarkdownBlockKey,
	clearMarkdownBlockCache,
	createMarkdownBlocksState,
	getMarkdownBlockCacheSize,
	getMarkdownBlocks,
	MARKDOWN_BLOCK_CACHE_LIMIT,
	resolveMarkdownFrame,
} from '../../../../../../../agent-chat/src/utils/markdownBlockCache';
import {
	isSameLiveTailFrame,
	quantizeThoughtElapsed,
	type LiveTailFrameData,
} from '../../../../../../../agent-chat/src/utils/liveTailFrameGate';

/** 空状态拆分一次 */
function split(source: string) {
	return getMarkdownBlocks(advanceMarkdownBlocks(createMarkdownBlocksState(), source));
}

/** 尾部指纹样例（回调占位） */
const noop = () => undefined;

/** 构造尾部指纹样例 */
function buildFrame(overrides: Partial<LiveTailFrameData> = {}): LiveTailFrameData {
	return {
		variant: 'assistant',
		composerMode: 'agent',
		awaitingReply: true,
		awaitingAsyncWork: false,
		agentStreaming: true,
		hasActiveSubAgent: false,
		workspace: '/repo',
		focusFillPx: 0,
		thoughtPhase: 'streaming',
		thoughtElapsed: 1.2,
		thoughtStreamingThinking: '思考',
		streaming: '正文',
		streamingThinking: '思考',
		requestStatus: null,
		toolPreview: null,
		liveBlocks: {},
		revertedFiles: new Set<string>(),
		revertedChangeKeys: new Set<string>(),
		callbacks: [noop],
		...overrides,
	};
}

beforeEach(() => {
	clearMarkdownBlockCache();
});

describe('markdown 块拆分', () => {
	it('只冻结已越过解析前沿的块，末尾两个块保持可重解析', () => {
		const first = advanceMarkdownBlocks(createMarkdownBlocksState(), '第一段\n\n第二段\n');
		const firstBlocks = getMarkdownBlocks(first);
		expect(firstBlocks.stableBlocks).toEqual([]);
		expect(firstBlocks.liveTail).toBe('第一段\n\n第二段\n');

		const second = advanceMarkdownBlocks(first, '第一段\n\n第二段\n\n第三段\n');
		const secondBlocks = getMarkdownBlocks(second);
		expect(secondBlocks.stableBlocks).toEqual(['第一段\n\n']);
		expect(secondBlocks.liveTail).toBe('第二段\n\n第三段\n');
	});

	it('未闭合围栏内的空行不拆分', () => {
		const blocks = split('```\nconst a = 1;\n\nconst b = 2;\n```\n\n说明\n\n结尾\n');
		expect(blocks.stableBlocks).toHaveLength(1);
		expect(blocks.stableBlocks[0]).toContain('const b = 2;');
		expect(blocks.liveTail).toContain('说明');
		expect(blocks.liveTail).toContain('结尾');
	});

	it('松散列表不在空行处拆开', () => {
		const blocks = split('- 甲\n\n- 乙\n');
		expect(blocks.stableBlocks).toEqual([]);
		expect(blocks.liveTail).toBe('- 甲\n\n- 乙\n');
	});

	it('引用定义命中时退回整段尾部渲染', () => {
		const source = '[文档]: https://example.com\n\n正文\n';
		const blocks = split(source);
		expect(blocks.stableBlocks).toEqual([]);
		expect(blocks.liveTail).toBe(source);
	});

	it('相同源文本推进幂等', () => {
		const state = advanceMarkdownBlocks(createMarkdownBlocksState(), '段落\n\n尾部\n');
		expect(advanceMarkdownBlocks(state, '段落\n\n尾部\n')).toBe(state);
	});
});

describe('已定稿块节点缓存', () => {
	it('相同源与主题命中缓存，不重复解析', () => {
		const render = jest.fn((): ReactNode => 'frame');
		const first = resolveMarkdownFrame({ source: '段落', colorScheme: 'light', render });
		const second = resolveMarkdownFrame({ source: '段落', colorScheme: 'light', render });
		expect(render).toHaveBeenCalledTimes(1);
		expect(second).toBe(first);
	});

	it('主题切换使缓存键失效', () => {
		expect(buildMarkdownBlockKey('段落', 'light')).not.toBe(
			buildMarkdownBlockKey('段落', 'dark')
		);
		const render = jest.fn((): ReactNode => 'frame');
		resolveMarkdownFrame({ source: '段落', colorScheme: 'light', render });
		resolveMarkdownFrame({ source: '段落', colorScheme: 'dark', render });
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('长流写入保持有界并淘汰最旧条目', () => {
		for (let index = 0; index < MARKDOWN_BLOCK_CACHE_LIMIT + 40; index += 1) {
			resolveMarkdownFrame({
				source: `块-${index}`,
				colorScheme: 'light',
				render: () => `frame-${index}`,
			});
		}
		expect(getMarkdownBlockCacheSize()).toBe(MARKDOWN_BLOCK_CACHE_LIMIT);
		// info 最旧条目已被淘汰，再取会重新解析
		const render = jest.fn((): ReactNode => 'rebuilt');
		resolveMarkdownFrame({ source: '块-0', colorScheme: 'light', render });
		expect(render).toHaveBeenCalledTimes(1);
	});
});

describe('流式尾部指纹短路', () => {
	it('数据未变时指纹等价', () => {
		const base = buildFrame();
		expect(isSameLiveTailFrame(base, { ...base, callbacks: [...base.callbacks] })).toBe(true);
	});

	it('流式正文或思考耗时变化时指纹不等价', () => {
		const base = buildFrame();
		expect(isSameLiveTailFrame(base, { ...base, streaming: '正文+' })).toBe(false);
		expect(isSameLiveTailFrame(base, { ...base, thoughtElapsed: 2.3 })).toBe(false);
	});

	it('回调引用变化时指纹不等价，避免复用旧闭包', () => {
		const base = buildFrame();
		expect(isSameLiveTailFrame(base, { ...base, callbacks: [() => undefined] })).toBe(false);
	});

	it('思考耗时量化到可见精度', () => {
		expect(quantizeThoughtElapsed(3.14159)).toBe(3.1);
		expect(quantizeThoughtElapsed(12.6)).toBe(13);
	});
});
