import type { ComposerMode } from '../components/menus/ComposerPlusMenu';
import type { AgentSessionSnapshot, AgentUserInputRequest } from './agentSessionTypes';
import type { IdeChatQueueItem } from './queueTypes';
import type { GoalModeStateView, GoalView } from './goalTypes';
import type {
	CleanseProgressEventView,
	CleanseReportView,
	CleanseSkippedCheckerView,
} from './cleanseTypes';
import type { ToolRenderDetails } from '../vendor/shared/ide/toolRenderDetails';
import { MODEL_SPEED_IDS, type ModelSpeedId } from '../vendor/shared/ai/modelSpeedCapability';
import type { ChatErrorKind } from './threadTypes';

/** 与 main-src/llm/types.ts TurnTokenUsage 保持一致（渲染端独立定义，避免跨进程 import） */
export type TurnTokenUsage = {
	inputTokens?: number;
	outputTokens?: number;
	cacheReadTokens?: number;
	cacheWriteTokens?: number;
};

/** 与 main-src/settingsStore 一致（auto = 主模型分类器自适应档；persistent = 持久思考档，∞ 表示） */
export type ThinkingLevel = 'auto' | 'off' | 'low' | 'medium' | 'high' | 'max' | 'persistent';

// info 固定可选档位保持既有阶梯；persistent 由模型阶梯数据下发（面板/徽标按 level 渲染 ∞）
export const THINKING_EFFORT_IDS: Exclude<ThinkingLevel, 'off'>[] = [
	'auto',
	'low',
	'medium',
	'high',
	'max',
];

const ALL_THINKING: ThinkingLevel[] = ['auto', 'off', 'low', 'medium', 'high', 'max', 'persistent'];

export function coerceThinkingLevel(v: unknown): ThinkingLevel {
	// info 非法/缺失回退 high（默认开启思考且强度为高），与主进程 coerceIdeThinkingLevel 缺省一致
	const s = typeof v === 'string' ? v.toLowerCase().trim() : '';
	if (s === 'minimal') return 'low';
	return ALL_THINKING.includes(s as ThinkingLevel) ? (s as ThinkingLevel) : 'high';
}

export function coerceThinkingByModelId(raw: unknown): Record<string, ThinkingLevel> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, ThinkingLevel> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		out[k] = coerceThinkingLevel(v);
	}
	return out;
}

/** 收窄 per-model 速度表：仅合法速度字面量保留，其余剔除（缺省=跟随全局服务等级设置） */
export function coerceSpeedByModelId(raw: unknown): Record<string, ModelSpeedId> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, ModelSpeedId> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		if (typeof v === 'string' && MODEL_SPEED_IDS.includes(v as ModelSpeedId)) {
			out[k] = v as ModelSpeedId;
		}
	}
	return out;
}

/** 收窄"更大上下文"开关表：仅字面 true 视为开启，其余回退关闭 */
export function coerceOnOffByModelId(raw: unknown): Record<string, boolean> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, boolean> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		out[k] = v === true;
	}
	return out;
}

/** Agent 审阅：主进程解析出的待应用 unified diff 块 */
export type AgentPendingPatch = {
	id: string;
	chunk: string;
	relPath: string | null;
};

/** 子 Agent 嵌套流：与主线程事件共用 type，凭 parentToolCallId 区分 */
export type ChatStreamNest = { parentToolCallId?: string; nestingDepth?: number };

/** 与渲染端 ipcStreamNonceRef 配对，丢弃被 abort 的前一轮迟到 done/error */
export type ChatStreamNonce = { streamNonce?: number };

export type TeamRoleScope = {
	teamTaskId: string;
	teamExpertId: string;
	teamRoleKind: 'specialist' | 'reviewer' | 'lead';
	teamExpertName: string;
	teamRoleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
};

