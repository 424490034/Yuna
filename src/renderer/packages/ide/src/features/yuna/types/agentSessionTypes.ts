export type AgentSessionMessage = {
	role: 'user' | 'assistant' | 'system';
	content: string;
};

export type AgentLifecycleStatus =
	| 'running'
	| 'waiting_input'
	| 'completed'
	| 'failed'
	| 'stopped'
	| 'closed';

export type AgentContextMode = 'none' | 'full' | 'recent_n';

export type AgentRunProfile = 'explore' | 'full';

import type {
	AskSubmission,
	HtmlForm,
} from '../../../../../../../shared/ide/askForm/types';

/** ask 表单提交结果（表单数据 + 选项备注） */
export type AgentUserInputSubmission = AskSubmission;

/** 单题选项（cordis userQuestions 结构透传） */
export type AgentUserInputQuestionOption = {
	/** 选项标签 */
	label: string;
	/** 选项说明 */
	description?: string;
};

/** 单题展示意图（计划评审或审批决策） */
export type AgentUserInputQuestionIntent =
	| {
			/** 计划评审意图 */
			kind: 'plan-review';
			/** 通过选项标签 */
			approve: string;
			/** 被评审计划对应的工具调用 id */
			callId?: string;
	  }
	| {
			/** 审批决策意图（固定动作、无自由文本） */
			kind: 'approval';
			/** 允许选项标签 */
			approve: string;
			/** 拒绝选项标签 */
			reject: string;
			/** 可记住的长期选项对 */
			remember?: { approve: string; reject: string };
			/** 主体元数据（名称与可选图标） */
			subject?: { name: string; icon?: string };
			/** 本地化问题与范围文案 */
			display?: {
				/** 问题与范围正文 */
				question: { en: string; [locale: string]: string };
				/** 补充范围说明 */
				detail?: { en: string; [locale: string]: string };
				/** 允许按钮文案 */
				approve?: { en: string; [locale: string]: string };
			};
	  };

/** 结构化提问条目（供官方提问/审批卡消费） */
export type AgentUserInputQuestion = {
	/** 问题 id（答案解析时回显） */
	id: string;
	/** 问题正文 */
	question: string;
	/** 补充详情 */
	detail?: string;
	/** 分组标题 */
	header?: string;
	/** 选项列表 */
	options?: AgentUserInputQuestionOption[];
	/** 是否多选 */
	multiSelect?: boolean;
	/** 展示意图 */
	intent?: AgentUserInputQuestionIntent;
};

export type AgentUserInputRequest = {
	requestId: string;
	agentId: string;
	agentTitle: string;
	/** 模型原始 HTML */
	html: string;
	/** 主进程解析后的表单模型 */
	form: HtmlForm;
	/** 结构化提问列表（cordis userQuestions 来源时携带） */
	questions?: AgentUserInputQuestion[];
	createdAt: number;
	/** true=恢复态门（重启后无活 waiter，可两段式续跑；hydrate 时由快照标注） */
	interrupted?: boolean;
	/** 存在=降级灰态（快照损坏/上下文缺失，禁用操作按钮并提示原因） */
	interruptedReason?: string;
};

export type AgentSessionSnapshotAgent = {
	id: string;
	parentAgentId: string | null;
	parentToolCallId: string;
	title: string;
	subagentType?: string;
	runProfile: AgentRunProfile;
	background: boolean;
	status: AgentLifecycleStatus;
	lastOutputSummary: string;
	lastInputSummary: string;
	lastResultSummary: string;
	lastAssistantFullContent?: string;
	transcriptPath: string | null;
	startedAt: number;
	updatedAt: number;
	closedAt: number | null;
	contextMode: AgentContextMode;
	contextTurns: number | null;
	childAgentIds: string[];
	lastError: string | null;
	/** 本轮 token 用量（子代理消耗展示数据源；未采集时缺省） */
	usage?: {
		inputTokens: number;
		outputTokens: number;
		totalTokens?: number;
	};
	/** 完成度自评（0–100；周期探测回填，仅运行中透传） */
	completionPercent?: number;
	/** 只读会话标记（只读聚焦会话任务为 true；渲染层只读徽标数据源） */
	readOnly?: boolean;
	/** 结构化输出（schema 解析成功时存在） */
	structuredResult?: unknown;
	/** 输出 schema 模式 */
	schemaMode?: 'strict' | 'permissive';
	/** 严格模式校验失败并回退宽松模式 */
	schemaFallback?: boolean;
	messages: AgentSessionMessage[];
	liveThinking?: string;
	liveOutput?: string;
	liveAssistantContent?: string;
};

export type AgentSessionSnapshot = {
	agents: Record<string, AgentSessionSnapshotAgent>;
	pendingUserInput: AgentUserInputRequest | null;
};
