/** edit notice/checkoutNotice 与 bash access/changes 渲染测试。 */

import { defaultT } from '../../../../../agent-chat/src/i18n';
import { withToolRenderDetails } from '../../../../../agent-chat/src/vendor/shared/ide/toolRenderDetails';
import {
	segmentAssistantContentUnified,
	segmentsFromClosedToolRound,
	type AssistantSegment,
} from '../../../../../agent-chat/src/utils/agentChatSegments';

/** 提取活动行文本 */
function activityTexts(segments: AssistantSegment[]): string[] {
	return segments
		.filter((segment): segment is Extract<AssistantSegment, { type: 'activity' }> =>
			segment.type === 'activity',
		)
		.map((segment) => segment.text);
}

/** 断言渲染结果不含内部尾注 */
function expectNoMarker(segments: AssistantSegment[]): void {
	expect(JSON.stringify(segments)).not.toContain('yuna-tool-details');
}

describe('edit 渲染细节', () => {
	it('checkoutNotice 渲染为独立提示行', () => {
		const result = withToolRenderDetails('Updated src/a.ts', {
			checkoutNotice: 'Edited worktree: feature (session: main)',
		});
		const segments = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ path: 'src/a.ts' }),
			result,
			true,
			defaultT,
		);
		expect(activityTexts(segments).some((text) => text.includes('Edited worktree: feature'))).toBe(true);
		expectNoMarker(segments);
	});

	it('预览 notice 渲染为提示行而非错误', () => {
		const result = withToolRenderDetails('Updated src/a.ts', {
			notice: 'Preview deferred: fetched when the edit runs',
		});
		const segments = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ path: 'src/a.ts' }),
			result,
			true,
			defaultT,
		);
		const activity = segments.find(
			(segment) => segment.type === 'activity' && segment.text.includes('Preview deferred'),
		) as Extract<AssistantSegment, { type: 'activity' }> | undefined;
		expect(activity?.status).toBe('info');
		expectNoMarker(segments);
	});
});

describe('bash 渲染细节', () => {
	it('access 与 changes 同时存在时展示影响等级与文件卡', () => {
		const diff = '@@ -1 +1 @@\n-old\n+new';
		const result = withToolRenderDetails('ran cargo build', {
			access: 'execute',
			changes: [
				{ path: 'src/a.ts', additions: 1, deletions: 1, diff },
				{ path: 'src/b.ts', additions: 2, deletions: 0, newStr: 'a\nb', isNew: true },
			],
		});
		const segments = segmentsFromClosedToolRound(
			'bash',
			JSON.stringify({ command: 'cargo build' }),
			result,
			true,
			defaultT,
		);
		expect(activityTexts(segments).some((text) => text.includes('执行'))).toBe(true);
		const edits = segments.filter(
			(segment): segment is Extract<AssistantSegment, { type: 'file_edit' }> =>
				segment.type === 'file_edit',
		);
		expect(edits.map((edit) => edit.path)).toEqual(['src/a.ts', 'src/b.ts']);
		expect(edits[0]).toMatchObject({ additions: 1, deletions: 1, diff });
		expect(edits[1]).toMatchObject({ additions: 2, deletions: 0, isNew: true, newStr: 'a\nb' });
		expectNoMarker(segments);
	});

	it('字段缺失时不补造 access 或文件卡', () => {
		const segments = segmentsFromClosedToolRound(
			'bash',
			JSON.stringify({ command: 'ls' }),
			'ok',
			true,
			defaultT,
		);
		expect(segments.some((segment) => segment.type === 'file_edit')).toBe(false);
		const texts = activityTexts(segments);
		expect(texts).toHaveLength(1);
		expect(texts[0]).not.toContain('影响范围');
	});
});

