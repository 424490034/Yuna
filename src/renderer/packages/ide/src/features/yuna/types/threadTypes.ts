/** 会话末轮状态（主进程按真实消息终态与中断恢复标记透传；缺省表示无状态徽标） */
export type ThreadTurnStatus = 'interrupted' | 'error' | 'aborted';

export type ThreadInfo = {
	id: string;
	title: string;
	updatedAt: number;
	createdAt?: number;
	previewCount: number;
	hasUserMessages?: boolean;
	/** 线程级模型覆盖（会话各自记忆的模型条目 id；缺省回落全局默认模型） */
	modelId?: string;
	/** DSH sessions.create 接受的 agent preset 投影；普通 IDE 线程缺省。 */
	dshAgentPreset?: string;
	isToday?: boolean;
	isAwaitingReply?: boolean;
	hasAgentDiff?: boolean;
	additions?: number;
	deletions?: number;
	filePaths?: string[];
	fileCount?: number;
	subtitleFallback?: string;
	/** 历史搜索正文命中片段（仅搜索期派生行携带，用于列表行高亮展示） */
	searchSnippet?: string;
	tokenUsage?: { totalInput: number; totalOutput: number };
	fileStateCount?: number;
	/** 是否置顶（置顶会话在列表中排在其余会话之前） */
	pinned?: boolean;
	/** 侧边对话父线程 id（普通会话无此字段；带此字段的线程不进入主会话列表） */
	parentThreadId?: string;
	/** fork 来源父会话 id（普通会话无此字段；仅用于列表 Fork 徽标与父标题提示） */
	forkedFromThreadId?: string;
	/** 末轮状态（中断/错误/中止；缺省表示无状态徽标） */
	turnStatus?: ThreadTurnStatus;
};

/** 侧边对话带入的起始上下文（来自主对话选区/最近进展） */
export type SideConversationContext = {
	/** 主对话选中的文本片段（截断后传入） */
	selectedText?: string;
	/** 主对话最近进展摘要（创建时快照继承） */
	recentProgressDigest?: string;
};

/** 侧边对话 Tab 渲染态（一个主会话最多 5 个） */
export type SideConversationTab = {
	/** 侧边对话线程 id */
	threadId: string;
	/** Tab 标题 */
	title: string;
	/** 创建时间戳（毫秒） */
	createdAt: number;
	/** 发起该侧边对话的主对话消息锚点 */
	anchorMessageId?: string;
	/** 创建时带入的起始上下文（引用块渲染源） */
	initialContext?: SideConversationContext;
};

/** 按 parentThreadId 分组的侧边对话状态（localStorage 持久化结构） */
export type SideTabStateByParent = {
	/** 每个主会话线程的侧边 Tab 列表 */
	tabsByParent: Record<string, SideConversationTab[]>;
	/** 每个主会话线程上次浏览的 Tab id（切换跟随恢复用） */
	activeByParent: Record<string, string | null>;
};

export type ThreadListVersion = {
	id: string;
	updatedAt: number;
};

import type { UserMessagePart } from '../utils/messageParts';
import type { DesignBrief } from '../../../../../../../shared/ide/discussionSettings';

/** aside 消息任务元数据（后台任务结果投递卡片数据源；与主进程 IdeChatAsyncJobMeta 字段一致） */
export type ChatAsyncJobMeta = {
	jobId: string;
	type: string;
	status: string;
	startTime: number;
	label: string;
	/** 投递消息身份（system-notice=系统事件通知，非用户发言；缺省按历史数据视为无标注） */
	origin?: string;
	/**
	 * 系统事件信封（模型侧框架文本；不含结果正文）。
	 * 渲染层据此从落库正文剥离前缀——信封是写给模型的指令，不得展示给用户。
	 */
	notice?: string;
	/** 该投递是否发起了本轮（true=投递轮；缺省=轮内折入的结果追加） */
	initiatesTurn?: boolean;
};

/** 异步通知旁注元数据（notify 命中批次系统事件卡数据源；与主进程 IdeChatAsyncNotifyMeta 字段一致） */
export type ChatAsyncNotifyMeta = {
	/** 投递消息身份（system-notice=系统事件通知，非用户发言；缺省按历史数据视为无标注） */
	origin?: string;
	/**
	 * 系统事件信封（模型侧框架文本；不含通知正文）。
	 * 渲染层据此从落库正文剥离前缀——信封是写给模型的指令，不得展示给用户。
	 */
	notice?: string;
	/** 该通知是否发起了本轮（true=通知投递轮；缺省=轮内折入的通知追加） */
	initiatesTurn?: boolean;
};

