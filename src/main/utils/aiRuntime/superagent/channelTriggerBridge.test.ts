// info 渠道入口 → Trigger 桥接单测：threadKey 推导、幂等、过滤留痕、状态目录缺失降级

import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import type { InboundMessage } from '../../nodeServer/server/channels/types';
import { closeRuntimeStore, findRecordedTrigger, listRecordedTriggers } from './runtimeCore';
import { createTriggerId } from './idsCore';
import { recordChannelTrigger } from './channelTriggerBridge';

/** 状态目录桩（由测试注入到 electron mock 的 userData） */
let stateDir = '';

// info 只替换 electron.app.getPath，避免拉起真实 Electron
jest.mock('electron', () => ({
	app: { getPath: () => stateDir },
}));

/** 构造一条入站消息 */
const makeMessage = (overrides: Partial<InboundMessage> = {}): InboundMessage => ({
	channelType: 'feishu',
	externalChatId: 'chat-1',
	externalMessageId: 'msg-1',
	externalUserId: 'user-alice',
	senderName: 'Alice',
	parts: [{ type: 'text', text: '帮我修一下登录 500' }],
	receivedAt: Date.parse('2026-11-29T03:00:00.000Z'),
	...overrides,
});

describe('渠道 Trigger 桥接', () => {
	beforeEach(() => {
		stateDir = mkdtempSync(join(tmpdir(), 'sa-channel-'));
	});

	afterEach(() => {
		closeRuntimeStore();
		rmSync(stateDir, { recursive: true, force: true });
	});

	it('投放后按 threadKey 可查回，且来源与预览正确', () => {
		const message = makeMessage();
		expect(recordChannelTrigger(message, 'acct-9')).toBe('stored');

		const threadKey = 'channel:feishu:acct-9:chat-1';
		const rows = listRecordedTriggers(threadKey);
		expect(rows).toHaveLength(1);
		expect(rows[0].source).toBe('im');
		expect(rows[0].sourceId).toBe('feishu:acct-9');
		expect(rows[0].actor).toBe('user-alice');
		expect(rows[0].human).toBe(true);
		expect(rows[0].preview).toBe('帮我修一下登录 500');
	});

	it('同一消息重复投放为 duplicate', () => {
		const message = makeMessage();
		expect(recordChannelTrigger(message, 'acct-9')).toBe('stored');
		expect(recordChannelTrigger(message, 'acct-9')).toBe('duplicate');
		expect(listRecordedTriggers('channel:feishu:acct-9:chat-1')).toHaveLength(1);
	});

	it('有话题时 threadKey 含话题段', () => {
		recordChannelTrigger(makeMessage({ rawMetadata: { topicId: 'topic-7' } }), 'acct-9');
		expect(listRecordedTriggers('channel:feishu:acct-9:chat-1:topic-7')).toHaveLength(1);
	});

	it('机器人发送者标记为 human=false', () => {
		recordChannelTrigger(makeMessage({ rawMetadata: { isBot: true } }), 'acct-9');
		const id = createTriggerId({
			source: 'im',
			sourceId: 'feishu:acct-9',
			objectId: 'msg-1',
			at: '2026-11-29T03:00:00.000Z',
		});
		expect(findRecordedTrigger(id)?.human).toBe(false);
	});

	it('仅附件无文本时预览降级为 part 类型标记', () => {
		recordChannelTrigger(
			makeMessage({
				externalMessageId: 'msg-attach',
				parts: [{ type: 'image', url: 'https://example.com/a.png' }],
			}),
			'acct-9',
		);
		const id = createTriggerId({
			source: 'im',
			sourceId: 'feishu:acct-9',
			objectId: 'msg-attach',
			at: '2026-11-29T03:00:00.000Z',
		});
		expect(findRecordedTrigger(id)?.preview).toBe('[image]');
	});

	it('状态目录不可用时降级为 skipped', () => {
		stateDir = '';
		expect(() => recordChannelTrigger(makeMessage(), 'acct-9')).not.toThrow();
		expect(recordChannelTrigger(makeMessage(), 'acct-9')).toBe('skipped');
	});
});
