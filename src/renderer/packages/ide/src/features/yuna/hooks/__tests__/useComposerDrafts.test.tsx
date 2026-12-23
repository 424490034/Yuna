/**
 * Composer 会话草稿回归测试
 * - 切换会话按会话 id 归档输入内容，切回时回显；
 * - 空态（无会话）草稿独立成槽，不带入新建会话；
 * - 发送后清空只影响当前会话。
 */
import { act, renderHook } from '@testing-library/react';
import { useComposer } from '../useComposer';
import { newSegmentId, type ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';
import { composerSegmentsActions } from '../../../../../../agent-chat/src/utils/composerStore';

// info 片段 store 为模块级单例：每个用例前清空，避免跨用例串草稿
beforeEach(() => {
	composerSegmentsActions.resetAll();
});

/** 构造单段纯文本输入片段 */
function textSegments(text: string): ComposerSegment[] {
	return [{ id: newSegmentId(), kind: 'text', text }];
}

/** 读取输入片段的纯文本，用于断言回显内容 */
function wireText(segments: ComposerSegment[]): string {
	return segments.map((s) => (s.kind === 'text' ? s.text : '')).join('');
}

describe('useComposer 会话草稿', () => {
	it('切走再切回会话时回显各自输入内容', () => {
		const { result, rerender } = renderHook(
			({ threadId }: { threadId: string | null }) => useComposer(threadId),
			{ initialProps: { threadId: 'A' as string | null } },
		);
		act(() => result.current.setComposerSegments(textSegments('草稿A')));
		expect(wireText(result.current.getComposerSegments())).toBe('草稿A');

		rerender({ threadId: 'B' });
		expect(result.current.getComposerSegments()).toEqual([]);
		act(() => result.current.setComposerSegments(textSegments('草稿B')));

		rerender({ threadId: 'A' });
		expect(wireText(result.current.getComposerSegments())).toBe('草稿A');

		rerender({ threadId: 'B' });
		expect(wireText(result.current.getComposerSegments())).toBe('草稿B');
	});

	it('新建会话输入后切走再切回同样回显', () => {
		const { result, rerender } = renderHook(
			({ threadId }: { threadId: string | null }) => useComposer(threadId),
			{ initialProps: { threadId: 'OLD' as string | null } },
		);
		// 新建会话：切到新 id 时输入框为空
		rerender({ threadId: 'NEW' });
		expect(result.current.getComposerSegments()).toEqual([]);
		act(() => result.current.setComposerSegments(textSegments('新会话草稿')));

		rerender({ threadId: 'OLD' });
		expect(result.current.getComposerSegments()).toEqual([]);

		rerender({ threadId: 'NEW' });
		expect(wireText(result.current.getComposerSegments())).toBe('新会话草稿');
	});

	it('空态草稿独立成槽，不带入新建会话', () => {
		const { result, rerender } = renderHook(
			({ threadId }: { threadId: string | null }) => useComposer(threadId),
			{ initialProps: { threadId: null as string | null } },
		);
		act(() => result.current.setComposerSegments(textSegments('空态草稿')));

		rerender({ threadId: 'NEW' });
		expect(result.current.getComposerSegments()).toEqual([]);

		// 切回空态仍回显
		rerender({ threadId: null });
		expect(wireText(result.current.getComposerSegments())).toBe('空态草稿');
	});

	it('发送后清空仅作用于当前会话', () => {
		const { result, rerender } = renderHook(
			({ threadId }: { threadId: string | null }) => useComposer(threadId),
			{ initialProps: { threadId: 'A' as string | null } },
		);
		act(() => result.current.setComposerSegments(textSegments('待发送')));
		// 模拟发送成功后清空
		act(() => result.current.setComposerSegments([]));

		rerender({ threadId: 'B' });
		act(() => result.current.setComposerSegments(textSegments('B 草稿')));
		rerender({ threadId: 'A' });

		expect(result.current.getComposerSegments()).toEqual([]);
	});
});