describe('结构化消息路径', () => {
	/** 构造结构化助手载荷 */
	function structuredPayload(part: Record<string, unknown>): string {
		return JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [{ type: 'tool', toolUseId: 't1', ...part }],
		});
	}

	it('bash tool_call 卡后追加 access 与 changes 段', () => {
		const result = withToolRenderDetails('ran cargo build', {
			access: 'execute',
			changes: [{ path: 'src/a.ts', additions: 1, deletions: 0, diff: '@@ -1 +1,2 @@\n+a' }],
		});
		const segments = segmentAssistantContentUnified(
			structuredPayload({
				name: 'bash',
				args: { command: 'cargo build' },
				result,
				success: true,
			}),
			{ t: defaultT },
		);
		expect(segments.some((segment) => segment.type === 'tool_call')).toBe(true);
		expect(activityTexts(segments).some((text) => text.includes('执行'))).toBe(true);
		expect(
			segments.some(
				(segment) => segment.type === 'file_edit' && segment.path === 'src/a.ts',
			),
		).toBe(true);
		expectNoMarker(segments);
	});

	it('edit file_edit 路径追加 checkoutNotice', () => {
		const result = withToolRenderDetails('Updated src/a.ts', {
			checkoutNotice: 'Edited worktree: feature (session: main)',
		});
		const segments = segmentAssistantContentUnified(
			structuredPayload({
				name: 'edit',
				args: { path: 'src/a.ts' },
				result,
				success: true,
			}),
			{ t: defaultT },
		);
		expect(activityTexts(segments).some((text) => text.includes('Edited worktree: feature'))).toBe(true);
		expectNoMarker(segments);
	});
});

describe('结构化 renderDetails 字段（新通道）', () => {
	/** 构造带 renderDetails 字段的结构化助手载荷 */
	function structuredPayloadWithDetails(part: Record<string, unknown>): string {
		return JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [{ type: 'tool', toolUseId: 't1', ...part }],
		});
	}

	it('edit checkoutNotice 从 renderDetails 渲染且结果文本保持干净', () => {
		const segments = segmentAssistantContentUnified(
			structuredPayloadWithDetails({
				name: 'edit',
				args: { path: 'src/a.ts' },
				result: 'Updated src/a.ts',
				success: true,
				renderDetails: { checkoutNotice: 'Edited worktree: feature (session: main)' },
			}),
			{ t: defaultT },
		);
		expect(activityTexts(segments).some((text) => text.includes('Edited worktree: feature'))).toBe(true);
		expectNoMarker(segments);
	});

	it('bash access/changes 从 renderDetails 渲染影响行与文件卡', () => {
		const segments = segmentAssistantContentUnified(
			structuredPayloadWithDetails({
				name: 'bash',
				args: { command: 'cargo build' },
				result: 'ran cargo build',
				success: true,
				renderDetails: {
					access: 'execute',
					changes: [{ path: 'src/a.ts', additions: 1, deletions: 0, diff: '@@ -1 +1,2 @@\n+a' }],
				},
			}),
			{ t: defaultT },
		);
		expect(activityTexts(segments).some((text) => text.includes('执行'))).toBe(true);
		expect(
			segments.some(
				(segment) => segment.type === 'file_edit' && segment.path === 'src/a.ts',
			),
		).toBe(true);
		expectNoMarker(segments);
	});

	it('bash renderDetails footer 字段透传到 tool_call 卡', () => {
		const segments = segmentAssistantContentUnified(
			structuredPayloadWithDetails({
				name: 'bash',
				args: { command: 'pnpm test' },
				result: 'ok',
				success: true,
				renderDetails: { exitCode: 0, durationMs: 1500 },
			}),
			{ t: defaultT },
		);
		const toolCall = segments.find(
			(segment): segment is Extract<AssistantSegment, { type: 'tool_call' }> =>
				segment.type === 'tool_call',
		);
		expect(toolCall).toMatchObject({ exitCode: 0, durationMs: 1500 });
		expect(segments.some((segment) => segment.type === 'activity')).toBe(false);
		expectNoMarker(segments);
	});

	it('无 renderDetails 且无旧尾注时零变化', () => {
		const segments = segmentAssistantContentUnified(
			structuredPayloadWithDetails({
				name: 'bash',
				args: { command: 'ls' },
				result: 'ok',
				success: true,
			}),
			{ t: defaultT },
		);
		expect(segments.some((segment) => segment.type === 'file_edit')).toBe(false);
		expect(segments.some((segment) => segment.type === 'tool_call')).toBe(true);
		expect(activityTexts(segments)).toHaveLength(0);
	});

	it('历史消息旧尾注仍可解码展示', () => {
		const result = withToolRenderDetails('Updated src/a.ts', {
			checkoutNotice: 'Legacy checkout notice',
		});
		const segments = segmentAssistantContentUnified(
			structuredPayloadWithDetails({
				name: 'edit',
				args: { path: 'src/a.ts' },
				result,
				success: true,
			}),
			{ t: defaultT },
		);
		expect(activityTexts(segments).some((text) => text.includes('Legacy checkout notice'))).toBe(true);
		expectNoMarker(segments);
	});
});
