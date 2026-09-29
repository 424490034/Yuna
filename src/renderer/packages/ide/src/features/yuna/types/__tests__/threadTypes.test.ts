import {
	chatMessagesListEqual,
	isAsideChatMessage,
	isCompactionNoticeMessage,
	type ChatMessage,
	type ChatCompactionMeta,
} from '../threadTypes';

/** 构造消息（测试基线） */
function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
	return {
		role: 'assistant',
		content: 'hello',
		...overrides,
	};
}

/** 构造带压缩提示标记的用户消息（测试基线） */
function makeCompaction(): ChatMessage {
	const compaction: ChatCompactionMeta = {
		level: 'summary',
		compressedCount: 12,
		keptCount: 4,
		freedTokens: 8000,
		at: 0,
	};
	return makeMsg({ role: 'user', content: '摘要', meta: { compaction } });
}

describe('chatMessagesListEqual', () => {
	it('引用相同直接判等', () => {
		const list = [makeMsg()];
		expect(chatMessagesListEqual(list, list)).toBe(true);
	});

	it('全字段相同（不同引用）判等', () => {
		expect(chatMessagesListEqual([makeMsg()], [makeMsg()])).toBe(true);
	});

	it('长度不等判不等', () => {
		expect(chatMessagesListEqual([makeMsg()], [])).toBe(false);
	});

	it('role 差异判不等', () => {
		expect(
			chatMessagesListEqual([makeMsg()], [makeMsg({ role: 'user' })]),
		).toBe(false);
	});

	it('content 差异判不等', () => {
		expect(
			chatMessagesListEqual([makeMsg()], [makeMsg({ content: 'world' })]),
		).toBe(false);
	});

	it('status 差异（undefined→aborted）判不等', () => {
		expect(
			chatMessagesListEqual([makeMsg()], [makeMsg({ status: 'aborted' })]),
		).toBe(false);
	});

	it('status 差异（failed→undefined）判不等', () => {
		expect(
			chatMessagesListEqual([makeMsg({ status: 'failed' })], [makeMsg()]),
		).toBe(false);
	});

	it('status 差异（failed→aborted）判不等', () => {
		expect(
			chatMessagesListEqual(
				[makeMsg({ status: 'failed' })],
				[makeMsg({ status: 'aborted' })],
			),
		).toBe(false);
	});

	it('多元素中间位置 status 差异判不等', () => {
		const a = [makeMsg({ content: '1' }), makeMsg({ content: '2' })];
		const b = [makeMsg({ content: '1' }), makeMsg({ content: '2', status: 'failed' })];
		expect(chatMessagesListEqual(a, b)).toBe(false);
	});
});

describe('isAsideChatMessage', () => {
	/** 构造带 aside 标记的用户消息 */
	function makeAside(): ChatMessage {
		return makeMsg({
			role: 'user',
			content: '后台任务结果',
			meta: { asyncJob: { jobId: 'job-1', type: 'command', status: 'completed', startTime: 0, label: 'cmd' } },
		});
	}

	it('user 角色 + asyncJob 标记判定为 aside', () => {
		expect(isAsideChatMessage(makeAside())).toBe(true);
	});

	it('普通用户消息不算 aside', () => {
		expect(isAsideChatMessage(makeMsg({ role: 'user' }))).toBe(false);
	});

	it('assistant 消息不算 aside', () => {
		expect(isAsideChatMessage(makeMsg({ role: 'assistant' }))).toBe(false);
	});

	it('meta 存在但无 asyncJob 不算 aside', () => {
		expect(isAsideChatMessage(makeMsg({ role: 'user', meta: {} }))).toBe(false);
	});

	it('user 角色 + compaction 标记判定为 aside（压缩提示不参与用户轮次）', () => {
		expect(isAsideChatMessage(makeCompaction())).toBe(true);
	});
});

describe('sameUserParts file_ref rootKey', () => {
	/** 构造带文件引用的用户消息（可选 rootKey 归属参考项目） */
	function makeFileMsg(rootKey?: string): ChatMessage {
		return makeMsg({
			role: 'user',
			content: '@src/a.ts',
			parts: [{ kind: 'file_ref', relPath: 'src/a.ts', ...(rootKey ? { rootKey } : {}) }],
		});
	}

	it('同路径同 rootKey 判等', () => {
		expect(chatMessagesListEqual([makeFileMsg('d:/code/ref')], [makeFileMsg('d:/code/ref')])).toBe(true);
	});

	it('主项目与参考项目同路径判不等', () => {
		expect(chatMessagesListEqual([makeFileMsg()], [makeFileMsg('d:/code/ref')])).toBe(false);
	});

	it('不同参考根同路径判不等', () => {
		expect(chatMessagesListEqual([makeFileMsg('d:/a')], [makeFileMsg('d:/b')])).toBe(false);
	});
});

describe('isCompactionNoticeMessage', () => {
	it('user 角色 + compaction 判定为压缩提示', () => {
		expect(isCompactionNoticeMessage(makeCompaction())).toBe(true);
	});

	it('普通用户消息 / assistant / 仅 asyncJob 均非压缩提示', () => {
		expect(isCompactionNoticeMessage(makeMsg({ role: 'user' }))).toBe(false);
		expect(isCompactionNoticeMessage(makeMsg({ role: 'assistant' }))).toBe(false);
		expect(
			isCompactionNoticeMessage(
				makeMsg({
					role: 'user',
					meta: {
						asyncJob: { jobId: 'j', type: 'command', status: 'completed', startTime: 0, label: 'l' },
					},
				}),
			),
		).toBe(false);
	});
});