/** 压缩提示元数据（上下文压缩后注入的摘要消息；与主进程 CompactionNoticeMeta 字段一致） */
export type ChatCompactionMeta = {
	/**
	 * 压缩来源：summary=LLM 摘要替换 / fallback=丢弃最旧的标记兜底 / budget=预算裁剪落库
	 * budget 表示模型上下文侧的工具结果正文被裁为占位，原文仍在会话文件中（展示层可见）
	 */
	level: 'summary' | 'fallback' | 'budget' | 'branch';
	/**
	 * 已被后续压缩取代（历史压缩）：摘要正文降级为占位。
	 * 与主进程 CompactionNoticeMeta 字段一致。
	 */
	superseded?: boolean;
	/** 被压缩（替换为摘要）的消息条数 */
	compressedCount: number;
	/**
	 * 死路告警文案（压缩后残余仍贴近阈值时非空）。
	 * 非空表示本次压缩未腾出足够空间，下一轮会立即再次触发压缩——
	 * 渲染层据此在提示卡上给出警示，避免用户看到反复压缩却无解释。
	 */
	deadEndWarning?: string;
	/** 保留原文的最近消息条数 */
	keptCount: number;
	/** 压缩方法（可选；缺失时卡片不展示方法标签，与分隔线同一值域口径） */
	method?: string;
	/** 压缩前 token 估算（可选；与压缩后同时具备时展示前后对比） */
	tokensBefore?: number;
	/** 压缩后 token 估算（可选；与压缩前同时具备时展示前后对比） */
	tokensAfter?: number;
	/** snapcompact 归档帧数（可选；主进程缺省不提供时不展示帧数） */
	snapcompactFrames?: number;
	/** 估算释放的 token 数（展示用，可缺省） */
	freedTokens?: number;
	/** 压缩发生时间戳（毫秒） */
	at: number;
	/** 显示用短摘要（折叠态预览；与主进程 CompactionNoticeMeta 一致，缺省不展示） */
	displaySummary?: string;
	/**
	 * 被压缩区间内 TaskCreate 工具调用 id 集合（子 Agent 卡片锚点；与主进程 CompactionNoticeMeta 一致）。
	 * 压缩丢弃了原 assistant 消息，渲染层据此把卡片挂回压缩点之后。
	 */
	anchoredTaskCallIds?: string[];
};

/** 分支摘要卡元数据（来源分支 + 摘要正文 + 可选详情；由真实 branch_summary 条目派生） */
export type ChatBranchSummaryMeta = {
	/** 来源分支 entry id（缺省=根分叉，不展示来源） */
	fromId?: string;
	/** 摘要正文（空串视为无摘要，不渲染卡片） */
	summary: string;
	/** 可选详情正文（缺省不展示） */
	details?: string;
};

/** 对话错误的规范处置类别（沿用错误分类核心的既有词汇，禁止另起同义词）。 */
export type ChatErrorKind =
	| 'quota_billing'
	| 'quota_window'
	| 'rate_limit'
	| 'concurrency_limit'
	| 'capacity_exhausted'
	| 'server_error'
	| 'auth_failed'
	| 'policy_denied'
	| 'signed_content_rejected'
	| 'context_overflow'
	| 'payload_rejected'
	| 'transport_transient'
	| 'retries_exhausted'
	| 'aborted'
	| 'tool_unresolved'
	| 'malformed_function_call'
	| 'content_blocked'
	| 'empty_response'
	| 'unknown';

/** 失败轮结构化错误信息（与主进程日志同口径）。
 * info 实时失败轮由 error 事件携带；落库后详情已并入 content，界面以 content 为准。 */
