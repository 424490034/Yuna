/**
 * 子 Agent 回复去重边界测试：aside 投递消息（后台任务结果卡片）不是真实用户消息，
 * 去重边界必须落在真实用户消息上，否则投递前的重复回复会被漏去重。
 */
import {
	buildSubAgentAnchorIndexByToolCallId,
	collectAssistantMessageTimes,
	collectCompletedSubAgentReplies,
	collectCompactionAnchorIndices,
	filterDuplicateSubAgentReplies,
	findCompactionFallbackIndex,
	findNearestAssistantIndex,
	isSubAgentReplyRestatement,
	parseChatMessageTimestamp,
} from '../../../../../agent-chat/src/utils/subAgentChatProjection';
import type { ChatMessage } from '../../../../../agent-chat/src/types/threadTypes';
import type { AgentSessionSnapshotAgent } from '../../../../../agent-chat/src/types/agentSessionTypes';
import { extractAssistantTextForDisplay } from '../../../../../agent-chat/src/utils/agentStructuredMessage';

/** 构造消息（测试基线，默认 assistant 角色） */
function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
	return { role: 'assistant', content: 'x', ...overrides };
}

/** 构造 aside 投递消息（后台任务结果卡片） */
function makeAside(): ChatMessage {
	return makeMsg({
		role: 'user',
		content: '后台任务结果',
		meta: { asyncJob: { jobId: 'job-1', type: 'command', status: 'completed', startTime: 0, label: 'cmd' } },
	});
}

/** 构造子 Agent 快照条目（携带一条 assistant 回复，用于去重匹配）；status 缺省为正常完成态 */
function makeAgent(reply: string, status: AgentSessionSnapshotAgent['status'] = 'completed'): AgentSessionSnapshotAgent {
	return {
		id: 'ta-1',
		parentAgentId: null,
		parentToolCallId: 'call-1',
		title: 'task',
		runProfile: 'full',
		background: true,
		status,
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt: 0,
		updatedAt: 0,
		closedAt: 0,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		messages: [{ role: 'assistant', content: reply }],
	};
}

describe('filterDuplicateSubAgentReplies', () => {
	it('去重边界落在真实用户消息上：投递前的重复回复被隐藏', () => {
		const reply = '子任务回复';
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeMsg({ role: 'assistant', content: reply }),
			makeAside(),
			makeMsg({ role: 'assistant', content: '投递轮回复' }),
		];
		const filtered = filterDuplicateSubAgentReplies(messages, { 'ta-1': makeAgent(reply) });
		// info 真实用户消息(index0)之后的重复回复(index1)应被隐藏
		expect(filtered.some((m) => m.content === reply)).toBe(false);
		// info 投递轮的非重复回复保留
		expect(filtered.some((m) => m.content === '投递轮回复')).toBe(true);
	});

	it('无子 Agent 时原样返回同一引用', () => {
		const messages: ChatMessage[] = [makeMsg({ role: 'user', content: 'Q' })];
		expect(filterDuplicateSubAgentReplies(messages, {})).toBe(messages);
	});

	it('当轮结论与子智能体回复重复时保留（末轮不得被清空）', () => {
		// info 回归：末轮结论与子智能体回复逐字相同时，隐藏它会让整轮内容在收尾瞬间消失，
		// info 而切换会话后子智能体快照为空、过滤失效又恢复显示 —— 表现为「回合结束突然空白」
		const reply = '子任务回复';
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeMsg({ role: 'assistant', content: reply }),
		];
		const filtered = filterDuplicateSubAgentReplies(messages, { 'ta-1': makeAgent(reply) });
		expect(filtered.some((m) => m.content === reply)).toBe(true);
		expect(filtered.length).toBe(messages.length);
	});

	it('当轮结论之后仍有后续回复时，重复的中间回复照常隐藏', () => {
		// info 去重职责不变：非结论位置的重复回复仍然隐藏
		const reply = '子任务回复';
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeMsg({ role: 'assistant', content: reply }),
			makeMsg({ role: 'assistant', content: '收尾总结' }),
		];
		const filtered = filterDuplicateSubAgentReplies(messages, { 'ta-1': makeAgent(reply) });
		expect(filtered.some((m) => m.content === reply)).toBe(false);
		expect(filtered.some((m) => m.content === '收尾总结')).toBe(true);
	});

	it('子智能体失败（failed）时，父级复述其失败说明不隐藏', () => {
		// info 失败是独立生命周期事实：去重只针对正常完成的回复，
		// info 失败说明若被隐藏，用户只能从卡片标签得知子任务已失败
		const reply = '子任务执行失败：超时退出';
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeMsg({ role: 'assistant', content: reply }),
			makeMsg({ role: 'assistant', content: '收尾总结' }),
		];
		const filtered = filterDuplicateSubAgentReplies(messages, { 'ta-1': makeAgent(reply, 'failed') });
		expect(filtered.some((m) => m.content === reply)).toBe(true);
		expect(filtered.some((m) => m.content === '收尾总结')).toBe(true);
	});

	it('子智能体中止（stopped）时，父级复述其中止说明不隐藏', () => {
		const reply = '子任务已中止';
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeMsg({ role: 'assistant', content: reply }),
			makeMsg({ role: 'assistant', content: '收尾总结' }),
		];
		const filtered = filterDuplicateSubAgentReplies(messages, { 'ta-1': makeAgent(reply, 'stopped') });
		expect(filtered.some((m) => m.content === reply)).toBe(true);
	});

	it('尾部存在空内容 assistant 消息时，结论取最后一条有内容的消息', () => {
		// info 无文本收尾轮会落一条空 assistant 消息（终答为空串），
		// info 结论不能落在该空消息上，否则真正有内容的输出仍会被去重隐藏
		const reply = '子任务回复';
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeMsg({ role: 'assistant', content: reply }),
			makeMsg({ role: 'assistant', content: '' }),
		];
		const filtered = filterDuplicateSubAgentReplies(messages, { 'ta-1': makeAgent(reply) });
		expect(filtered.some((m) => m.content === reply)).toBe(true);
	});

	it('尾部空消息不改变去重：非结论位置的重复回复仍隐藏', () => {
		const reply = '子任务回复';
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeMsg({ role: 'assistant', content: reply }),
			makeMsg({ role: 'assistant', content: '收尾总结' }),
			makeMsg({ role: 'assistant', content: '' }),
		];
		const filtered = filterDuplicateSubAgentReplies(messages, { 'ta-1': makeAgent(reply) });
		expect(filtered.some((m) => m.content === reply)).toBe(false);
		expect(filtered.some((m) => m.content === '收尾总结')).toBe(true);
	});
});

