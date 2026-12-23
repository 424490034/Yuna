import {
	adoptPersistedMessageIds,
	chatMessagesListEqual,
	isAsideChatMessage,
	isCompactionNoticeMessage,
	isSystemNoticeMessage,
	type ChatMessage,
	type ChatCompactionMeta,
} from '../../../../../../agent-chat/src/types/threadTypes';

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

	it('乐观消息无 id 与落库消息有 id 判不等（触发 id 回填刷新）', () => {
		expect(
			chatMessagesListEqual(
				[makeMsg({ role: 'user', content: 'hi' })],
				[makeMsg({ role: 'user', content: 'hi', id: 'msg-1-user' })],
			),
		).toBe(false);
	});

	it('两侧 id 不同判不等（分支/压缩后锚点必须更新）', () => {
		expect(
			chatMessagesListEqual(
				[makeMsg({ role: 'user', id: 'msg-old-user' })],
				[makeMsg({ role: 'user', id: 'msg-new-user' })],
			),
		).toBe(false);
	});

	it('ignoreId 时仅按渲染语义判等（终答保留守卫复用）', () => {
		expect(
			chatMessagesListEqual(
				[makeMsg({ role: 'user', id: 'msg-old-user' })],
				[makeMsg({ role: 'user', id: 'msg-new-user' })],
				{ ignoreId: true },
			),
		).toBe(true);
	});
});

describe('adoptPersistedMessageIds', () => {
	it('前缀匹配时回填落库 id，并保留本地尾部消息', () => {
		const prev = [
			makeMsg({ role: 'user', content: 'hi' }),
			makeMsg({ role: 'assistant', content: '本地终答' }),
		];
		const incoming = [makeMsg({ role: 'user', content: 'hi', id: 'msg-1-user' })];
		const next = adoptPersistedMessageIds(prev, incoming);
		expect(next).not.toBe(prev);
		expect(next[0]?.id).toBe('msg-1-user');
		expect(next[1]).toBe(prev[1]);
		expect(next).toHaveLength(2);
	});

	it('无 id 可回填时返回原引用（避免无意义刷新）', () => {
		const prev = [makeMsg({ role: 'user', content: 'hi' })];
		expect(adoptPersistedMessageIds(prev, [makeMsg({ role: 'user', content: 'hi' })])).toBe(prev);
	});

	it('角色或正文不匹配时停止回填（防错锚定）', () => {
		const prev = [makeMsg({ role: 'user', content: 'hi' })];
		const incoming = [makeMsg({ role: 'user', content: 'hello', id: 'msg-1-user' })];
		expect(adoptPersistedMessageIds(prev, incoming)).toBe(prev);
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

	it('user 角色 + asyncNotify 标记判定为 aside（系统通知不参与用户轮次）', () => {
		expect(
			isAsideChatMessage(
				makeMsg({ role: 'user', content: '<system-notice>…</system-notice>', meta: { asyncNotify: { origin: 'system-notice' } } }),
			),
		).toBe(true);
	});
});

describe('isSystemNoticeMessage', () => {
	it('user 角色 + asyncNotify 标记判定为系统通知', () => {
		expect(
			isSystemNoticeMessage(
				makeMsg({ role: 'user', content: '通知正文', meta: { asyncNotify: { origin: 'system-notice' } } }),
			),
		).toBe(true);
	});

	it('user 角色 + 信封正文（历史数据无 meta）判定为系统通知', () => {
		expect(
			isSystemNoticeMessage(
				makeMsg({ role: 'user', content: '<system-notice>\nBackground output matched a notify pattern.\n</system-notice>\n\n报告' }),
			),
		).toBe(true);
	});

	it('普通用户消息 / assistant / 仅 asyncJob 均非系统通知', () => {
		expect(isSystemNoticeMessage(makeMsg({ role: 'user' }))).toBe(false);
		expect(isSystemNoticeMessage(makeMsg({ role: 'assistant', content: '<system-notice>x</system-notice>' }))).toBe(false);
		expect(
			isSystemNoticeMessage(
				makeMsg({
					role: 'user',
					content: '<system-notice>x</system-notice>',
					meta: { asyncJob: { jobId: 'j', type: 'command', status: 'completed', startTime: 0, label: 'l' } },
				}),
			),
		).toBe(false);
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