/** 与主进程 DapSessionSummary 一致的渲染端独立定义（避免跨进程 import） */
export type IdeDapSessionSnapshot = {
	id: string;
	threadId: string;
	adapter: string;
	program: string;
	state: 'launching' | 'configuring' | 'stopped' | 'running' | 'terminated';
	status: 'launching' | 'configuring' | 'stopped' | 'running' | 'terminated';
	cwd: string;
	launchedAt: string;
	lastUsedAt: string;
	capabilities: Record<string, unknown>;
	breakpointFiles: number;
	breakpointCount: number;
	functionBreakpointCount: number;
	outputBytes: number;
	outputTruncated: boolean;
	exitCode: number | null;
	needsConfigurationDone: boolean;
	stopReason?: string;
	stopDescription?: string;
	dapThreadId?: number;
	frameId?: number;
	frameName?: string;
	source?: string;
	line?: number;
	column?: number;
	instructionPointerReference?: string;
	parentThreadId?: string;
	childSessionIds?: string[];
};

/** ide_debug_result 事件载荷（与 debugCard/types.ts 的 IdeDebugResultEvent 同形；独立定义避免循环依赖） */
export interface IdeDebugResultPayload {
	/** 事件类型 */
	type: 'ide_debug_result';
	/** 聊天线程 id（缺省视为进程级结果） */
	threadId?: string;
	/** 调试 action 名 */
	action?: string;
	/** 结构化视图载荷（DebugStructuredView 形态，渲染层宽松校验） */
	view?: unknown;
}

/** ide_dap_state 事件种类（与主进程 DapSessionChangeKind 一致） */
export type IdeDapStateKind =
	| 'stopped'
	| 'continued'
	| 'exited'
	| 'terminated'
	| 'sessionListChanged'
	/** 断点快照变更：渲染层收到后重新拉取断点 */
	| 'breakpointsChanged'
	/** 主进程当前不产出该种类，保留以兼容既有消费方 */
	| 'output';

/** 自动重试原因码（与主进程 describeAutoRetryReason 输出一致；渲染层据此映射本地化文案） */
export type AutoRetryReason = 'rate-limit' | 'network' | 'server' | 'timeout' | 'transient';

/** 请求诊断的响应头快照 */
export type RequestTraceResponse = {
	/** 响应头到达时刻（epoch 毫秒） */
	at: number;
	/** HTTP 状态码（缺失时未知） */
	status?: number;
	/** 响应 id */
	requestId?: string;
	/** 传输类型 */
	transport: 'http' | 'websocket';
	/** 响应头（键小写） */
	headers?: Record<string, string>;
};

/** 请求诊断的重试记录 */
export type RequestTraceRetry = {
	/** 第几次重试（1 起） */
	attempt: number;
	/** 重试上限（未知则省略） */
	maxAttempts?: number;
	/** 重试发生时刻（epoch 毫秒） */
	at: number;
	/** 退避时长（毫秒） */
	delayMs: number;
	/** 失败状态码 */
	status?: number;
	/** 失败原因文案 */
	reason?: string;
};

/** 主进程 provider 请求实时诊断快照（连接线数据源） */
export type RequestTraceSnapshot = {
	/** 追踪 id（自增；新请求替换旧追踪） */
	id: number;
	/** provider 标识 */
	provider: string;
	/** 模型标识 */
	model: string;
	/** 基址主机 */
	host?: string;
	/** 请求发出时刻（epoch 毫秒） */
	startedAt: number;
	/** 当前尝试序号（1 起） */
	attempt: number;
	/** 已发生的重试（按序） */
	retries: RequestTraceRetry[];
	/** 当前尝试响应头 */
	response?: RequestTraceResponse;
	/** 当前尝试首个数据帧时刻 */
	firstFrameAt?: number;
	/** 当前尝试最近数据帧时刻 */
	lastFrameAt?: number;
	/** 当前尝试最近心跳时刻 */
	lastPingAt?: number;
	/** 最近数据帧事件名 */
	lastEvent?: string;
	/** 累计数据帧 */
	frames: number;
	/** 累计心跳 */
	pings: number;
	/** 累计字符 */
	chars: number;
	/** 最长帧间静默（毫秒） */
	longestGapMs: number;
	/** 结束时刻（存活时省略） */
	endedAt?: number;
};