export type ChatMessageErrorInfo = {
	/** HTTP 状态码（如 429/401/503） */
	statusCode?: number;
	/** 错误码（如 AIRUNTIME_*） */
	code?: string;
	/** 是否可重试 */
	retryable?: boolean;
	/** 上游原始错误详情 */
	detail?: string;
	/** 规范错误类别（事件携带时优先采用，缺省由渲染层按既有字段推导） */
	kind?: ChatErrorKind;
	/** 配额重置时间（epoch 毫秒；存在时展示重置提示） */
	resetsAtMs?: number;
	/** 建议的重试等待（毫秒；存在时展示等待提示） */
	retryAfterMs?: number;
};

/** 审查建议旁注元数据（分级建议 + 产出时间） */
export type ChatAdvisorMeta = {
	notes: Array<{ severity: string; text: string }>;
	at: number;
};

export type ChatMessage = {
	role: 'user' | 'assistant';
	/** DSH 提交关联标识；不展示，也不进入模型正文。 */
	dshRequestId?: string;
	content: string;
	/** 落库消息 id（形如 msg-<时间戳>-<角色>-<随机>；渲染层据此还原消息发生时间，乐观消息可缺省） */
	id?: string;
	/** 部分落盘轮的终态标记（failed=失败轮/aborted=用户中止轮）；正常完成轮无此字段 */
	status?: 'failed' | 'aborted';
	/** 本轮思考纯文本（历史折叠块数据源；缺省=该轮无思考或旧数据） */
	thinking?: string;
	/** 是否在渲染层展示（false=仅注入模型上下文的隐藏通知；缺省 true） */
	display?: boolean;
	/** 失败轮结构化错误信息（实时事件携带；界面据此渲染状态码/可重试元信息） */
	error?: ChatMessageErrorInfo;
	/** Present on v2 user messages. When set, `parts` is the source of truth for
	 * rendering / send / estimate; `content` is a derived display cache. */
	parts?: UserMessagePart[];
	/** 旁注标记（后台任务结果投递 / 上下文压缩提示）；渲染层据此渲染系统卡片而非普通用户气泡 */
	meta?: {
		asyncJob?: ChatAsyncJobMeta;
		/** 异步通知旁注（notify 命中批次系统事件卡；渲染层据此渲染系统卡而非普通用户气泡） */
		asyncNotify?: ChatAsyncNotifyMeta;
		compaction?: ChatCompactionMeta;
		/** 分叉摘要卡数据（来源分支 + 正文 + 可选详情；与压缩卡互斥展示） */
		branchSummary?: ChatBranchSummaryMeta;
		/** 手动 /compact 命令原文（仅展示，不进入模型上下文） */
		compactCommand?: boolean;
		/** 压缩救援分隔线（细线+徽标；与主进程 CompactionDivider 结构一致） */
		compactionDivider?: {
			/** 类型标记（分隔线识别键，与压缩卡互斥） */
			kind: string;
			/** 压缩级别 */
			level: string;
			/** 压缩触发原因 */
			trigger: string;
			/** 压缩前 token 估算 */
			tokensBefore: number;
			/** 压缩后 token 估算 */
			tokensAfter: number;
			/** 估算释放 token 数（AC5 节省展示关闭时主进程省略该字段） */
			freedTokens?: number;
			/** 被压缩消息条数 */
			compressedCount: number;
			/** 保留原文消息条数 */
			keptCount: number;
			/** 压缩发生时间戳（毫秒） */
			at: number;
		};
		codecliAcp?: { cliId: string };
		/** 审查建议（分级旁注；渲染层渲染为审查卡片） */
		advisor?: ChatAdvisorMeta;
		/** 语音讨论 Brief 卡片消息（仅当前线程持久化展示，不进入模型上下文） */
		voiceBrief?: DesignBrief;
		/** 助手回复由系统通知触发（后台任务投递轮的收尾确认）；渲染层据此标注来源 */
		systemEvent?: boolean;
		/** 侧栏对话起始上下文注入消息（仅首轮供给模型参考，不计为用户待答轮次） */
		sideContext?: boolean;
	};
};

/**
 * 判定压缩提示消息（持久化的摘要/标记消息）。
 * 展示层渲染系统提示卡，且不参与用户轮次语义（轮次锚点 / 内联重发）。
 */
export function isCompactionNoticeMessage(message: Pick<ChatMessage, 'role' | 'meta'>): boolean {
	return message.role === 'user' && message.meta?.compaction != null;
}

