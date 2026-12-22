// src/main/utils/aiRuntime/ide/chat/gateResumeCore.ts
/**
 * 交互门持久化与断点续跑纯核心：
 * 门记录类型 + 快照归一化/对账 + partialTurn 反序列化辅助，全部纯函数零 IO。
 * 持久化动作由 Service 层经 sink 注入实现，本模块不依赖 chatRpc/electron。
 */

// info ask 表单数据与备注归一化（与渲染层共用纯逻辑，续跑载荷保持同构）
import {
	coerceFormData,
	coerceOptionNotes,
} from '../../../../../shared/ide/askForm/data';
import type {
	HtmlFormData,
	OptionNote,
} from '../../../../../shared/ide/askForm/types';
// info 结构化轮次协议（partialTurn 序列化形态；纯协议模块无 IO 依赖）
import {
	parseAgentAssistantPayload,
	type AgentAssistantPart,
	type AgentAssistantPayload,
	type AgentAssistantReasoningBlock,
	type AgentAssistantToolPart,
	type AgentToolResultContent,
} from './structuredAssistantCore';

/** 每线程挂起交互门持久化记录（重启续跑数据源；快照 schema 的一部分） */
export type PendingGateRecord = {
	kind:
		| 'tool_approval'
		| 'user_input'
		| 'plan_question'
		| 'mistake_limit'
		| 'first_chunk_gate';
	/** 原 waiter id（ta:/ui:/pq:/ml: 前缀保留） */
	id: string;
	threadId: string;
	createdAt: number;
	/** 各门原始请求载荷（与 PendingInteractionSnapshot.request 同构） */
	request: unknown;
	/** 子任务门标识 */
	agentId?: string;
	/** 门挂起时刻的轮次快照（turnBuilder.serialize()），自包含不依赖消息历史 */
	partialTurn: string;
	/** 续跑重建参数（模式/计划载荷/角色/工作区根等） */
	turnMeta: {
		mode: 'chat' | 'team';
		planExecute?: unknown;
		builtinRole?: unknown;
		creatorDetail?: unknown;
		workspaceRoot?: string;
		consecutiveToolFailures?: number;
		yunaWinId?: string;
	};
	/** true=恢复态门（重启后 waiter 表无对应等待器，可操作） */
	interrupted?: boolean;
	/** 存在=降级灰态（快照损坏/上下文缺失，不可操作） */
	interruptedReason?: string;
};

/** 门观察者事件（agentInteractionCore 挂起/移除时向线程级观察者发射） */
export type PendingGateEvent =
	| {
			action: 'add';
			kind: PendingGateRecord['kind'];
			id: string;
			threadId: string;
			createdAt: number;
			request: unknown;
			agentId?: string;
	  }
	| { action: 'remove'; kind: PendingGateRecord['kind']; id: string; threadId: string };

/** 续跑门响应注入（重建工具集时经 interaction.gateResume 携带，命中即跳过二次挂起） */
export type PendingGateResume =
	| { kind: 'tool_approval'; approved: boolean }
	| {
			kind: 'user_input';
			data: HtmlFormData;
			optionNotes?: OptionNote[];
			timedOut?: boolean;
			aborted?: boolean;
	  }
	| { kind: 'plan_question'; answerText: string; skipped: boolean }
	| { kind: 'mistake_limit'; decision: { action: 'continue' } | { action: 'stop'; message?: string } | { action: 'hint'; userText: string } }
	| { kind: 'first_chunk_gate'; decision: { action: 'continue' } | { action: 'stop' } };

/** partialTurn 序列化体积兜底（256KB；超限放弃续跑记录降级灰态） */
export const MAX_PARTIAL_TURN_CHARS = 262144;

/** 门记录持久化 sink（chatRpc 模块初始化注入；service 层不直接依赖存储实现） */
export type PendingGateSink = {
	/** 门挂起：追加记录并强制落盘 */
	add: (record: PendingGateRecord) => void;
	/** 门解除：按 id 移除记录并强制落盘（列表空则删键） */
	remove: (threadId: string, id: string) => void;
	/**
	 * 竞态补偿刷新：以当前轮次序列化覆写该线程全部活门的 partialTurn 并落盘。
	 * SDK 在 tool-call part 入队后立即启动工具 execute，门可能先于消费端 pushTool 挂起，
	 * 快照缺工具块；消费端 pushTool 落定后调用本方法补齐（无挂起门时实现应早退）。
	 */
	refresh: (threadId: string, partialTurn: string) => void;
	/**
	 * 查询该线程是否存在挂起的交互门。
	 * 调用方据此决定是否执行高开销的轮次序列化（全轮同步 JSON.stringify），
	 * 无挂起门时跳过序列化，避免长轮次里每次工具调用都重复序列化整轮内容。
	 */
	hasPending: (threadId: string) => boolean;
};