type ChatStreamPayloadCore =
	| ({ threadId: string; type: 'delta'; text: string; teamRoleScope?: TeamRoleScope } & ChatStreamNest)
	| {
			threadId: string;
			type: 'done';
			text: string;
			pendingAgentPatches?: AgentPendingPatch[];
			usage?: TurnTokenUsage;
			/** 仍有运行中后台任务/待投递结果：渲染层保持等待态，不呈现「已完成」 */
			awaitingAsyncWork?: boolean;
			/** 终态轮次的持久化状态：中止/失败轮随 done 下发，渲染层在回读前即可呈现终止标记 */
			terminalStatus?: 'aborted' | 'failed';
			teamRoleScope?: TeamRoleScope;
	  }
	| {
			threadId: string;
			type: 'error';
			message: string;
			/** HTTP 状态码（如 429/401/503） */
			statusCode?: number;
			/** 错误码（如 AIRUNTIME_*） */
			errorCode?: string;
			/** 是否可重试 */
			retryable?: boolean;
			/** 上游原始错误详情（与日志同口径，界面展开显示） */
			detail?: string;
			/** 规范错误类别（主进程透传时优先采用） */
			kind?: ChatErrorKind;
			/** 配额重置时间（epoch 毫秒；存在时展示重置提示） */
			resetsAtMs?: number;
			/** 建议的重试等待（毫秒；存在时展示等待提示） */
			retryAfterMs?: number;
			teamRoleScope?: TeamRoleScope;
	  }
	| {
			threadId: string;
			type: 'context_overflow_recovered';
			/** 恢复尝试序号（1 起） */
			attempt: number;
			/** 触发恢复的模型 id（缺省省略） */
			modelId?: string;
			teamRoleScope?: TeamRoleScope;
	  }
	| {
			threadId: string;
			type: 'context_usage';
			/** 产出该用量的会话模型条目 id（渲染层据此判定是否仍可采信） */
			modelId: string;
			/** 压缩后历史 token（权威「已用」口径：usage 锚定估算，与压缩判定同口径） */
			usedTokens: number;
			/** 压缩前历史 token（供 UI 标注本轮发生了压缩及压缩释放量） */
			preCompactTokens: number;
			/** 压缩触发上限（token；计量条环形进度上限） */
			thresholdTokens: number;
			/** 名义上下文窗口（token；已扣除前的模型窗口，供 tooltip 展示） */
			windowTokens: number;
			/** 本轮压缩级别（none=未触发压缩） */
			level: 'none' | 'budget' | 'summary' | 'fallback';
			/** 非消息前缀（system prompt + 工具定义）token 估算（无权威值时渲染层回退补齐） */
			nonMessagePrefixTokens?: number;
	  }
	| ({ threadId: string; type: 'tool_call'; name: string; args: string; toolCallId: string; teamRoleScope?: TeamRoleScope } & ChatStreamNest)
	| ({
			threadId: string;
			type: 'tool_result';
			name: string;
			result: string;
			success: boolean;
			toolCallId: string;
			/** main 进程显示预算截断标记（仅 IPC 副本，会话记录与模型上下文保留完整结果） */
			displayTruncated?: boolean;
			/** bash 命令结束目录与起始目录不同（下一条命令仍从自身 cwd 开始） */
			movedCwd?: boolean;
			/** bash 命令结束时处于 set -e 状态（下一条命令默认关闭） */
			errexit?: boolean;
			/** 媒体源文件绝对路径（工具结果显式提供时透传展示） */
			mediaPath?: string;
			/** 媒体应展示的目标列表（工具结果显式提供时透传展示） */
			displayTargets?: string[];
			teamRoleScope?: TeamRoleScope;
	  } & ChatStreamNest)
	| ({
			threadId: string;
			type: 'tool_render_details';
			toolCallId: string;
			name?: string;
			details: ToolRenderDetails;
			teamRoleScope?: TeamRoleScope;
	  } & ChatStreamNest)
	| ({
			threadId: string;
			type: 'tool_input_delta';
			name: string;
			partialJson: string;
			index: number;
			teamRoleScope?: TeamRoleScope;
	  } & ChatStreamNest)
	| ({ threadId: string; type: 'thinking_delta'; text: string; teamRoleScope?: TeamRoleScope } & ChatStreamNest)
	| ({
			threadId: string;
			type: 'tool_progress';
			name: string;
			phase: string;
			detail?: string;
			teamRoleScope?: TeamRoleScope;
	  } & ChatStreamNest)
	| {
			threadId: string;
			type: 'tool_approval_request';
			approvalId: string;
			toolName: string;
			command?: string;
			path?: string;
			/** 可读动作摘要（能力工具等无命令/路径形态的工具在审批卡展示） */
			detail?: string;
			/** 子任务审批标识（存在时渲染层标注「来自子任务」，主轮审批不下发） */
			agentId?: string;
	  }
	| {
			threadId: string;
			type: 'tool_approval_dismissed';
			/** 已落定/取消的审批门 id（渲染层据此撤卡） */
			approvalId: string;
	  }
	| {
			threadId: string;
			type: 'cfg_approval_request';
			approvalId: string;
			path: string;
			previous: string;
			value: string;
			save: boolean;
			shadowedBy?: string;
	  }
	| {
			threadId: string;
			type: 'plan_question_request';
			requestId: string;
			question: { text: string; options: { id: string; label: string }[]; freeform?: boolean };
			teamRoleScope?: TeamRoleScope;
	  }
	| {
			threadId: string;
			type: 'user_input_request';
			request: AgentUserInputRequest;
			teamRoleScope?: TeamRoleScope;
	  }
	| {
			threadId: string;
			type: 'user_input_dismissed';
			/** 已落定/取消的提问门 id（渲染层据此撤卡） */
			requestId: string;
	  }
	| {
			threadId: string;
			type: 'agent_mistake_limit';
			recoveryId: string;
			consecutiveFailures: number;
			threshold: number;
	  }
	| {
			threadId: string;
			type: 'agent_first_chunk_gate';
			gateId: string;
			/** 首包预警时限（毫秒；已到点触发本弹窗） */
			warnMs: number;
			/** 首包终止时限（毫秒；继续等待后剩余时间内仍未出包则自动中止） */
			terminateMs: number;
	  }
	| {
			threadId: string;
			type: 'sub_agent_background_done';
			parentToolCallId: string;
			agentId: string;
			result: string;
			success: boolean;
	  }
	| {
			threadId: string;
			type: 'advisor_note';
			notes: Array<{ severity: string; text: string }>;
	  }
	| {
			threadId: string;
			type: 'agent_ui_hint';
			/** 是否成功（false 用警示色） */
			ok?: boolean;
			/** 提示正文（侧路问答结果 / 自动重置建议） */
			message: string;
			/** 侧路轮 id（结果回填定位；侧路问答事件携带） */
			sideTurnId?: string;
			/** 触发的侧路文件命令名（侧路问答事件携带） */
			sideCommand?: string;
			/** 侧路问答是否被取消 */
			sideCancelled?: boolean;
	  }
	| {
			type: 'voice_fallback_notice';
			/** 回退前配置的引擎标识（edge/local） */
			engine: string;
			/** 回退原因可读文案 */
			reason: string;
	  }
	| {
			type: 'knowledge_writeback_update';
			/** 关联线程 */
			threadId: string;
			/** 来源助手消息 */
			assistantMessageId: string;
			/** 关联任务（候选审核可缺省） */
			jobId?: string;
			/** 事件类型 */
			kind: 'job' | 'candidate';
	  }
	| {
			type: 'agent_pause_state';
			/** 关联线程（进程级事件缺省为空） */
			threadId?: string;
			/** 是否成功 */
			ok: boolean;
			/** 是否处于暂停态 */
			paused: boolean;
			/** 当前驻留中的运行数 */
			activeHolds?: number;
			/** 已暂停时长（毫秒） */
			pausedForMs?: number;
			/** 是否超时告警 */
			overdue?: boolean;
			/** 失败原因 */
			error?: string;
	  }
	| {
			threadId: string;
			type: 'continuation_scheduled';
			/** 本轮为第几次自动续跑（用户消息之间计数） */
			round: number;
			/** 自动续跑上限 */
			maxRounds: number;
			/** 续跑原因：传输截断自愈 / 空停 / 步数耗尽 / 正文内联 edit 载荷 / 意外停 / 未完成待办 */
			reason:
				| 'transport-truncated'
				| 'empty-stop'
				| 'budget'
				| 'inline-edit'
				| 'unexpected-stop'
				| 'unfinished-todo';
	  }
	| {
			threadId: string;
			type: 'model_fallback';
			/** 触发回退的模型条目 id（缺省=默认模型） */
			fromModelId?: string;
			/** 切换到的回退模型条目 id */
			toModelId: string;
			/** 回退尝试序号（1 起） */
			attempt: number;
	  }
	| {
			threadId: string;
			type: 'vision_fallback';
			/** 兜底模型条目 id */
			modelId: string;
			/** 兜底模型展示名（气泡角标文案数据源） */
			modelName: string;
	  }
	| {
			threadId: string;
			type: 'auto_retry';
			/** 重试进行态：retrying=退避等待中；cleared=退避结束/开跑（渲染层清除） */
			status: 'retrying' | 'cleared';
			/** 当前第几次重试（1 起；status=retrying 时携带） */
			attempt?: number;
			/** 自动重试上限（status=retrying 时携带） */
			maxAttempts?: number;
			/** 重试原因码（status=retrying 时携带） */
			reason?: AutoRetryReason;
			/** 退避时长（毫秒；status=retrying 时携带） */
			delayMs?: number;
			/** 预计恢复时间（epoch 毫秒；倒计时数据源，缺失时只显示次数/原因） */
			deadlineEpochMs?: number;
	  }
	| {
			threadId: string;
			type: 'request_trace';
			/** provider 请求实时诊断快照（新请求以更大 id 替换旧快照） */
			trace: RequestTraceSnapshot;
	  }
	| {
			threadId: string;
			type: 'thread_title_updated';
			title: string;
	  }
	| {
			threadId: string;
			type: 'threads_focus_changed';
			/** 本窗口焦点登记变更后的线程（自动化/调试直连 select 后定向推送；渲染层据此同步 currentId） */
	  }
	| {
			threadId: string;
			type: 'ide_dap_state';
			/** DAP 会话 id */
			sessionId: string;
			/** 变更种类 */
			kind: IdeDapStateKind;
			/** 停止原因 */
			stopReason?: string;
			/** DAP 线程号 */
			dapThreadId?: number;
			/** 停止帧 */
			frameId?: number;
			/** 停止源文件 */
			source?: string;
			/** 停止行号 */
			line?: number;
			/** 停止列号 */
			column?: number;
			/** 全部会话快照（发送时刻全量） */
			sessions: IdeDapSessionSnapshot[];
	  }
	| IdeDebugResultPayload
	| {
			threadId: string;
			type: 'async_job_update';
			/** 事件类别：async_result=结果投递派发 / steer=续跑轮派发 / job_settled=任务结算通知 / jobs_changed=状态迁移合帧 */
			kind: 'async_result' | 'steer' | 'job_settled' | 'jobs_changed';
			/** job_settled 附带的任务标识 */
			jobId?: string;
			/** job_settled 附带的结算状态（cancelled=被中止或对话重写作废，非失败） */
			status?: 'completed' | 'failed' | 'cancelled';
			/** job_settled 附带的任务标签 */
			label?: string;
	  }
	| {
			threadId: string;
			type: 'goal_updated';
			/** 目标档案（null=目标已清除） */
			goal: GoalView | null;
			/** 目标模式完整状态（null=无目标） */
			state: GoalModeStateView | null;
	  }
	| {
			threadId: string;
			type: 'agent_session_sync';
			session: AgentSessionSnapshot;
	  }
	| {
			threadId: string;
			type: 'team_phase';
			phase: 'researching' | 'planning' | 'preflight' | 'proposing' | 'executing' | 'reviewing' | 'synthesizing' | 'delivering' | 'cancelled';
	  }
	| {
			threadId: string;
			type: 'team_task_created';
			task: {
				id: string;
				expertId: string;
				expertAssignmentKey?: string;
				expertName: string;
				roleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
				description: string;
				status: 'pending' | 'blocked' | 'in_progress' | 'completed' | 'failed' | 'revision';
				dependencies?: string[];
				acceptanceCriteria?: string[];
			};
	  }
	| {
			threadId: string;
			type: 'team_expert_started';
			taskId: string;
			expertId: string;
	  }
	| {
			threadId: string;
			type: 'team_task_status';
			taskId: string;
			expertId: string;
			status: 'pending' | 'blocked';
	  }
	| {
			threadId: string;
			type: 'team_expert_progress';
			taskId: string;
			expertId: string;
			message?: string;
			delta?: string;
			/** 专家流式作用域（存在时渲染层按角色工作流消费增量） */
			teamRoleScope?: TeamRoleScope;
	  }
	| {
			threadId: string;
			type: 'team_expert_done';
			taskId: string;
			expertId: string;
			success: boolean;
			result: string;
			/** 状态覆盖（revision 等非完成/失败终态直达；缺省按 success 映射） */
			status?: 'pending' | 'blocked' | 'in_progress' | 'completed' | 'failed' | 'revision';
	  }
	| {
			threadId: string;
			type: 'team_review';
			verdict: 'approved' | 'revision_needed';
			summary: string;
	  }
	| {
			threadId: string;
			type: 'team_lead_final';
			summary: string;
	  }
	| {
			threadId: string;
			type: 'team_plan_summary';
			summary: string;
	  }
	| {
			threadId: string;
			type: 'team_preflight_review';
			verdict: 'ok' | 'needs_clarification';
			summary: string;
	  }
	| {
			threadId: string;
			type: 'team_error';
			/** 错误来源（lead 规划 / 专家生成） */
			scope: 'lead' | 'expert';
			/** 用户可读的错误原因（如模型未配置） */
			message: string;
	  }
	| {
			threadId: string;
			type: 'team_plan_proposed';
			proposalId: string;
			summary: string;
			tasks: Array<{
				expert: string;
				expertName: string;
				roleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
				task: string;
				dependencies?: string[];
				acceptanceCriteria?: string[];
			}>;
			preflightSummary?: string;
			preflightVerdict?: 'ok' | 'needs_clarification';
	  }
	| {
			threadId: string;
			type: 'team_plan_decision';
			proposalId: string;
			approved: boolean;
	  }
	| {
			threadId: string;
			type: 'team_plan_revised';
			revisionId: string;
			summary: string;
			reason: string;
			tasks: Array<{
				id: string;
				expertId: string;
				expert: string;
				expertAssignmentKey?: string;
				expertName: string;
				roleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
				task: string;
				dependencies?: string[];
				acceptanceCriteria?: string[];
			}>;
			addedTaskIds: string[];
			removedTaskIds: string[];
			keptTaskIds: string[];
	  }
	| {
			threadId: string;
			type: 'team_session_sync';
			/** 主进程最新团队快照（提案挂起时推送；渲染层按 pendingProposalId 漂移检测消费） */
			teamSession?: Record<string, unknown> | null;
	  }
	| {
			threadId: string;
			type: 'queue_flushed';
			/** 被终止/意外错误释放的待发送条目（FIFO 顺序，渲染层合并回填草稿） */
			items: IdeChatQueueItem[];
	  }
	| {
			threadId: string;
			type: 'queue_update';
			/** 该会话全量待发送队列（替换语义） */
			queue: IdeChatQueueItem[];
			/** 会话级暂停标记 */
			paused: boolean;
			/** 队首已被 agent 消费（流式引导/下一请求引导）的条数，不可撤回 */
			liveSteered?: number;
	  }
	| {
			threadId: string;
			type: 'queue_item_failed';
			/** 派发失败并被移出队列的条目（渲染层回填/提示用） */
			item: IdeChatQueueItem;
	  }
	| {
			threadId: string;
			type: 'queue_dispatched';
			/** 队列自动派发已在主进程开启新轮（渲染层据此重挂 in-flight 路由并重载消息） */
	  }
	| {
			threadId: string;
			type: 'irc_relay';
			/** 发送 agent id */
			from: string;
			/** 接收 agent id */
			to: string;
			/** 消息正文 */
			body: string;
	  }
	| {
			threadId: string;
			type: 'loop_round_dispatched';
			/** 循环轮已在主进程派发（渲染层据此重挂 in-flight 路由，恢复流式渲染与停止键） */
	  }
	| {
			threadId: string;
			type: 'loop_state';
			/** 运行态（armed=待首个循环体 / running=循环体执行中 / paused=中止或失败后暂停）；缺省=循环已停止/结束（渲染层清除状态行） */
			status?: 'armed' | 'running' | 'paused';
			/** 已完成循环轮数（status 缺省时可省） */
			round?: number;
			/** 轮数上限（status 缺省时可省） */
			maxRounds?: number;
	  }
	| {
			threadId: string;
			type: 'cleanse_started';
			/** 运行 id */
			runId: string;
			/** 项目根目录 */
			workspaceRoot: string;
	  }
	| {
			threadId: string;
			type: 'cleanse_progress';
			/** 运行 id */
			runId: string;
			/** 循环进度事件 */
			event: CleanseProgressEventView;
	  }
	| {
			threadId: string;
			type: 'cleanse_report';
			/** 运行 id */
			runId: string;
			/** 完成报告 */
			report: CleanseReportView;
			/** 缺失检查器 */
			skipped: CleanseSkippedCheckerView[];
	  }
	| {
			threadId: string;
			type: 'cleanse_failed';
			/** 运行 id */
			runId: string;
			/** 失败原因 */
			error: string;
	  }
	| {
			threadId: string;
			type: 'cleanse_conflict';
			/** 运行 id */
			runId: string;
			/** 文件所有权冲突 */
			conflict: { file: string; worker: number; action: string };
	  };

