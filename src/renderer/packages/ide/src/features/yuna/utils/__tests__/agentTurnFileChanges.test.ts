/**
 * 按轮文件改动聚合测试。
 *
 * 背景：审阅改动新版 UI 从「仅最后一条 assistant 消息」改为按轮聚合，
 * 折叠条跟随每条 assistant 回复底部，右侧面板标题为该轮用户输入。
 * 断言口径：轮次分组、git 统计归因（最近一轮持有 git 累计值）、快照路径归属、dismiss 过滤。
 */
import { buildAgentTurnFileChanges, shouldRenderTurnChangesBar } from '../../../../../../agent-chat/src/utils/agentTurnFileChanges';
import type { FileChangeSummary } from '../../../../../../agent-chat/src/utils/agentChatSegments';
import type { ChatMessage } from '../../../../../../agent-chat/src/types/threadTypes';

/** 构造用户消息 */
function makeUser(content: string, id?: string): ChatMessage {
	return { role: 'user', content, ...(id ? { id } : {}) };
}

/** 构造 aside 投递消息（后台任务结果卡片，不构成用户轮次） */
function makeAside(): ChatMessage {
	return {
		role: 'user',
		content: '后台任务结果',
		meta: { asyncJob: { jobId: 'job-1', type: 'command', status: 'completed', startTime: 0, label: 'cmd' } },
	};
}

/** 构造助手消息 */
function makeAssistant(): ChatMessage {
	return { role: 'assistant', content: 'done' };
}

/**
 * 队列式解析器：按 assistant 消息出现顺序依次返回预设改动集合。
 * 使测试无需构造真实消息协议内容即可覆盖分组与归因逻辑。
 */
function queueExtractor(queues: FileChangeSummary[][]) {
	let call = 0;
	return () => queues[call++] ?? [];
}

const parsed = (path: string, additions = 1, deletions = 0): FileChangeSummary => ({ path, additions, deletions });

