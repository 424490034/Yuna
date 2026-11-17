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

export type AgentUserInputRequest = {
	requestId: string;
	agentId: string;
	agentTitle: string;
	/** 模型原始 HTML */
	html: string;
	/** 主进程解析后的表单模型 */
	form: HtmlForm;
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