/**
 * 判定「非用户轮次」旁注消息（后台任务结果卡片 / 上下文压缩提示）。
 * 契约：仅供渲染层的「非用户轮次」语义排除使用（轮次锚点 / sticky 置顶 / 内联重发）。
 * 不影响模型上下文——主进程仍以 role:'user' 落库并投喂模型，旁注只是展示层身份。
 */
export function isAsideChatMessage(message: Pick<ChatMessage, 'role' | 'meta'>): boolean {
	return (
		message.role === 'user' &&
		(message.meta?.asyncJob != null ||
			message.meta?.asyncNotify != null ||
			message.meta?.compaction != null ||
			message.meta?.branchSummary != null ||
			message.meta?.compactionDivider != null ||
			message.meta?.advisor != null ||
			message.meta?.voiceBrief != null ||
			message.meta?.sideContext === true)
	);
}

/**
 * 判定异步通知消息（notify 命中批次的系统事件投递）。
 * 新数据按 meta.asyncNotify 识别；历史数据（meta 落库机制引入前写入）以
 * `<system-notice>` 信封为身份标记回读识别——信封由系统注入，用户消息不会携带。
 * 带 asyncJob 旁注的是后台结果投递（同用信封但身份不同），优先排除。
 */
export function isSystemNoticeMessage(
	message: Pick<ChatMessage, 'role' | 'content' | 'meta'>
): boolean {
	return (
		message.role === 'user' &&
		message.meta?.asyncJob == null &&
		(message.meta?.asyncNotify != null || message.content.startsWith('<system-notice>'))
	);
}

/** 真实 branch_summary 条目中与分支摘要卡相关的最小字段形状（兼容 fromId/parentId 两种来源键） */
export interface BranchSummaryEntryShape {
	/** 上游来源分支 entry id */
	fromId?: string | null;
	/** 本地存储的分叉起点 entry id */
	parentId?: string | null;
	/** 摘要正文 */
	summary?: string;
	/** 可选详情正文 */
	details?: string;
}

/**
 * 从真实 branch_summary 条目解析分支摘要卡元数据。
 * 来源优先取 fromId，缺省回退 parentId（本地以 parentId 记录分叉起点）；空摘要返回 null。
 */
export function branchSummaryMetaFromEntry(
	entry: BranchSummaryEntryShape,
): ChatBranchSummaryMeta | null {
	// info 摘要原文与去空白判定（空摘要不生成卡片）
	const rawSummary = typeof entry.summary === 'string' ? entry.summary : '';
	if (!rawSummary.trim()) {
		return null;
	}
	// info 来源分支 id（fromId 优先，回退 parentId）
	const source = entry.fromId ?? entry.parentId;
	// info 可选详情正文（仅字符串且非空时携带）
	const details = typeof entry.details === 'string' ? entry.details.trim() : '';
	return {
		...(source ? { fromId: source } : {}),
		summary: rawSummary,
		...(details ? { details } : {}),
	};
}

/**
 * 从会话消息解析分支摘要卡元数据。
 * 优先使用显式 branchSummary 字段；旧数据回退 level='branch' 的压缩投影正文。
 */
export function resolveBranchSummaryMeta(
	message: Pick<ChatMessage, 'content' | 'meta'>,
): ChatBranchSummaryMeta | null {
	// info 显式分支摘要字段（新数据）
	const explicit = message.meta?.branchSummary;
	if (explicit) {
		// info 摘要缺省时回退消息正文，仍为空则不渲染
		const summary = explicit.summary?.trim() ? explicit.summary : message.content;
		if (!summary.trim()) {
			return null;
		}
		return { ...explicit, summary };
	}
	// info 旧数据：branch_summary 曾投影为 level='branch' 的压缩卡，正文即摘要
	if (message.meta?.compaction?.level === 'branch' && message.content.trim()) {
		return { summary: message.content };
	}
	return null;
}

