/**
 * 原生续跑核心：判断用户「继续」时能否直接续跑未回答的原始 prompt。
 *
 * 口径：
 * - 末尾连续的空助手轮（无正文且无工具调用）视为中断截断，可从上下文丢弃；
 * - 丢弃后若最近一条对话消息是用户 prompt，说明该 prompt 未被回答 → 原样续跑；
 * - 上轮已有正文或工具产出 → 回落合成续跑指令（避免重复回答与空轮污染）。
 */

/** 续跑视角下的会话消息 */
export interface ResumeTurnMessage {
	/** 消息角色 */
	role: 'user' | 'assistant' | 'system' | 'tool';
	/** 可见正文（空串表示无正文） */
	text: string;
	/** 是否包含工具调用 */
	hasToolCall: boolean;
	/** 是否参与对话回放（后台结果/压缩卡片等旁注为 false） */
	conversational: boolean;
}

/** 原样续跑计划：丢弃截断尾部后直接续跑原始 prompt */
export interface NativeResumePlan {
	/** 计划类型 */
	kind: 'resume';
	/** 待续跑 prompt 在消息数组中的下标 */
	promptIndex: number;
	/** 待续跑 prompt 正文 */
	promptText: string;
	/** 需从上下文丢弃的截断助手轮下标 */
	dropIndexes: number[];
}

/** 合成续跑计划：无待回答 prompt 或上轮已有产出 */
export interface SyntheticContinuePlan {
	/** 计划类型 */
	kind: 'continue';
}

/** 续跑计划 */
export type TurnResumePlan = NativeResumePlan | SyntheticContinuePlan;

/**
 * 判定助手轮是否为中断截断（无正文且无工具调用）。
 * @param message 续跑视角消息
 */
export function isCutOffAssistantMessage(message: ResumeTurnMessage): boolean {
	return (
		message.role === 'assistant' &&
		message.conversational &&
		!message.hasToolCall &&
		message.text.trim().length === 0
	);
}

/**
 * 规划用户「继续」动作的续跑方式。
 * @param messages 会话消息（按时间顺序）
 * @returns 原样续跑计划或合成续跑回落
 */
export function resolveTurnResumePlan(
	messages: readonly ResumeTurnMessage[],
): TurnResumePlan {
	// info 只分析参与对话回放的消息，旁注消息既不参与判定也不被丢弃
	const conversational: Array<{ message: ResumeTurnMessage; index: number }> = [];
	for (let index = 0; index < messages.length; index += 1) {
		const message = messages[index];
		if (message.conversational) {
			conversational.push({ message, index });
		}
	}
	// info 从尾部剥离连续截断助手轮
	const dropIndexes: number[] = [];
	let cursor = conversational.length - 1;
	while (cursor >= 0) {
		const current = conversational[cursor];
		if (!isCutOffAssistantMessage(current.message)) {
			break;
		}
		dropIndexes.unshift(current.index);
		cursor -= 1;
	}
	// info 向前寻找最近一条可见用户 prompt；遇到有产出的助手轮说明已被回答
	for (let scan = cursor; scan >= 0; scan -= 1) {
		const current = conversational[scan];
		const message = current.message;
		if (message.role === 'assistant') {
			if (isCutOffAssistantMessage(message)) {
				continue;
			}
			return { kind: 'continue' };
		}
		if (message.role === 'user') {
			const promptText = message.text.trim();
			if (promptText) {
				return {
					kind: 'resume',
					promptIndex: current.index,
					promptText,
					dropIndexes,
				};
			}
		}
	}
	return { kind: 'continue' };
}