export type ChatStreamPayload = ChatStreamPayloadCore & ChatStreamNonce;

/**
 * 主进程下发的线程权威上下文用量（每轮发送后由压缩判定处产出）
 * 渲染层计量条优先消费该值，未下发时才回退本地估算
 */
export type ThreadContextUsage = {
	threadId: string;
	modelId: string;
	usedTokens: number;
	preCompactTokens: number;
	thresholdTokens: number;
	windowTokens: number;
	level: 'none' | 'budget' | 'summary' | 'fallback';
	/** 非消息前缀（system prompt + 工具定义）token 估算 */
	nonMessagePrefixTokens: number;
};

/** Skill 创建向导：用户输入在 `userNote`；主进程注入内置系统提示并写入简短可见气泡 */
export type ChatSkillCreatorPayload = {
	userNote: string;
	scope: 'user' | 'project';
};

/** Rule 创建向导 */
export type ChatRuleCreatorPayload = {
	userNote: string;
	ruleScope: 'always' | 'glob' | 'manual';
	globPattern?: string;
};

/** Subagent 创建向导 */
export type ChatSubagentCreatorPayload = {
	userNote: string;
	scope: 'user' | 'project';
};

/** Plan Build：主进程将计划全文注入系统上下文（优先读磁盘），短文本仅作用户可见气泡 */
export type ChatPlanExecutePayload = {
	fromAbsPath?: string;
	inlineMarkdown?: string;
	planTitle?: string;
};