describe('collectCompletedSubAgentReplies', () => {
	it('收集完成态子代理回复，展开流式空白归一', () => {
		const replies = collectCompletedSubAgentReplies({
			'ta-1': makeAgent('  子任务回复  '),
		});
		expect(replies).toEqual(['子任务回复']);
	});

	it('失败与中止子代理不参与折叠（异常说明必须可见）', () => {
		const replies = collectCompletedSubAgentReplies({
			'ta-1': makeAgent('子任务执行失败：超时退出', 'failed'),
			'ta-2': makeAgent('子任务已中止', 'stopped'),
		});
		expect(replies).toEqual([]);
	});

	it('历史会话消息数组为空时回落最近回复全文', () => {
		const agent = { ...makeAgent('占位'), messages: [], lastAssistantFullContent: '历史回复全文' };
		expect(collectCompletedSubAgentReplies({ 'ta-1': agent })).toEqual(['历史回复全文']);
	});
});

describe('isSubAgentReplyRestatement', () => {
	const reply = 'SUBAGENT-OK';

	it('正文与子代理回复逐字相同判定为复述', () => {
		expect(isSubAgentReplyRestatement(reply, [reply])).toBe(true);
	});

	it('命中常见包装语变体', () => {
		expect(isSubAgentReplyRestatement(`子代理原样回复：${reply}`, [reply])).toBe(true);
		expect(
			isSubAgentReplyRestatement(
				`子代理（ta-9f2c）已派发并完成，其回复原样带回如下：\n\`\`\`\n${reply}\n\`\`\``,
				[reply],
			),
		).toBe(true);
		expect(isSubAgentReplyRestatement(`以下是子代理的回复：\n> ${reply}`, [reply])).toBe(true);
		expect(isSubAgentReplyRestatement(`子任务返回结果：${reply}。`, [reply])).toBe(true);
	});

	it('未命中子代理回复时不折叠', () => {
		expect(isSubAgentReplyRestatement('子代理原样回复：另一个内容', [reply])).toBe(false);
	});

	it('含实质结论时不折叠', () => {
		const conclusion = `子代理原样回复：${reply}。我已核对生成文件并修正两处类型错误，请查看改动。`;
		expect(isSubAgentReplyRestatement(conclusion, [reply])).toBe(false);
	});

	it('结构化助手消息需投影文本后再判定复述', () => {
		const structured = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [{ type: 'text', text: `子代理（ta-51）已派生并完成，其回复原样带回：\n\n\`\`\`\n${reply}\n\`\`\`` }],
		});
		// info 原文是 JSON 包络，直接判定不会命中；渲染层先投影文本再判定
		expect(isSubAgentReplyRestatement(structured, [reply])).toBe(false);
		expect(
			isSubAgentReplyRestatement(extractAssistantTextForDisplay(structured), [reply]),
		).toBe(true);
	});

	it('失败子代理不产回复候选，父级失败说明保持可见', () => {
		const replies = collectCompletedSubAgentReplies({
			'ta-1': makeAgent('子任务执行失败：超时退出', 'failed'),
		});
		expect(isSubAgentReplyRestatement('子任务执行失败：超时退出', replies)).toBe(false);
	});
});