function sameUserParts(a: UserMessagePart[] | undefined, b: UserMessagePart[] | undefined): boolean {
	if (a === b) {
		return true;
	}
	const ax = a ?? [];
	const bx = b ?? [];
	if (ax.length !== bx.length) {
		return false;
	}
	for (let i = 0; i < ax.length; i++) {
		const x = ax[i]!;
		const y = bx[i]!;
		if (x.kind !== y.kind) {
			return false;
		}
		if (x.kind === 'text' && y.kind === 'text' && x.text !== y.text) {
			return false;
		}
		if (x.kind === 'command' && y.kind === 'command' && x.command !== y.command) {
			return false;
		}
		if (
			x.kind === 'skill_invoke' &&
			y.kind === 'skill_invoke' &&
			(x.slug !== y.slug || x.name !== y.name)
		) {
			return false;
		}
		if (
			x.kind === 'paste_ref' &&
			y.kind === 'paste_ref' &&
			(x.name !== y.name || x.text !== y.text || x.lines !== y.lines)
		) {
			return false;
		}
		if (
			x.kind === 'file_ref' &&
			y.kind === 'file_ref' &&
			(x.relPath !== y.relPath ||
				x.attachmentId !== y.attachmentId ||
				x.label !== y.label ||
				x.sizeBytes !== y.sizeBytes ||
				x.rootKey !== y.rootKey ||
				(x.startLine ?? 0) !== (y.startLine ?? 0) ||
				(x.endLine ?? 0) !== (y.endLine ?? 0))
		) {
			return false;
		}
		if (
			x.kind === 'image_ref' &&
			y.kind === 'image_ref' &&
			(
				x.relPath !== y.relPath ||
				x.attachmentId !== y.attachmentId ||
				x.mimeType !== y.mimeType ||
				x.sizeBytes !== y.sizeBytes ||
				x.width !== y.width ||
				x.height !== y.height ||
				x.sha256 !== y.sha256 ||
				(x.staleRef ?? false) !== (y.staleRef ?? false)
			)
		) {
			return false;
		}
	}
	return true;
}

/**
 * 列表项渲染语义字段（role/content/status/thinking/parts/id）均相同则视为相等，
 * 供 loadMessages 避免无意义的新数组引用；ignoreId 仅供保留本地尾消息的守卫使用。
 */
export function chatMessagesListEqual(
	a: ChatMessage[],
	b: ChatMessage[],
	options?: { ignoreId?: boolean },
): boolean {
	if (a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		const x = a[i]!;
		const y = b[i]!;
		if (x === y) {
			continue;
		}
		// info status 纳入比较（hotfix）：终态标记变化（失败/中止落库）必须触发列表刷新，否则失败态 UI 不呈现
		if (x.role !== y.role || x.content !== y.content || x.status !== y.status || x.thinking !== y.thinking || x.dshRequestId !== y.dshRequestId || !sameUserParts(x.parts, y.parts)) {
			return false;
		}
		// info id 纳入比较：乐观消息无 id，落库后必须刷新替换，否则内联重发缺少稳定锚点无法编辑
		if (!options?.ignoreId && x.id !== y.id) {
			return false;
		}
	}
	return true;
}

/**
 * 用落库消息 id 回填本地保留列表（保留守卫路径专用）。
 * 仅在角色与正文一致的前缀上补 id，避免把本地未落库消息错误锚定到其他消息。
 */
export function adoptPersistedMessageIds(prev: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
	const limit = Math.min(prev.length, incoming.length);
	let next: ChatMessage[] | null = null;
	for (let i = 0; i < limit; i++) {
		const local = prev[i]!;
		const persisted = incoming[i]!;
		if (local.role !== persisted.role || local.content !== persisted.content) {
			break;
		}
		if (!persisted.id || local.id === persisted.id) {
			continue;
		}
		next ??= [...prev];
		next[i] = { ...local, id: persisted.id };
	}
	return next ?? prev;
}

function sameStringList(a: string[] | undefined, b: string[] | undefined): boolean {
	if (a === b) {
		return true;
	}
	const ax = a ?? [];
	const bx = b ?? [];
	if (ax.length !== bx.length) {
		return false;
	}
	for (let i = 0; i < ax.length; i++) {
		if (ax[i] !== bx[i]) {
			return false;
		}
	}
	return true;
}