/** `chat:send` IPC 载荷（与主进程一致） */
export type ChatSendPayload = {
	threadId: string;
	text: string;
	mode?: ComposerMode;
	/** `auto` 或用户模型条目 id */
	modelId?: string;
	/** 与 `text` 二选一：走 Skill Creator 分支时传此项，`text` 可为空字符串 */
	skillCreator?: ChatSkillCreatorPayload;
	ruleCreator?: ChatRuleCreatorPayload;
	subagentCreator?: ChatSubagentCreatorPayload;
	planExecute?: ChatPlanExecutePayload;
	/** 本轮选中的知识库 id（主进程注入 system 上下文，模型直接按 ID 调 kb__search） */
	knowledgeBaseIds?: number[];
	/** 本轮选中的知识库文档项 id（主进程注入文档引用清单，模型按 itemId 调 kb__read） */
	knowledgeItemIds?: string[];
	/** 与 beginStream 同步递增，防止快速连发时前一轮迟到的 done 清空新一轮流 */
	streamNonce?: number;
};

/** `plan:save` IPC 载荷 */
export type PlanSavePayload = {
	filename: string;
	content: string;
};

/** `plan:save` IPC 返回值 */
export type PlanSaveResult = {
	ok: boolean;
	path?: string;
	/** 工作区内相对路径（`.yuna/plans/...`），便于在编辑器中打开 */
	relPath?: string;
	error?: string;
};

