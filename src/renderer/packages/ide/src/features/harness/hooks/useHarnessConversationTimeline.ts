/**
 * Harness 对话时间线装配：orchestrator 线程消息 + 引擎事件 + 本地乐观发送 合并为单时间线
 * 机器轮次（评估任务提示）折叠为摘要行；用户消息、决策/工单/结果卡完整呈现
 */
import type { ChatMessage } from '../../yuna/types/threadTypes';
import type { UserMessagePart } from '../../yuna/utils/messageParts';
import type { EngineEventDto } from '../../../../../../../shared/ide/superagent/dto';

/** 时间线条目（kind 决定渲染形态） */
export type HarnessTimelineItem =
	| {
			kind: 'user';
			at: number;
			key: string;
			text: string;
			triggerId?: string;
			/** 结构化 parts（线程落库消息携带；气泡 chip 渲染数据源） */
			parts?: UserMessagePart[];
			/** 对应 chat.messages 下标（操作栏寻址用；trigger/本地乐观条目无） */
			chatIndex?: number;
	  }
	| {
			kind: 'assistant';
			at: number;
			key: string;
			message: ChatMessage;
			/** 对应 chat.messages 下标 */ chatIndex: number;
	  }
	| {
			kind: 'automation';
			at: number;
			key: string;
			text: string;
			/** 对应 chat.messages 下标 */ chatIndex: number;
	  }
	| { kind: 'event'; at: number; key: string; event: EngineEventDto };

/** 本地乐观发送记录（composer 上抛） */
export interface LocalSentEntry {
	/** Trigger id（与 trigger-received 事件去重键） */
	triggerId: string;
	/** 发送原文 */
	text: string;
}

/** 评估任务提示前缀（orchestrator 线程中的机器轮次；与 assessmentRunner 任务提示一致） */
const AUTOMATION_PROMPT_PREFIX = '有新的待处理候选：';

/** 消息 id 形如 msg-<时间戳>-<角色>-<随机>，解析毫秒时间戳（解析失败回落 0） */
function messageAt(message: ChatMessage): number {
	const id = typeof message.id === 'string' ? message.id : '';
	const match = /^msg-(\d+)-/.exec(id);
	return match ? Number(match[1]) : 0;
}

/**
 * 装配对话时间线。
 * @param input 入参（线程消息 / 事件流 / 本地乐观发送）
 * @returns 按时间升序的时间线条目
 */
export function buildConversationTimeline(input: {
	/** orchestrator 线程消息（threads:messages 快照） */
	messages: ChatMessage[];
	/** 引擎事件流（seq 升序累积） */
	events: EngineEventDto[];
	/** 本地乐观发送（尚未看到 trigger-received 事件前的兜底） */
	localSent: LocalSentEntry[];
}): HarnessTimelineItem[] {
	const { messages, events, localSent } = input;
	/** 触发事件 triggerId 集合（去重本地乐观发送） */
	const seenTriggers = new Set<string>();
	/** 事件条目（trigger-received 转用户消息） */
	const eventItems: HarnessTimelineItem[] = [];
	for (const event of events) {
		if (event.kind === 'trigger-received') {
			seenTriggers.add(event.subject);
			const text =
				typeof event.payload.text === 'string' ? event.payload.text : '';
			const preview =
				typeof event.payload.preview === 'string' ? event.payload.preview : '';
			eventItems.push({
				kind: 'user',
				at: event.at,
				key: `trg-${event.seq}`,
				text: text || preview,
				triggerId: event.subject,
			});
			continue;
		}
		// info 决策/工单/结束事件按事件卡渲染（P3 细化投影）
		eventItems.push({
			kind: 'event',
			at: event.at,
			key: `evt-${event.seq}`,
			event,
		});
	}
	/** 线程消息条目（评估任务提示折叠为自动化行；key 取落库消息 id 保证折叠态跨会话稳定） */
	const messageItems: HarnessTimelineItem[] = messages.map((message, index) => {
		const at = messageAt(message);
		if (
			message.role === 'user' &&
			message.content.startsWith(AUTOMATION_PROMPT_PREFIX)
		) {
			return {
				kind: 'automation',
				at,
				key: `auto-${message.id ?? index}`,
				text: message.content,
				chatIndex: index,
			};
		}
		if (message.role === 'assistant') {
			return {
				kind: 'assistant',
				at,
				key: `ast-${index}`,
				message,
				chatIndex: index,
			};
		}
		// info 线程里非任务提示的用户消息（旧注入等）按用户气泡呈现
		return {
			kind: 'user',
			at,
			key: `um-${index}`,
			text: message.content,
			parts: message.parts,
			chatIndex: index,
		};
	});
	/** 本地乐观发送（未见事件前兜底；事件到达后由 trigger 条目替代） */
	const localItems: HarnessTimelineItem[] = localSent
		.filter((entry) => !seenTriggers.has(entry.triggerId))
		.map((entry, index) => ({
			kind: 'user' as const,
			at: Date.now(),
			key: `local-${entry.triggerId}-${index}`,
			text: entry.text,
			triggerId: entry.triggerId,
		}));
	return [...localItems, ...messageItems, ...eventItems].sort(
		(a, b) => a.at - b.at,
	);
}