/** 合法门 kind 集合（归一化校验用） */
const GATE_KINDS = new Set<string>([
	'tool_approval',
	'user_input',
	'plan_question',
	'mistake_limit',
	'first_chunk_gate',
]);

/**
 * 门挂起事件构造持久化记录：
 * remove 事件与 partialTurn 超限返回 null（超限放弃续跑，重启后按无记录处理）；
 * turnMeta 由调用方（ideChatService 轮次闭包）按当前轮次上下文填充
 */
export function buildPendingGateRecord(
	evt: PendingGateEvent,
	partialTurn: string,
	turnMeta: PendingGateRecord['turnMeta'],
): PendingGateRecord | null {
	if (evt.action !== 'add') {
		return null;
	}
	if (partialTurn.length > MAX_PARTIAL_TURN_CHARS) {
		return null;
	}
	return {
		kind: evt.kind,
		id: evt.id,
		threadId: evt.threadId,
		createdAt: evt.createdAt,
		request: evt.request,
		...(evt.agentId !== undefined ? { agentId: evt.agentId } : {}),
		partialTurn,
		turnMeta,
	};
}

/**
 * 竞态补偿刷新（纯函数）：以最新轮次序列化覆写记录列表的 partialTurn。
 * - interrupted 恢复态记录跳过（其 partialTurn 是自身历史快照，不随活轮改写）；
 * - 无差异/空列表/刷新值超限返回 null（调用方不落盘）；
 * - 仅差异记录生成新对象，其余保持原引用（最小写入面）。
 * 背景：SDK 在 tool-call part 入队后不等待消费端即启动工具 execute，
 * 门先于 pushTool 挂起时快照缺工具块，消费端 pushTool 落定后经此补齐。
 */
export function refreshPendingGateRecords(
	records: PendingGateRecord[],
	partialTurn: string,
): PendingGateRecord[] | null {
	if (records.length === 0 || partialTurn.length > MAX_PARTIAL_TURN_CHARS) {
		return null;
	}
	let changed = false;
	const next = records.map((record) => {
		if (record.interrupted || record.partialTurn === partialTurn) {
			return record;
		}
		changed = true;
		return { ...record, partialTurn };
	});
	return changed ? next : null;
}

/** chat:pendingInteractions 合并输出条目（活 waiter 原样；恢复态门带 interrupted/降级标注） */
export type MergedPendingInteraction = {
	kind: PendingGateRecord['kind'];
	id: string;
	threadId: string;
	createdAt: number;
	request: unknown;
	agentId?: string;
	/** true=恢复态门（重启后无活 waiter，可两段式续跑） */
	interrupted?: boolean;
	/** 存在=降级灰态（快照损坏/上下文缺失，不可操作） */
	interruptedReason?: string;
};

/**
 * 合并活 waiter 与快照恢复态门（chat:pendingInteractions 数据源）：
 * 同 id 时活 waiter 优先（门刚解除但快照未清的窗口期防双渲染）；
 * 恢复态记录固定带 interrupted=true，降级记录透传 interruptedReason；
 * 输出按 createdAt 升序（与活表排序语义一致）
 */
export function mergePendingInteractionSources(
	live: MergedPendingInteraction[],
	restored: PendingGateRecord[],
): MergedPendingInteraction[] {
	const liveIds = new Set(live.map((i) => i.id));
	const restoredItems = restored
		.filter((r) => !liveIds.has(r.id))
		.map(
			(r): MergedPendingInteraction => ({
				kind: r.kind,
				id: r.id,
				threadId: r.threadId,
				createdAt: r.createdAt,
				request: r.request,
				...(r.agentId !== undefined ? { agentId: r.agentId } : {}),
				interrupted: true,
				...(r.interruptedReason !== undefined
					? { interruptedReason: r.interruptedReason }
					: {}),
			}),
		);
	return [...live, ...restoredItems].sort((a, b) => a.createdAt - b.createdAt);
}

