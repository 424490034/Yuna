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

export type AgentUserInputChoice = {
	label: string;
	description: string;
};

export type AgentUserInputQuestion = {
	id: string;
	header: string;
	question: string;
	options: AgentUserInputChoice[];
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
	messages: AgentSessionMessage[];
	liveThinking?: string;
	liveOutput?: string;
	liveAssistantContent?: string;
};

export type AgentSessionSnapshot = {
	agents: Record<string, AgentSessionSnapshotAgent>;
	pendingUserInput: AgentUserInputRequest | null;
};
