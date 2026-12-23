/**
 * liveTurnReplay 测试 — 覆盖进行中轮次快照重放的正文/思考/工具块恢复语义。
 */
import {
	buildReplayedLiveRole,
	buildReplayedLiveTurn,
	hasRestorableLiveTurn,
	replayLiveTurnFragments,
	shouldApplyReplayedText,
} from '../../../../../../agent-chat/src/utils/liveTurnReplay';
import type { LiveTurnSnapshot } from '../../../../../../agent-chat/src/vendor/shared/ide/liveTurn';

/** 构造快照（默认空内容，按需覆盖字段） */
function makeSnapshot(overrides: Partial<LiveTurnSnapshot> = {}): LiveTurnSnapshot {
	return {
		threadId: 'thread-1',
		startedAt: 1000,
		firstTokenAt: 2000,
		updatedAt: 3000,
		text: '',
		thinking: '',
		fragments: [],
		roles: [],
		...overrides,
	};
}

describe('replayLiveTurnFragments', () => {
	it('相邻正文增量折叠为同一个文本块', () => {
		const state = replayLiveTurnFragments([
			{ type: 'delta', text: '你好' },
			{ type: 'delta', text: '，世界' },
		]);

		expect(state.blocks).toHaveLength(1);
		expect(state.blocks[0]).toMatchObject({ type: 'text', text: '你好，世界' });
	});

	it('思考与正文交错时各自成块', () => {
		const state = replayLiveTurnFragments([
			{ type: 'thinking_delta', text: '先想一想' },
			{ type: 'delta', text: '结论' },
		]);

		expect(state.blocks.map((block) => block.type)).toEqual(['thinking', 'text']);
	});

	it('工具调用与结果还原为已完成工具块', () => {
		const state = replayLiveTurnFragments([
			{ type: 'tool_call', name: 'read_file', args: '{"path":"a.ts"}', toolCallId: 'call-1' },
			{
				type: 'tool_result',
				name: 'read_file',
				result: 'export const a = 1;',
				success: true,
				toolCallId: 'call-1',
			},
		]);

		const tool = state.blocks.find((block) => block.type === 'tool');
		expect(tool).toMatchObject({
			name: 'read_file',
			toolUseId: 'call-1',
			phase: 'done',
			success: true,
			resultText: 'export const a = 1;',
		});
	});
});

describe('buildReplayedLiveTurn', () => {
	it('正文与思考取快照累计值、块级状态由片段重建', () => {
		const replayed = buildReplayedLiveTurn(
			makeSnapshot({
				text: '完整正文',
				thinking: '完整思考',
				fragments: [{ type: 'delta', text: '完整正文' }],
			}),
		);

		expect(replayed.streaming).toBe('完整正文');
		expect(replayed.streamingThinking).toBe('完整思考');
		expect(replayed.liveBlocks.blocks[0]).toMatchObject({ type: 'text', text: '完整正文' });
	});

	it('空快照重放为空块列表', () => {
		const replayed = buildReplayedLiveTurn(makeSnapshot());

		expect(replayed.streaming).toBe('');
		expect(replayed.liveBlocks.blocks).toEqual([]);
	});
});

describe('buildReplayedLiveRole', () => {
	it('按角色域快照还原专家流式内容', () => {
		const replayed = buildReplayedLiveRole({
			scope: {
				teamTaskId: 'task-1',
				teamExpertId: 'expert-1',
				teamRoleKind: 'specialist',
				teamExpertName: '前端专家',
				teamRoleType: 'frontend',
			},
			text: '专家产出',
			thinking: '专家思考',
			fragments: [{ type: 'delta', text: '专家产出' }],
			updatedAt: 4000,
		});

		expect(replayed.streaming).toBe('专家产出');
		expect(replayed.streamingThinking).toBe('专家思考');
		expect(replayed.liveBlocks.blocks[0]).toMatchObject({ type: 'text', text: '专家产出' });
	});
});

describe('shouldApplyReplayedText', () => {
	it('本地缓冲为空时用快照正文', () => {
		expect(shouldApplyReplayedText('', '完整正文')).toBe(true);
	});

	it('本地只有切回后的尾部增量时用快照正文覆盖', () => {
		expect(shouldApplyReplayedText('尾部增量', '完整正文')).toBe(true);
	});

	it('本地缓冲已含快照正文（本地是超集）时保留本地', () => {
		expect(shouldApplyReplayedText('完整正文加新增量', '完整正文')).toBe(false);
	});

	it('快照正文为空时照常覆盖（仅恢复思考/工具块）', () => {
		expect(shouldApplyReplayedText('旧内容', '')).toBe(true);
	});
});

describe('hasRestorableLiveTurn', () => {
	it('完全空快照不可恢复', () => {
		expect(hasRestorableLiveTurn(makeSnapshot())).toBe(false);
	});

	it('仅有正文即可恢复', () => {
		expect(hasRestorableLiveTurn(makeSnapshot({ text: '有内容' }))).toBe(true);
	});

	it('仅有片段即可恢复（工具卡片已在流式但正文为空）', () => {
		expect(
			hasRestorableLiveTurn(
				makeSnapshot({
					fragments: [
						{ type: 'tool_call', name: 'read_file', args: '{}', toolCallId: 'call-1' },
					],
				}),
			),
		).toBe(true);
	});

	it('团队角色域有内容即可恢复', () => {
		expect(
			hasRestorableLiveTurn(
				makeSnapshot({
					roles: [
						{
							scope: {
								teamTaskId: 'task-1',
								teamExpertId: 'expert-1',
								teamRoleKind: 'specialist',
								teamExpertName: '前端专家',
								teamRoleType: 'frontend',
							},
							text: '专家产出',
							thinking: '',
							fragments: [],
							updatedAt: 4000,
						},
					],
				}),
			),
		).toBe(true);
	});
});