/** 与 `usageStats:get` 主进程返回一致 */
export type UsageStatsAgentDay = { add: number; del: number };

export type UsageStatsTokenEvent = {
	at: number;
	modelId: string;
	providerId?: string;
	threadId?: string;
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	mode?: string;
	purpose?: string;
	background?: boolean;
	usageKey?: string;
};

export type UsageStatsGetResponse =
	| { ok: true; dataDir: string; agentLineByDay: Record<string, UsageStatsAgentDay>; tokenEvents: UsageStatsTokenEvent[] }
	| { ok: false; reason: 'disabled' }
	| { ok: false; reason: 'no-directory' };

/** `usageStats:range` 范围事实（与主进程 UsageFacts 契约一致） */
export type UsageStatsRangeFacts = {
	requests: number;
	failed: number;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	totalTokens: number;
	costTotal: number;
	noCacheInputCost: number;
	cachedPromptCost: number;
	ttftSum: number;
	ttftN: number;
	durationSum: number;
	durationN: number;
	tpsSum: number;
	tpsN: number;
};

/** `usageStats:range` 派生指标 */
export type UsageStatsRangeMetrics = {
	tokensPerSecond: number | null;
	cacheRate: number | null;
	cacheSavings: number | null;
	errorRate: number | null;
	avgLatencyMs: number | null;
	avgTtftMs: number | null;
};