/** 门记录形状校验（缺关键字段的条目剔除，防历史脏数据） */
function isValidGateRecord(raw: unknown): raw is PendingGateRecord {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return false;
	}
	const r = raw as Record<string, unknown>;
	return (
		typeof r.kind === 'string' &&
		GATE_KINDS.has(r.kind) &&
		typeof r.id === 'string' &&
		!!r.id &&
		typeof r.threadId === 'string' &&
		!!r.threadId &&
		typeof r.createdAt === 'number' &&
		typeof r.partialTurn === 'string' &&
		!!r.turnMeta &&
		typeof r.turnMeta === 'object'
	);
}

/**
 * 归一化持久化的 pendingInteractions 表：
 * 非对象输入/值非数组/条目缺字段的容错兜底（采用 loadSnapshotFromStore 缺省字段防御思路）
 */
export function normalizePendingInteractionsMap(
	raw: unknown,
): Record<string, PendingGateRecord[]> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, PendingGateRecord[]> = {};
	for (const [threadId, list] of Object.entries(raw as Record<string, unknown>)) {
		if (!Array.isArray(list)) {
			continue;
		}
		const valid = list.filter(isValidGateRecord);
		if (valid.length > 0) {
			out[threadId] = valid;
		}
	}
	return out;
}

/**
 * 启动对账（原位修改）：
 * 孤儿线程键删除（threadId 不在线程列表）、空列表键删除、
 * 线程存在而 waiter 表无的门标记 interrupted（恢复态，可操作；不带 reason）；
 * 团队轮门记录（mode=team）直接降级灰态——团队状态机随重启终止，无续跑能力
 */
export function reconcilePendingInteractions(
	snapshot: { pendingInteractions: Record<string, PendingGateRecord[]> },
	isKnownThread: (threadId: string) => boolean,
	liveIdsForThread: (threadId: string) => Set<string>,
): void {
	for (const [threadId, list] of Object.entries(snapshot.pendingInteractions)) {
		if (!isKnownThread(threadId) || list.length === 0) {
			// info 线程已删除或列表为空：删除孤儿键防复活
			delete snapshot.pendingInteractions[threadId];
			continue;
		}
		const liveIds = liveIdsForThread(threadId);
		snapshot.pendingInteractions[threadId] = list.map((r) => {
			if (liveIds.has(r.id)) {
				return r;
			}
			// info 子任务门恢复不安全（审查修复 M3.3）：门记录 partialTurn 为主轮快照，
			// 续跑会以审批决策错位重执行主轮工具；重启后一律灰态，子任务由用户重新发起
			if (r.agentId) {
				return {
					...r,
					interrupted: true,
					interruptedReason: '恢复失败：子任务交互门暂不支持跨重启续跑，请重新发起子任务',
				};
			}
			// info 团队门恢复无意义（状态机已终止）：直接灰态并给出原因，防死端可点击卡片
			if (r.turnMeta.mode === 'team') {
				return {
					...r,
					interrupted: true,
					interruptedReason: '团队会话已随重启结束，无法自动续跑',
				};
			}
			return { ...r, interrupted: true };
		});
	}
}

// info 以下为两段式续跑辅助（partialTurn 反序列化回放与响应组装），纯函数零 IO

/** 回放目标构建器最小结构接口（与 StructuredTurnBuilder 结构兼容，避免模块耦合） */
export type GateResumeReplayBuilder = {
	appendText(text: string): void;
	appendReasoning(options: {
		text: string;
		signature?: string;
		redactedData?: string;
		model?: string;
	}): void;
	markStepBoundary(): void;
	pushTool(
		toolUseId: string,
		name: string,
		args: Record<string, unknown>,
		resultStructured?: AgentToolResultContent,
	): void;
	fillResult(
		toolUseId: string,
		result: string,
		success: boolean,
		resultStructured?: AgentToolResultContent,
	): void;
};

/**
 * 定位轮次中待续的工具块：
 * 取末个 result 为空串且 success=false 的 tool part（门挂起时刻正在执行/等待审批的工具）；
 * 无未完成工具块（纯文本轮或全部已完成）返回 null
 */
export function findPendingToolPart(
	payload: AgentAssistantPayload | null,
): AgentAssistantToolPart | null {
	if (!payload) {
		return null;
	}
	for (let i = payload.parts.length - 1; i >= 0; i--) {
		const p = payload.parts[i];
		if (p.type === 'tool' && p.result === '' && !p.success) {
			return p;
		}
	}
	return null;
}

