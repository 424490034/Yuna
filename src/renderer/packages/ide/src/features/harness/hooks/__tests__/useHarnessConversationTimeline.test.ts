/**
 * 对话时间线装配单测：消息/事件/本地乐观发送合并、trigger 去重、自动化折叠
 */
import { buildConversationTimeline, type LocalSentEntry } from '../useHarnessConversationTimeline';
import type { ChatMessage } from '../../../yuna/types/threadTypes';
import type { EngineEventDto } from '../../../../../../../../shared/ide/superagent/dto';

/** 构造一条引擎事件（subject 即事件主体 id，trigger 事件为 triggerId） */
const eventOf = (seq: number, kind: EngineEventDto['kind'], at: number, payload: Record<string, unknown> = {}): EngineEventDto => ({
	seq,
	kind,
	subject: `trg-${seq}`,
	payload,
	at,
});

/** 构造一条线程消息（id 带时间戳供排序） */
const messageOf = (role: 'user' | 'assistant', at: number, content: string): ChatMessage => ({
	role,
	content,
	id: `msg-${at}-${role}-x`,
});

describe('buildConversationTimeline', () => {
	it('消息按 id 时间戳升序与事件交错合并', () => {
		const timeline = buildConversationTimeline({
			messages: [
				messageOf('assistant', 200, '已评估'),
				messageOf('user', 100, '有新的待处理候选：trg-1（强度 explicit）。内容：修复登录'),
			],
			events: [eventOf(1, 'ticket-created', 300, { title: '开工单' })],
			localSent: [],
		});
		expect(timeline.map((item) => item.kind)).toEqual(['automation', 'assistant', 'event']);
	});

	it('trigger-received 事件转用户消息并按 triggerId 去重本地乐观发送', () => {
		const local: LocalSentEntry[] = [{ triggerId: 'trg-1', text: '你好' }];
		const timeline = buildConversationTimeline({
			messages: [],
			events: [eventOf(1, 'trigger-received', 100, { text: '你好' })],
			localSent: local,
		});
		expect(timeline).toHaveLength(1);
		expect(timeline[0]?.kind).toBe('user');
	});

	it('本地乐观发送在事件未到达前以用户消息兜底呈现', () => {
		const timeline = buildConversationTimeline({
			messages: [],
			events: [],
			localSent: [{ triggerId: 'trg-2', text: '只发了还没事件' }],
		});
		expect(timeline).toHaveLength(1);
		expect(timeline[0]?.kind).toBe('user');
		if (timeline[0]?.kind === 'user') {
			expect(timeline[0].text).toBe('只发了还没事件');
		}
	});

	it('评估任务提示前缀的用户消息折叠为自动化行', () => {
		const timeline = buildConversationTimeline({
			messages: [messageOf('user', 100, '有新的待处理候选：trg-1（强度 explicit）。内容：修复登录')],
			events: [],
			localSent: [],
		});
		expect(timeline[0]?.kind).toBe('automation');
	});

	it('消息条目携带 chatIndex 与结构化 parts（操作栏/气泡 chip 寻址）', () => {
		const userMsg = messageOf('user', 100, '你好');
		userMsg.parts = [{ kind: 'text', text: '你好' }];
		const timeline = buildConversationTimeline({
			messages: [userMsg, messageOf('assistant', 200, '回复')],
			events: [],
			localSent: [],
		});
		const user = timeline[0];
		const assistant = timeline[1];
		expect(user?.kind).toBe('user');
		if (user?.kind === 'user') {
			expect(user.chatIndex).toBe(0);
			expect(user.parts).toEqual([{ kind: 'text', text: '你好' }]);
		}
		expect(assistant?.kind).toBe('assistant');
		if (assistant?.kind === 'assistant') {
			expect(assistant.chatIndex).toBe(1);
		}
	});

	it('事件窗口裁剪：超过保留上限丢最旧', () => {
		const many = Array.from({ length: 600 }, (_, index) => eventOf(index + 1, 'ticket-updated', index + 1, {}));
		const timeline = buildConversationTimeline({ messages: [], events: many, localSent: [] });
		// info 裁剪在 useHarnessEvents 内执行，装配层透传全部条目（此处验证不减不漏）
		expect(timeline).toHaveLength(600);
	});
});