/** 构造含 TaskCreate 工具块的结构化 assistant 消息 */
function makeStructuredAssistant(toolUseId: string, text = ''): ChatMessage {
	return makeMsg({
		content: JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{ type: 'text', text },
				{
					type: 'tool',
					toolUseId,
					name: 'TaskCreate',
					args: { prompt: 'p' },
					result: '',
					success: true,
				},
			],
		}),
	});
}

/** 构造压缩摘要消息（携带被压缩区间的卡片锚点） */
function makeCompactionSummary(anchoredTaskCallIds: string[]): ChatMessage {
	return makeMsg({
		role: 'user',
		content: '[历史摘要]',
		meta: {
			compaction: {
				level: 'summary',
				compressedCount: 4,
				keptCount: 2,
				at: 1,
				anchoredTaskCallIds,
			},
		},
	});
}

describe('parseChatMessageTimestamp', () => {
	it('从落库消息 id 还原时间戳', () => {
		expect(parseChatMessageTimestamp('msg-1700000000000-a-abc123')).toBe(1700000000000);
	});

	it('非落库 id 返回 null', () => {
		expect(parseChatMessageTimestamp(undefined)).toBeNull();
		expect(parseChatMessageTimestamp('chatcmpl-tool-abc')).toBeNull();
		expect(parseChatMessageTimestamp('msg-12-a-x')).toBeNull();
	});
});

describe('buildSubAgentAnchorIndexByToolCallId', () => {
	it('结构化 assistant 消息内的 TaskCreate 锚点指向该消息下标', () => {
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeStructuredAssistant('call-1', '派发任务'),
			makeMsg({ role: 'user', content: 'Q2' }),
			makeMsg({ content: '回复' }),
		];
		const map = buildSubAgentAnchorIndexByToolCallId(messages);
		expect(map.get('call-1')).toBe(1);
	});

	it('压缩摘要消息的锚点挂到其后首条 assistant 消息', () => {
		const messages: ChatMessage[] = [
			makeCompactionSummary(['call-lost-1', 'call-lost-2']),
			makeMsg({ content: '保留回复' }),
		];
		const map = buildSubAgentAnchorIndexByToolCallId(messages);
		expect(map.get('call-lost-1')).toBe(1);
		expect(map.get('call-lost-2')).toBe(1);
	});

	it('压缩锚点与结构化消息锚点共存时互不覆盖', () => {
		const messages: ChatMessage[] = [
			makeCompactionSummary(['call-lost-1']),
			makeStructuredAssistant('call-keep', '保留轮'),
		];
		const map = buildSubAgentAnchorIndexByToolCallId(messages);
		expect(map.get('call-lost-1')).toBe(1);
		expect(map.get('call-keep')).toBe(1);
	});

	it('压缩摘要后无 assistant 消息时不产生锚点（调用方回落兜底）', () => {
		const map = buildSubAgentAnchorIndexByToolCallId([
			makeCompactionSummary(['call-lost-1']),
			makeMsg({ role: 'user', content: 'Q' }),
		]);
		expect(map.has('call-lost-1')).toBe(false);
	});

	it('历史脏数据（包络 + 尾部裸文本）仍可提取锚点', () => {
		const polluted = `${makeStructuredAssistant('call-dirty').content}\n{补丁未应用 1 项}\n`;
		const map = buildSubAgentAnchorIndexByToolCallId([makeMsg({ content: polluted })]);
		expect(map.get('call-dirty')).toBe(0);
	});
});