/** 读取回放项步号（畸形/缺省按 0；构建器步号从 0 起） */
function replayStepOf(item: { step?: number }): number {
	const step = item.step;
	return typeof step === 'number' && Number.isFinite(step) ? step : 0;
}

/** 回放单个 part（文本合并与工具登记/结果回填；未完成块保持中断语义） */
function replayPartIntoBuilder(
	builder: GateResumeReplayBuilder,
	part: AgentAssistantPart,
): void {
	if (part.type === 'text') {
		builder.appendText(part.text);
		return;
	}
	builder.pushTool(part.toolUseId, part.name, part.args, part.resultStructured);
	if (part.result !== '') {
		builder.fillResult(part.toolUseId, part.result, part.success, part.resultStructured);
	}
}

/** 回放单个 reasoning 块（原文/签名/脱敏密文/签发模型原样透传） */
function replayReasoningIntoBuilder(
	builder: GateResumeReplayBuilder,
	block: AgentAssistantReasoningBlock,
): void {
	builder.appendReasoning({
		text: block.text,
		...(block.signature !== undefined ? { signature: block.signature } : {}),
		...(block.redactedData !== undefined ? { redactedData: block.redactedData } : {}),
		...(block.model !== undefined ? { model: block.model } : {}),
	});
}

/**
 * 将持久化轮次载荷回放进新构建器（恢复 turnBuilder 状态）：
 * 文本块 appendText；工具块 pushTool 后按已存结果 fillResult（未完成块保持中断语义）；
 * reasoning 块按原字段回放，响应边界经 markStepBoundary 重建（续跑落库的思考与正文分组保真）。
 *
 * info 构建器步号只能前进，故按 step 分组升序回放；仅按分组推进边界（不还原缺号/畸形步值，
 * info 防超大 step 造成循环次数放大），正常连续步号与原始序列化逐字节一致
 */
export function replayPartsIntoBuilder(
	builder: GateResumeReplayBuilder,
	payload: AgentAssistantPayload | null,
): void {
	if (!payload) {
		return;
	}
	const partsByStep = new Map<number, AgentAssistantPart[]>();
	for (const part of payload.parts) {
		const step = replayStepOf(part);
		const list = partsByStep.get(step);
		if (list) {
			list.push(part);
		} else {
			partsByStep.set(step, [part]);
		}
	}
	const reasoningByStep = new Map<number, AgentAssistantReasoningBlock[]>();
	for (const block of payload.reasoning ?? []) {
		const step = replayStepOf(block);
		const list = reasoningByStep.get(step);
		if (list) {
			list.push(block);
		} else {
			reasoningByStep.set(step, [block]);
		}
	}
	const steps = [...new Set([...partsByStep.keys(), ...reasoningByStep.keys()])].sort(
		(a, b) => a - b,
	);
	let started = false;
	for (const step of steps) {
		// info 相邻分组之间补一次响应边界（首个分组不补，避免序列化尾部空步）
		if (started) {
			builder.markStepBoundary();
		}
		started = true;
		for (const part of partsByStep.get(step) ?? []) {
			replayPartIntoBuilder(builder, part);
		}
		for (const block of reasoningByStep.get(step) ?? []) {
			replayReasoningIntoBuilder(builder, block);
		}
	}
}

/** 门记录降级标注（返回副本；快照损坏/上下文缺失时置灰不可操作） */
export function markGateRecordDegraded(
	record: PendingGateRecord,
	reason: string,
): PendingGateRecord {
	return { ...record, interrupted: true, interruptedReason: reason };
}

/**
 * 子任务门续跑上下文决策（SP-1 T12）：
 * agentId 存在时先定位子任务注册表任务，缺失返回降级原因；命中透传标识执行同一执行段
 */
export function resolveResumeAgentContext(
	record: PendingGateRecord,
	hasTask: (agentId: string) => boolean,
): { ok: true; agentId: string } | { ok: false; reason: string } {
	// info 主轮门无 agentId 直接放行（续跑路径与既有主轮语义一致）
	if (!record.agentId) {
		return { ok: true, agentId: '' };
	}
	if (!hasTask(record.agentId)) {
		return { ok: false, reason: '恢复失败：子任务上下文缺失' };
	}
	return { ok: true, agentId: record.agentId };
}

/**
 * 按 id+kind 全表定位恢复态门记录（SP-1 T13 续跑分流查表）：
 * id 全局唯一，跨线程遍历；kind 校验防跨门类别响应串线
 */