describe('buildAgentTurnFileChanges', () => {
	it('按用户消息分轮，各自携带 prompt 与文件集合（旧→新排序）', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [
				makeUser('第一轮提问', 'u1'),
				makeAssistant(),
				makeUser('第二轮提问', 'u2'),
				makeAssistant(),
			],
			extract: queueExtractor([[parsed('a.ts', 3, 1)], [parsed('b.ts', 2, 0)]]),
			git: { gitStatusOk: false, gitChangedPaths: [], diffPreviews: {} },
		});
		expect(turns).toHaveLength(2);
		expect(turns[0]).toMatchObject({ turnId: 'u1', userPrompt: '第一轮提问', additions: 3, deletions: 1 });
		expect(turns[0]!.changes).toEqual([parsed('a.ts', 3, 1)]);
		expect(turns[1]).toMatchObject({ turnId: 'u2', userPrompt: '第二轮提问', additions: 2, deletions: 0 });
	});

	it('同一文件跨轮出现：最近一轮持有 git 累计统计，早期轮保留解析统计', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1', 'u1'), makeAssistant(), makeUser('Q2', 'u2'), makeAssistant()],
			extract: queueExtractor([[parsed('a.ts', 3, 1)], [parsed('a.ts', 5, 2)]]),
			git: {
				gitStatusOk: true,
				gitChangedPaths: ['a.ts'],
				diffPreviews: { 'a.ts': { additions: 60, deletions: 11 } },
			},
		});
		expect(turns).toHaveLength(2);
		expect(turns[0]!.changes[0]).toEqual(parsed('a.ts', 3, 1));
		expect(turns[1]!.changes[0]).toEqual(parsed('a.ts', 60, 11));
	});

	it('git 可用但文件已不在工作区改动中：该文件被过滤（与旧面板口径一致）', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1', 'u1'), makeAssistant()],
			extract: queueExtractor([[parsed('stale.ts', 3, 1)]]),
			git: { gitStatusOk: true, gitChangedPaths: ['other.ts'], diffPreviews: {} },
		});
		expect(turns).toHaveLength(0);
	});

	it('git 不可用时保留解析统计', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1', 'u1'), makeAssistant()],
			extract: queueExtractor([[parsed('a.ts', 3, 1)]]),
			git: { gitStatusOk: false, gitChangedPaths: [], diffPreviews: {} },
		});
		expect(turns[0]!.changes[0]).toEqual(parsed('a.ts', 3, 1));
	});

	it('同一轮多条 assistant 消息的同名文件统计累加', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1', 'u1'), makeAssistant(), makeAssistant()],
			extract: queueExtractor([[parsed('a.ts', 3, 1)], [parsed('a.ts', 2, 0)]]),
			git: { gitStatusOk: false, gitChangedPaths: [], diffPreviews: {} },
		});
		expect(turns[0]!.changes).toEqual([parsed('a.ts', 5, 1)]);
	});

	it('dismissed 文件被过滤', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1', 'u1'), makeAssistant()],
			extract: queueExtractor([[parsed('a.ts', 3, 1), parsed('b.ts', 1, 0)]]),
			git: { gitStatusOk: false, gitChangedPaths: [], diffPreviews: {} },
			dismissedFiles: new Set(['a.ts']),
		});
		expect(turns[0]!.changes).toEqual([parsed('b.ts', 1, 0)]);
	});

	it('未被任何轮解析认领的快照路径附加到最近的存活轮（无改动轮被过滤）', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1', 'u1'), makeAssistant(), makeUser('Q2', 'u2'), makeAssistant()],
			extract: queueExtractor([[parsed('a.ts', 3, 1)], []]),
			git: {
				gitStatusOk: true,
				gitChangedPaths: ['a.ts', 'snap-only.ts'],
				diffPreviews: {
					'a.ts': { additions: 60, deletions: 11 },
					'snap-only.ts': { additions: 9, deletions: 0 },
				},
			},
			snapshotPaths: new Set(['snap-only.ts']),
		});
		// u2 轮无解析改动被过滤，快照路径附加到 u1 轮
		expect(turns).toHaveLength(1);
		expect(turns[0]!.turnId).toBe('u1');
		expect(turns[0]!.changes).toEqual([parsed('a.ts', 60, 11), parsed('snap-only.ts', 9, 0)]);
		expect(turns[0]!.additions).toBe(69);
	});

	it('aside 投递消息不打断轮分组', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1', 'u1'), makeAssistant(), makeAside(), makeAssistant()],
			extract: queueExtractor([[parsed('a.ts', 3, 1)], [parsed('a.ts', 2, 0)]]),
			git: { gitStatusOk: false, gitChangedPaths: [], diffPreviews: {} },
		});
		expect(turns).toHaveLength(1);
		expect(turns[0]!.turnId).toBe('u1');
		expect(turns[0]!.changes).toEqual([parsed('a.ts', 5, 1)]);
	});

	it('无改动的轮不产出折叠条数据', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1', 'u1'), makeAssistant(), makeUser('Q2', 'u2'), makeAssistant()],
			extract: queueExtractor([[], []]),
			git: { gitStatusOk: false, gitChangedPaths: [], diffPreviews: {} },
		});
		expect(turns).toHaveLength(0);
	});

	it('用户消息缺 id 时以消息序号兜底 turnId', () => {
		const turns = buildAgentTurnFileChanges({
			displayMessages: [makeUser('Q1'), makeAssistant()],
			extract: queueExtractor([[parsed('a.ts', 1, 0)]]),
			git: { gitStatusOk: false, gitChangedPaths: [], diffPreviews: {} },
		});
		expect(turns[0]!.turnId).toBe('turn-0');
	});
});

describe('shouldRenderTurnChangesBar', () => {
	/** 默认可见参数：有改动、开关开启、非等待、非末条 */
	const base = {
		hasTurnChanges: true,
		reviewChangesVisible: true,
		awaitingReply: false,
		hasLiveTail: false,
		isLastMessage: false,
	};

	it('会话级审阅改动关闭时一律不渲染折叠条', () => {
		expect(shouldRenderTurnChangesBar({ ...base, reviewChangesVisible: false })).toBe(false);
	});

	it('无改动数据时不渲染折叠条', () => {
		expect(shouldRenderTurnChangesBar({ ...base, hasTurnChanges: false })).toBe(false);
	});

	it('流式进行中的末条历史消息延后到落定后再渲染', () => {
		expect(shouldRenderTurnChangesBar({ ...base, awaitingReply: true, isLastMessage: true })).toBe(false);
		expect(
			shouldRenderTurnChangesBar({ ...base, awaitingReply: true, isLastMessage: true, hasLiveTail: true }),
		).toBe(true);
		expect(shouldRenderTurnChangesBar({ ...base, awaitingReply: true, isLastMessage: false })).toBe(true);
	});

	it('常态下渲染折叠条', () => {
		expect(shouldRenderTurnChangesBar(base)).toBe(true);
	});
});