describe('collectAssistantMessageTimes / findNearestAssistantIndex', () => {
	const base = 1_700_000_000_000;

	it('仅收集可解析时间的 assistant 消息', () => {
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', id: `msg-${base}-u-a`, content: 'Q' }),
			makeMsg({ id: `msg-${base + 1000}-a-a`, content: 'A1' }),
			makeMsg({ content: '乐观消息' }),
		];
		expect(collectAssistantMessageTimes(messages)).toEqual([{ index: 1, at: base + 1000 }]);
	});

	it('按时间就近选择挂载点，不受消息条数影响', () => {
		const assistantTimes = [
			{ index: 1, at: base },
			{ index: 5, at: base + 60_000 },
			{ index: 9, at: base + 120_000 },
		];
		expect(findNearestAssistantIndex(base + 55_000, assistantTimes)).toBe(5);
		expect(findNearestAssistantIndex(base - 10_000, assistantTimes)).toBe(1);
		expect(findNearestAssistantIndex(base + 999_999, assistantTimes)).toBe(9);
	});

	it('无可解析时间的 assistant 消息时返回 undefined', () => {
		expect(findNearestAssistantIndex(base, [])).toBeUndefined();
	});
});

describe('collectCompactionAnchorIndices / findCompactionFallbackIndex', () => {
	const base = 1_700_000_000_000;

	/** 构造带落库 id 的消息 */
	const withId = (role: 'user' | 'assistant', at: number, content = 'x'): ChatMessage => ({
		role,
		content,
		id: `msg-${at}-${role === 'user' ? 'u' : 'a'}-x`,
	});

	/** 构造压缩提示消息（带可解析落库时间） */
	const compactionAt = (at: number): ChatMessage => ({
		role: 'user',
		content: '[CONTEXT COMPACTION]',
		id: `msg-${at}-u-c`,
		meta: { compaction: { level: 'fallback', compressedCount: 3, keptCount: 2, at } },
	});

	it('收集全部压缩点下标', () => {
		const messages: ChatMessage[] = [
			compactionAt(base),
			withId('assistant', base + 1_000),
			compactionAt(base + 2_000),
			withId('assistant', base + 3_000),
		];
		expect(collectCompactionAnchorIndices(messages)).toEqual([0, 2]);
	});

	it('无压缩点时返回空数组', () => {
		expect(collectCompactionAnchorIndices([withId('assistant', base)])).toEqual([]);
	});

	it('锚点失效时挂到任务开始前最近压缩点之后的首条 assistant 消息', () => {
		// info 场景：早期 TaskCreate 所在消息被压缩丢弃，卡片锚点查不到
		const messages: ChatMessage[] = [
			compactionAt(base),
			withId('assistant', base + 1_000, '压缩后回复'),
			withId('user', base + 2_000, '继续'),
			withId('assistant', base + 3_000, '第二轮回复'),
			withId('assistant', base + 900_000, '最新轮回复'),
		];
		const assistantTimes = collectAssistantMessageTimes(messages);
		const compactionIndices = collectCompactionAnchorIndices(messages);
		// info 任务在压缩后、末轮之前开始 → 应挂到 index 1，而非漂到最新轮 index 4
		expect(
			findCompactionFallbackIndex(base + 2_500, messages, assistantTimes, compactionIndices),
		).toBe(1);
	});

	it('多次压缩时取任务开始前最近的那次压缩点', () => {
		const messages: ChatMessage[] = [
			compactionAt(base),
			withId('assistant', base + 1_000, '第一次压缩后'),
			compactionAt(base + 10_000),
			withId('assistant', base + 11_000, '第二次压缩后'),
		];
		const assistantTimes = collectAssistantMessageTimes(messages);
		const compactionIndices = collectCompactionAnchorIndices(messages);
		expect(
			findCompactionFallbackIndex(base + 12_000, messages, assistantTimes, compactionIndices),
		).toBe(3);
	});

	it('压缩点之后无可用 assistant 消息时返回 undefined（调用方回落最新轮）', () => {
		const messages: ChatMessage[] = [compactionAt(base), withId('user', base + 1_000, 'Q')];
		const assistantTimes = collectAssistantMessageTimes(messages);
		const compactionIndices = collectCompactionAnchorIndices(messages);
		expect(
			findCompactionFallbackIndex(base + 2_000, messages, assistantTimes, compactionIndices),
		).toBeUndefined();
	});

	it('任务早于所有压缩点时仍能挂到压缩点后的首条 assistant 消息', () => {
		const messages: ChatMessage[] = [
			compactionAt(base + 100_000),
			withId('assistant', base + 101_000, '保留回复'),
		];
		const assistantTimes = collectAssistantMessageTimes(messages);
		const compactionIndices = collectCompactionAnchorIndices(messages);
		// info 任务时间早于压缩点 → beforeCompaction 为空，退回全部候选，取最早一条
		expect(
			findCompactionFallbackIndex(base, messages, assistantTimes, compactionIndices),
		).toBe(1);
	});
});