export function findPendingGateRecordById(
	snapshot: { pendingInteractions: Record<string, PendingGateRecord[]> },
	kind: PendingGateRecord['kind'],
	id: string,
): { record: PendingGateRecord; threadId: string } | null {
	for (const [threadId, list] of Object.entries(snapshot.pendingInteractions)) {
		const hit = list.find((r) => r.id === id && r.kind === kind);
		if (hit) {
			return { record: hit, threadId };
		}
	}
	return null;
}

/** 门续跑入口决策结果：放行 / 冲突重挂 / 拒绝（携带错误码） */
export type GateResumeEntryDecision =
	| { action: 'proceed' }
	| { action: 'conflict-remount' }
	| { action: 'reject'; error: string };

/**
 * 门续跑入口决策（纯函数，审查修复 F1/M3.1+M3.4）：
 * 轮次冲突 → conflict-remount（调用方经 sink 重挂原记录防门丢失，闭合先删后跑竞态窗口）；
 * 线程缺失 → 拒绝且不重挂（孤儿键由对账清理，重挂会复活孤儿）；
 * 降级灰态 → 拒绝（后端兜底拒绝灰态门续跑，防渲染层禁卡防线失效后落库垃圾消息）
 */
export function evaluateGateResumeEntry(
	record: PendingGateRecord,
	ctx: { turnRunning: boolean; threadKnown: boolean },
): GateResumeEntryDecision {
	// info 冲突优先判定：重挂语义仅对冲突成立，其余路径各有明确的记录去向
	if (ctx.turnRunning) {
		return { action: 'conflict-remount' };
	}
	if (!ctx.threadKnown) {
		return { action: 'reject', error: 'resume-thread-missing' };
	}
	if (record.interruptedReason) {
		return { action: 'reject', error: 'gate-degraded' };
	}
	return { action: 'proceed' };
}

/**
 * 门快照补齐落盘节流判定（纯函数，审查修复 F7/M4.1）：
 * 首刷立即落盘；节流窗口内跳过（内存权威已更新，仅磁盘短暂滞后）；
 * 窗口过后恢复落盘——长轮多工具时避免逐 tool-call 全量写盘放大 IO
 */
export function shouldFlushGateRefresh(
	now: number,
	lastFlushAt: number,
	intervalMs: number,
): boolean {
	return now - lastFlushAt >= intervalMs;
}

/** 门续跑工具重执行注入依赖集（审查修复 F2/M3.2+M3.5：与调用方解耦，编排逻辑可单测） */
export type GateResumeToolIo = {
	/** 门记录（降级时透传给 onDegraded 重挂灰态） */
	record: PendingGateRecord;
	/** 待续工具块（门挂起时刻未完成的工具调用） */
	pendingPart: AgentAssistantToolPart;
	/** 续跑响应载荷（触发本次工具重执行的门响应） */
	response: PendingGateResume;
	/** 回放构建器（回放完成后回填工具结果并落库） */
	turnBuilder: GateResumeReplayBuilder;
	/** 工具执行上下文（主轮传线程上下文、子任务传 agent 执行段） */
	interaction: unknown;
	/** 构建工具表（依赖注入，调用方按上下文提供真实工具集） */
	buildToolset: (
		interaction: unknown,
	) => Promise<
		Record<
			string,
			{ execute?: (input: unknown) => Promise<unknown> } | undefined
		>
	>;
	/** 从工具原始结果提取文本 */
	extractResultText: (raw: unknown) => string;
	/** 降级回调（重挂灰态记录并通知渲染层） */
	onDegraded: (record: PendingGateRecord, reason: string) => void;
	/** 落库回调（完成轮次持久化） */
	finishTurn: () => void;
};

/**
 * 门续跑工具重执行编排（审查修复 F2/M3.2+M3.5）：
 * 构建工具表 → 定位待续工具 → 执行并回填结果 → 落库；
 * 工具缺失或执行异常一律降级重挂（onDegraded），不向上抛出，防主进程崩溃与门记录丢失
 */
