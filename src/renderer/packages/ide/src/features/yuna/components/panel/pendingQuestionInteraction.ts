/**
 * 待答问题交互对象：把宿主下发的结构化提问适配为官方 Composer 链的 pendingInteraction 形状。
 *
 * 仅负责展示与答案回传；不持有宿主请求生命周期，关闭态由提交成功后本地标记。
 */
import type {
	AgentUserInputQuestion,
	AgentUserInputRequest,
	AgentUserInputSubmission,
} from '../../types/agentSessionTypes';

/** 单题答案（与官方 AskUserQuestionAnswerItem 同形） */
export type PendingQuestionAnswerItem = {
	/** 问题 id */
	id: string;
	/** 选中标签列表 */
	selected: string[];
	/** 自定义自由文本 */
	custom?: string;
};

/** 提交载荷 */
export type PendingQuestionAnswerInput = {
	/** 逐题答案 */
	answers: readonly PendingQuestionAnswerItem[];
};

/** 卡片快照（供官方组件判断可答性与关闭态） */
export type PendingQuestionSnapshot = {
	/** 投影行状态 */
	state: 'open' | 'continued';
	/** 当前答案通道 */
	channel: 'ui' | 'none';
	/** 是否已结算关闭 */
	closed: boolean;
};

/** 待答问题交互对象（官方 PendingQuestion 最小消费面） */
export type PendingQuestionInteraction = {
	/** 展示判别字段 */
	kind: 'question';
	/** 请求渲染键 */
	key: string;
	/** 会话 id（可选） */
	sessionId?: string;
	/** 问题列表 */
	questions: readonly AgentUserInputQuestion[];
	/** 提交答案 */
	answer: (input: PendingQuestionAnswerInput) => Promise<void>;
	/** 读取当前快照 */
	snapshot: () => PendingQuestionSnapshot;
	/** 可观察快照读取（renderer 注入语义兼容） */
	getSnapshot: () => PendingQuestionSnapshot;
	/** 订阅快照变化 */
	subscribe: (listener: () => void) => () => void;
};

/** 提交函数（返回值 false 表示宿主拒绝，保留可答状态） */
export type PendingQuestionSubmit = (
	submission: AgentUserInputSubmission,
) => Promise<boolean | void>;

/**
 * 判断请求是否为 Computer Use 审批题（与官方 selectApplicationApproval 同口径）
 *
 * @param request 用户输入请求
 * @returns 是否为 CUA 审批题
 */
export function isCuaApprovalRequest(request: AgentUserInputRequest | null): boolean {
	const questions = request?.questions;
	if (!Array.isArray(questions) || questions.length !== 1) {
		return false;
	}
	const item = questions[0];
	if (!item) {
		return false;
	}
	if (item.id !== 'cua-app-access' && item.id !== 'cua-system-input') {
		return false;
	}
	return item.intent?.kind === 'approval';
}

/**
 * 把单题答案转换为 ask 表单数据（字段名 = 问题 id，值 = 选中标签或自定义文本）
 *
 * @param answers 逐题答案
 * @returns 表单数据
 */
function toFormData(
	answers: readonly PendingQuestionAnswerItem[],
): AgentUserInputSubmission['data'] {
	const data: AgentUserInputSubmission['data'] = {};
	for (const item of answers) {
		const custom = typeof item.custom === 'string' ? item.custom.trim() : '';
		if (custom.length > 0) {
			data[item.id] = custom;
			continue;
		}
		if (item.selected.length === 1) {
			const only = item.selected[0];
			if (only !== undefined) {
				data[item.id] = only;
			}
			continue;
		}
		if (item.selected.length > 1) {
			data[item.id] = [...item.selected];
		}
	}
	return data;
}

/**
 * 由用户输入请求构造待答问题交互对象
 *
 * @param request 用户输入请求
 * @param submit 宿主提交回调
 * @returns 结构化交互对象；无结构化提问时返回 null
 */
export function createPendingQuestionInteraction(
	request: AgentUserInputRequest | null,
	submit: PendingQuestionSubmit,
): PendingQuestionInteraction | null {
	const questions = request?.questions;
	if (!request || !Array.isArray(questions) || questions.length === 0) {
		return null;
	}
	/** 是否已成功提交 */
	let closed = false;
	/** 是否正在提交（防重复触发） */
	let submitting = false;
	/** 当前快照 */
	let current: PendingQuestionSnapshot = { state: 'open', channel: 'ui', closed: false };
	/** 订阅者集合 */
	const listeners = new Set<() => void>();
	/** 通知订阅者快照变化 */
	const publish = (): void => {
		for (const listener of listeners) {
			listener();
		}
	};
	/** 提交答案 */
	const answer = async (input: PendingQuestionAnswerInput): Promise<void> => {
		if (closed || submitting) {
			return;
		}
		submitting = true;
		try {
			const result = await submit({ data: toFormData(input.answers) });
			if (result !== false) {
				closed = true;
				current = { state: 'open', channel: 'ui', closed: true };
				publish();
			}
		} catch {
			// info 提交异常由宿主 toast 提示，保留可答状态允许重试
		} finally {
			submitting = false;
		}
	};
	return {
		kind: 'question',
		key: `question:${request.requestId}`,
		questions,
		answer,
		snapshot: () => current,
		getSnapshot: () => current,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}