/** `usageStats:range` side channel 归属行 */
export type UsageStatsRangeSideChannelRow = {
	category: string;
	decision: boolean;
	requests: number;
	failed: number;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	totalTokens: number;
	costTotal: number;
};

/** `usageStats:range` 主进程返回 */
export type UsageStatsRangeResponse =
	| {
			ok: true;
			fromMs: number;
			toMs: number;
			facts: UsageStatsRangeFacts;
			metrics: UsageStatsRangeMetrics;
			exact: boolean;
			dirtyHours: number[];
			/** 区间内 side channel 归属（会话轮次不入列） */
			sideChannels?: UsageStatsRangeSideChannelRow[];
			/** 查询缓存状态（fresh/cached/stale/...） */
			cache?: string;
			/** 是否回退旧值 */
			stale?: boolean;
	  }
	| { ok: false; reason: 'disabled' }
	| { ok: false; reason: 'no-directory' }
	| { ok: false; error: string };

/** 自动更新状态（与 main-src/autoUpdate.ts 保持一致） */
export type AutoUpdateStatus =
	| { state: 'idle' }
	| { state: 'checking' }
	| { state: 'available'; info: { version: string; releaseDate?: string; releaseNotes?: string } }
	| { state: 'not-available'; reason?: 'unsupported' }
	| { state: 'downloading'; progress: { percent: number; bytesPerSecond: number; total: number; transferred: number } }
	| { state: 'paused'; progress: { percent: number; bytesPerSecond: number; total: number; transferred: number } }
	| { state: 'downloaded'; platform: string; isSigned: boolean; downloadPath?: string }
	| { state: 'error'; message: string };

/** 侧边对话创建请求（threads:createSide） */
export type SideConversationCreateRequest = {
	/** 主会话线程 id（父线程） */
	parentThreadId: string;
	/** 可选 Tab 标题 */
	title?: string;
	/** 可选起始上下文（来自主对话选区/锚点） */
	initialContext?: {
		/** 主对话选中的文本片段 */
		selectedText?: string;
		/** 发起入口所在的主对话消息 id */
		anchorMessageId?: string;
	};
};

/** 侧边对话列表请求（threads:listSide，按父线程查询，冷恢复用） */
export type SideConversationListRequest = {
	/** 主会话线程 id（父线程） */
	parentThreadId: string;
};

/** 摘要回传请求（chat:sideSummary，用户手动触发） */
export type SideSummaryRequest = {
	/** 侧边对话线程 id */
	threadId: string;
};
