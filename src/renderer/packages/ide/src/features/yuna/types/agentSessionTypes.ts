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
	UserInputAnswers,
	UserInputDefaultValue,
	UserInputFieldKind,
	UserInputOptionNote,
	UserInputValidation,
} from '../../../../../../../shared/ide/userInputForm';

export type AgentUserInputChoice = {
	label: string;
	description: string;
};

export type AgentUserInputQuestion = {
	id: string;
	header: string;
	question: string;
	options?: AgentUserInputChoice[];
	/** 字段类型（缺省等价既有单选） */
	kind?: UserInputFieldKind;
	/** 多选简写（等价 kind=multiple） */
	multiple?: boolean;
	/** 字段级校验规则 */
	validation?: UserInputValidation;
	/** 文本/数字输入占位符 */
	placeholder?: string;
	/** 字段下方辅助说明 */
	help?: string;
	/** 字段默认值（预填与超时提交共用） */
	defaultValue?: UserInputDefaultValue;
	/** 是否提供自由填写的「其他」项 */
	allowOther?: boolean;
	/** 是否允许为任意选项附加备注 */
	allowNotes?: boolean;
};

/** 结构化提问提交的答案与选项备注 */
export type AgentUserInputSubmission = {
	answers: UserInputAnswers;
	optionNotes?: UserInputOptionNote[];
};

export type AgentUserInputRequest = {
	requestId: string;
	agentId: string;
	agentTitle: string;
	questions: AgentUserInputQuestion[];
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