export async function runGateToolResume(
	io: GateResumeToolIo,
): Promise<{ ok: boolean; error?: string }> {
	// 工具表构建失败同样按异常路径降级，防续跑半途崩溃
	let toolset: Record<
		string,
		{ execute?: (input: unknown) => Promise<unknown> } | undefined
	>;
	try {
		toolset = await io.buildToolset(io.interaction);
	} catch (err) {
		io.onDegraded(
			io.record,
			`恢复失败：工具上下文构建异常（${err instanceof Error ? err.message : String(err)}）`,
		);
		return { ok: false, error: 'resume-tool-execute-failed' };
	}
	const tool = toolset[io.pendingPart.name];
	if (!tool?.execute) {
		io.onDegraded(io.record, '恢复失败：工具上下文缺失');
		return { ok: false, error: 'resume-tool-missing' };
	}
	try {
		const rawResult = await tool.execute(io.pendingPart.args);
		const resultText = io.extractResultText(rawResult);
		// error: 前缀为拒绝/失败语义，按失败回填但仍落库（轮次完整性优先）
		io.turnBuilder.fillResult(
			io.pendingPart.toolUseId,
			resultText,
			!resultText.startsWith('error:'),
		);
		io.finishTurn();
		return { ok: true };
	} catch (err) {
		io.onDegraded(
			io.record,
			`恢复失败：工具执行异常（${err instanceof Error ? err.message : String(err)}）`,
		);
		return { ok: false, error: 'resume-tool-execute-failed' };
	}
}

/**
 * 由各 respond RPC 载荷组装续跑响应（活 waiter 未命中时走快照续跑的数据桥）：
 * 各门载荷形状与 chatRpc respond case 解构一致；非法载荷返回 null
 */
export function buildGateResumeResponse(
	kind: PendingGateRecord['kind'],
	payload: Record<string, unknown>,
): PendingGateResume | null {
	switch (kind) {
		case 'tool_approval':
			return { kind: 'tool_approval', approved: payload.approved === true };
		case 'user_input': {
			if (payload.aborted === true) {
				return { kind: 'user_input', data: {}, aborted: true };
			}
			// info 表单数据归一化：字符串/数组/数字，仅保留选项备注；不因载荷缺失抛错
			const data = coerceFormData(payload.data);
			const optionNotes = coerceOptionNotes(payload.optionNotes);
			return {
				kind: 'user_input',
				data,
				...(optionNotes.length > 0 ? { optionNotes } : {}),
				...(payload.timedOut === true ? { timedOut: true } : {}),
			};
		}
		case 'plan_question':
			return {
				kind: 'plan_question',
				answerText: typeof payload.answerText === 'string' ? payload.answerText : '',
				skipped: payload.skipped === true,
			};
		case 'mistake_limit': {
			const action = payload.action;
			if (action === 'continue') {
				return { kind: 'mistake_limit', decision: { action: 'continue' } };
			}
			if (action === 'stop') {
				return {
					kind: 'mistake_limit',
					decision: {
						action: 'stop',
						...(typeof payload.message === 'string' && payload.message
							? { message: payload.message }
							: {}),
					},
				};
			}
			if (action === 'hint') {
			return {
				kind: 'mistake_limit',
				decision: {
					action: 'hint',
					userText: typeof payload.hint === 'string' ? payload.hint : '',
				},
			};
		}
		return null;
	}
	case 'first_chunk_gate': {
		const action = payload.action;
		if (action === 'continue' || action === 'stop') {
			return { kind: 'first_chunk_gate', decision: { action } };
		}
		return null;
	}
	default:
		return null;
	}
}

/** 门记录续跑前校验结果：成功携带反序列化载荷与待续工具块；失败携带降级原因 */
export type GateResumeValidation =
	| {
			ok: true;
			payload: AgentAssistantPayload;
			pendingToolPart: AgentAssistantToolPart | null;
	  }
	| { ok: false; reason: string };

/**
 * 门记录续跑校验（快照损坏/空轮次降级）：
 * partialTurn 反序列化失败或 parts 为空视为不可续跑，调用方据此走 markGateRecordDegraded 灰态
 */
export function validateGateRecordForResume(
	record: PendingGateRecord,
): GateResumeValidation {
	// info 超限先于 parse 判定：篡改/旧数据膨胀的快照体拒绝续跑（防解析与重建开销失控）
	if (record.partialTurn.length > MAX_PARTIAL_TURN_CHARS) {
		return { ok: false, reason: '恢复失败：轮次快照超限' };
	}
	const payload = parseAgentAssistantPayload(record.partialTurn);
	if (!payload || payload.parts.length === 0) {
		return { ok: false, reason: '恢复失败：轮次快照损坏' };
	}
	return { ok: true, payload, pendingToolPart: findPendingToolPart(payload) };
}