/** 仅比较侧栏/线程列表真实会消费的字段，避免摘要、diff 统计或标题更新时被误判为相等。 */
export function threadInfoListEqual(a: ThreadInfo[], b: ThreadInfo[]): boolean {
	if (a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		const x = a[i]!;
		const y = b[i]!;
		if (x === y) {
			continue;
		}
		if (
			x.id !== y.id ||
			x.title !== y.title ||
			x.updatedAt !== y.updatedAt ||
			(x.createdAt ?? 0) !== (y.createdAt ?? 0) ||
			x.previewCount !== y.previewCount ||
			(x.hasUserMessages ?? false) !== (y.hasUserMessages ?? false) ||
			// info 线程级模型覆盖纳入比较：覆盖被清除时必须触发列表更新，防止选择器显示陈旧模型
			(x.modelId ?? '') !== (y.modelId ?? '') ||
			(x.isToday ?? true) !== (y.isToday ?? true) ||
			(x.isAwaitingReply ?? false) !== (y.isAwaitingReply ?? false) ||
			(x.hasAgentDiff ?? false) !== (y.hasAgentDiff ?? false) ||
			(x.additions ?? 0) !== (y.additions ?? 0) ||
			(x.deletions ?? 0) !== (y.deletions ?? 0) ||
			(x.fileCount ?? 0) !== (y.fileCount ?? 0) ||
			(x.subtitleFallback ?? '') !== (y.subtitleFallback ?? '') ||
			(x.fileStateCount ?? 0) !== (y.fileStateCount ?? 0) ||
			(x.tokenUsage?.totalInput ?? 0) !== (y.tokenUsage?.totalInput ?? 0) ||
			(x.tokenUsage?.totalOutput ?? 0) !== (y.tokenUsage?.totalOutput ?? 0) ||
			(x.pinned ?? false) !== (y.pinned ?? false) ||
			(x.forkedFromThreadId ?? '') !== (y.forkedFromThreadId ?? '') ||
			(x.turnStatus ?? '') !== (y.turnStatus ?? '') ||
			!sameStringList(x.filePaths, y.filePaths)
		) {
			return false;
		}
	}
	return true;
}

export function normalizeThreadRow(t: ThreadInfo): ThreadInfo {
	return {
		...t,
		hasUserMessages: t.hasUserMessages ?? false,
		isToday: typeof t.isToday === 'boolean' ? t.isToday : true,
		isAwaitingReply: t.isAwaitingReply ?? false,
		hasAgentDiff: t.hasAgentDiff ?? false,
		additions: t.additions ?? 0,
		deletions: t.deletions ?? 0,
		filePaths: t.filePaths ?? [],
		fileCount: t.fileCount ?? 0,
		subtitleFallback: t.subtitleFallback ?? '',
		tokenUsage: t.tokenUsage,
		fileStateCount: t.fileStateCount ?? 0,
		pinned: t.pinned ?? false,
	};
}

export function threadListVersions(rows: ThreadInfo[]): ThreadListVersion[] {
	return rows.map((row) => ({ id: row.id, updatedAt: row.updatedAt }));
}

export function applyThreadRowsPreservingDetails(prev: ThreadInfo[], incoming: ThreadInfo[]): ThreadInfo[] {
	const prevById = new Map(prev.map((row) => [row.id, row]));
	const next = incoming.map((row) => {
		const existing = prevById.get(row.id);
		const merged = existing && existing.updatedAt === row.updatedAt
			? // info modelId/turnStatus 显式取 incoming 值：服务端清除覆盖（字段缺失）时同步清除本地残留
				{ ...existing, ...row, modelId: row.modelId, turnStatus: row.turnStatus }
			: row;
		return normalizeThreadRow(merged);
	});
	return threadInfoListEqual(prev, next) ? prev : next;
}

export function mergeThreadDetailRows(prev: ThreadInfo[], details: ThreadInfo[]): ThreadInfo[] {
	if (prev.length === 0 || details.length === 0) {
		return prev;
	}
	const detailsById = new Map(details.map((row) => [row.id, normalizeThreadRow(row)]));
	let changed = false;
	const next = prev.map((row) => {
		const detail = detailsById.get(row.id);
		if (!detail || detail.updatedAt !== row.updatedAt) {
			return row;
		}
		// info modelId/turnStatus 显式取 detail 值：服务端清除覆盖（字段缺失）时同步清除本地残留
		const merged = normalizeThreadRow({
			...row,
			...detail,
			modelId: detail.modelId,
			turnStatus: detail.turnStatus,
		});
		if (!threadInfoListEqual([row], [merged])) {
			changed = true;
			return merged;
		}
		return row;
	});
	return changed ? next : prev;
}
