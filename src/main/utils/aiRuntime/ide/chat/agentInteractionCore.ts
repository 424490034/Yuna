/**
 * agentInteractionCore — IDE 内置 agent 交互门纯核心
 * 参考洋葱圈分层：纯逻辑 + 等待器注册表，不含任何 IO/IPC 依赖（Service 层组装，Rpc 层解析）
 * 四类门：工具审批（Bash/Write）/ 用户输入 / 计划提问 / 连续失败上限
 */

// info 门观察者事件类型（持久化联动数据源；类型来自续跑纯核）
import type { PendingGateEvent } from './gateResumeCore';

/** 工具审批请求载荷（ 渲染层 ChatStreamPayload.tool_approval_request 对齐） */
export type InteractionApprovalRequest = {
	approvalId: string;
	toolName: string;
	command?: string;
	path?: string;
};

/** 用户输入问题（ 渲染层 AgentUserInputQuestion 对齐） */
export type InteractionUserQuestion = {
	id: string;
	header: string;
	question: string;
	options: { label: string; description: string }[];
};

/** 用户输入请求（ 渲染层 AgentUserInputRequest 对齐） */
export type InteractionUserInputRequest = {
	requestId: string;
	agentId: string;
	agentTitle: string;
	questions: InteractionUserQuestion[];
	createdAt: number;
};

/** 计划提问载荷（ 渲染层 ChatStreamPayload.plan_question_request 对齐） */
export type InteractionPlanQuestion = {
	requestId: string;
	question: { text: string; options: { id: string; label: string }[]; freeform?: boolean };
};

/** 错误上限决策 */
export type MistakeLimitDecision =
	| { action: 'continue' }
	| { action: 'stop'; message?: string }
	| { action: 'hint'; userText: string };

/** 工具审批等待器 */
type ApprovalWaiter = (approved: boolean) => void;
/** 用户输入等待器 */
type UserInputWaiter = (payload: { answers: Record<string, string> }) => void;
/** 计划提问等待器 */
type PlanQuestionWaiter = (payload: { answerText: string; skipped?: boolean }) => void;
/** 错误上限等待器 */
type MistakeLimitWaiter = (decision: MistakeLimitDecision) => void;

/** 工具审批等待条目（载荷供跨线程/窗口重载恢复审批卡） */
interface ApprovalEntry {
	fn: ApprovalWaiter;
	threadId: string;
	createdAt: number;
	request: InteractionApprovalRequest;
	agentId?: string;
}
/** 用户输入等待条目 */
interface UserInputEntry {
	fn: UserInputWaiter;
	threadId: string;
	createdAt: number;
	request: InteractionUserInputRequest;
}
/** 计划提问等待条目 */
interface PlanQuestionEntry {
	fn: PlanQuestionWaiter;
	threadId: string;
	createdAt: number;
	request: InteractionPlanQuestion;
}
/** 错误上限等待条目 */
interface MistakeLimitEntry {
	fn: MistakeLimitWaiter;
	threadId: string;
	createdAt: number;
	payload: { recoveryId: string; consecutiveFailures: number; threshold: number };
}

/** 四类等待器注册表（模块级单例，chatRpc respond 通道经 resolve 系列函数解锁） */
const approvalWaiters = new Map<string, ApprovalEntry>();
const userInputWaiters = new Map<string, UserInputEntry>();
const planQuestionWaiters = new Map<string, PlanQuestionEntry>();
const mistakeLimitWaiters = new Map<string, MistakeLimitEntry>();

/** 线程级门观察者注册表（并发轮各注册各的，互不覆盖） */
const gateObservers = new Map<string, (evt: PendingGateEvent) => void>();

/** 注册/注销指定线程的门观察者（cb 为 null 时注销） */
export function setPendingGateObserverForThread(
	threadId: string,
	cb: ((evt: PendingGateEvent) => void) | null,
): void {
	if (cb) {
		gateObservers.set(threadId, cb);
	} else {
		gateObservers.delete(threadId);
	}
}

/** 向指定线程观察者发射门事件（未注册时静默） */
function notifyGate(evt: PendingGateEvent): void {
	gateObservers.get(evt.threadId)?.(evt);
}

/** 挂起交互门快照（渲染层跨线程切换/窗口重载恢复审批卡的数据源） */
export type PendingInteractionSnapshot =
	| {
			kind: 'tool_approval';
			id: string;
			threadId: string;
			createdAt: number;
			request: InteractionApprovalRequest;
			agentId?: string;
	  }
	| { kind: 'user_input'; id: string; threadId: string; createdAt: number; request: InteractionUserInputRequest }
	| { kind: 'plan_question'; id: string; threadId: string; createdAt: number; request: InteractionPlanQuestion }
	| {
			kind: 'mistake_limit';
			id: string;
			threadId: string;
			createdAt: number;
			request: { recoveryId: string; consecutiveFailures: number; threshold: number };
	  };

/** 枚举指定线程的全部挂起交互门（按创建时间升序；resolve/中止后自动移除） */
export function listPendingInteractionsForThread(threadId: string): PendingInteractionSnapshot[] {
	const out: PendingInteractionSnapshot[] = [];
	for (const [id, e] of approvalWaiters) {
		if (e.threadId === threadId) {
			out.push({
				kind: 'tool_approval',
				id,
				threadId,
				createdAt: e.createdAt,
				request: e.request,
				...(e.agentId ? { agentId: e.agentId } : {}),
			});
		}
	}
	for (const [id, e] of userInputWaiters) {
		if (e.threadId === threadId) {
			out.push({ kind: 'user_input', id, threadId, createdAt: e.createdAt, request: e.request });
		}
	}
	for (const [id, e] of planQuestionWaiters) {
		if (e.threadId === threadId) {
			out.push({ kind: 'plan_question', id, threadId, createdAt: e.createdAt, request: e.request });
		}
	}
	for (const [id, e] of mistakeLimitWaiters) {
		if (e.threadId === threadId) {
			out.push({ kind: 'mistake_limit', id, threadId, createdAt: e.createdAt, request: e.payload });
		}
	}
	return out.sort((a, b) => a.createdAt - b.createdAt);
}

/** 生成线程前缀 key（多线程隔离） */
const key = (threadId: string, tag: string, seq: number): string =>
	`${tag}:${threadId}:${Date.now()}:${seq}`;

/** 中止指定线程的全部等待器（轮次中止/线程删除时调用，防止 Promise 泄漏） */
export function abortInteractionWaitersForThread(threadId: string): void {
	for (const [id, entry] of [...approvalWaiters]) {
		if (entry.threadId === threadId) {
			approvalWaiters.delete(id);
			notifyGate({ action: 'remove', kind: 'tool_approval', id, threadId });
			entry.fn(false);
		}
	}
	for (const [id, entry] of [...userInputWaiters]) {
		if (entry.threadId === threadId) {
			userInputWaiters.delete(id);
			notifyGate({ action: 'remove', kind: 'user_input', id, threadId });
			entry.fn({ answers: { _status: 'aborted' } });
		}
	}
	for (const [id, entry] of [...planQuestionWaiters]) {
		if (entry.threadId === threadId) {
			planQuestionWaiters.delete(id);
			notifyGate({ action: 'remove', kind: 'plan_question', id, threadId });
			entry.fn({ answerText: '', skipped: true });
		}
	}
	for (const [id, entry] of [...mistakeLimitWaiters]) {
		if (entry.threadId === threadId) {
			mistakeLimitWaiters.delete(id);
			notifyGate({ action: 'remove', kind: 'mistake_limit', id, threadId });
			entry.fn({ action: 'stop', message: '已中止生成。' });
		}
	}
}

// ── 工具审批门 ──

/**
 * 发起工具审批等待（返回 Promise；用户响应/中止后 resolve）
 * @param params.options.timeoutMs 超时兜底毫秒数（超时未决按拒绝解锁，防止后台任务永久挂起）
 * @returns approved 是否放行
 */
export function waitToolApproval(params: {
	threadId: string;
	signal: AbortSignal;
	emit: (req: InteractionApprovalRequest) => void;
	toolName: string;
	command?: string;
	path?: string;
	/** 子任务审批标识（存在时渲染层审批卡标注「来自子任务」，跨线程恢复时透传） */
	agentId?: string;
	/** 超时兜底配置（主轮不传则保持原行为：无限等待直至用户响应/中止） */
	options?: {
		/** 超时兜底毫秒数（超时未决按拒绝解锁，防止后台任务永久挂起） */
		timeoutMs?: number;
		/** 超时自动拒绝后的回调（调用侧用于推送渲染层 toast 通知；仅当超时确实解锁了等待器时触发） */
		onTimeout?: () => void;
	};
}): Promise<boolean> {
	const id = key(params.threadId, 'ta', waitToolApprovalSeq++);
	return new Promise<boolean>((resolve) => {
		if (params.signal.aborted) {
			resolve(false);
			return;
		}
		// info 已中止轮次不再下发审批载荷（对齐 Async toolApprovalGate：先查 aborted 再 emit），防悬空审批卡
		const request: InteractionApprovalRequest = {
			approvalId: id,
			toolName: params.toolName,
			...(params.command ? { command: params.command } : {}),
			...(params.path ? { path: params.path } : {}),
		};
		params.emit(request);
		// info 超时兜底定时器：到时若 waiter 仍在 Map 中则按拒绝解锁（防后台 Promise 永久挂起）
		let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
		const onAbort = () => {
			// info 中止时清理超时定时器（防定时器泄漏）
			if (timeoutTimer !== null) {
				clearTimeout(timeoutTimer);
				timeoutTimer = null;
			}
			approvalWaiters.delete(id);
			notifyGate({ action: 'remove', kind: 'tool_approval', id, threadId: params.threadId });
			resolve(false);
		};
		params.signal.addEventListener('abort', onAbort, { once: true });
		approvalWaiters.set(id, {
			fn: (approved) => {
				if (timeoutTimer !== null) {
					clearTimeout(timeoutTimer);
					timeoutTimer = null;
				}
				params.signal.removeEventListener('abort', onAbort);
				approvalWaiters.delete(id);
				resolve(approved);
			},
			threadId: params.threadId,
			createdAt: Date.now(),
			request,
			...(params.agentId ? { agentId: params.agentId } : {}),
		});
		// info 挂起成功通知观察者（持久化联动数据源）
		notifyGate({
			action: 'add',
			kind: 'tool_approval',
			id,
			threadId: params.threadId,
			createdAt: Date.now(),
			request,
			...(params.agentId ? { agentId: params.agentId } : {}),
		});
		// info timeoutMs 存在时注册超时：复用 resolveToolApproval 既有语义（拒绝解锁 + 清 Map）
		const timeoutMs = params.options?.timeoutMs;
		if (typeof timeoutMs === 'number' && timeoutMs > 0) {
			timeoutTimer = setTimeout(() => {
				if (resolveToolApproval(id, false)) {
					params.options?.onTimeout?.();
				}
			}, timeoutMs);
		}
	});
}
let waitToolApprovalSeq = 0;

/** 由 RPC 通道解析工具审批（无对应等待器时返回 false） */
export function resolveToolApproval(approvalId: string, approved: boolean): boolean {
	const entry = approvalWaiters.get(approvalId);
	if (!entry) {
		return false;
	}
	approvalWaiters.delete(approvalId);
	notifyGate({
		action: 'remove',
		kind: 'tool_approval',
		id: approvalId,
		threadId: entry.threadId,
	});
	entry.fn(approved);
	return true;
}

// ── 用户输入门 ──

/** 归一化用户输入问题选项（字符串/对象混合数组 → 统一形状，最多 3 选项 3 问题） */
export function normalizeInteractionQuestions(raw: unknown): {
	ok: boolean;
	questions: InteractionUserQuestion[];
	error?: string;
} {
	const rawQuestions = Array.isArray(raw) ? raw : [];
	if (rawQuestions.length === 0) {
		return { ok: false, questions: [], error: 'request_user_input requires 1-3 questions.' };
	}
	const defaultHeader = (question: string, index: number): string =>
		/[\u4e00-\u9fff]/.test(question) ? `问题 ${index + 1}` : `Question ${index + 1}`;
	const questions = rawQuestions
		.slice(0, 3)
		.map((item, index): InteractionUserQuestion | null => {
			if (!item || typeof item !== 'object' || Array.isArray(item)) {
				return null;
			}
			const row = item as Record<string, unknown>;
			const question = String(row.question ?? '').trim();
			if (!question) {
				return null;
			}
			const rawOptions = Array.isArray(row.options) ? row.options : [];
			const options = rawOptions
				.map((opt): { label: string; description: string } | null => {
					if (typeof opt === 'string') {
						const label = opt.trim();
						return label ? { label, description: '' } : null;
					}
					if (!opt || typeof opt !== 'object' || Array.isArray(opt)) {
						return null;
					}
					const label = String((opt as Record<string, unknown>).label ?? '').trim();
					const description = String((opt as Record<string, unknown>).description ?? '').trim();
					return label ? { label, description } : null;
				})
				.filter((o): o is { label: string; description: string } => o !== null)
				.slice(0, 3);
			if (options.length < 2) {
				return null;
			}
			return {
				id: String(row.id ?? '').trim() || `question_${index + 1}`,
				header: String(row.header ?? '').trim() || defaultHeader(question, index),
				question,
				options,
			};
		})
		.filter((q): q is InteractionUserQuestion => q !== null);
	if (questions.length === 0) {
		return {
			ok: false,
			questions: [],
			error: 'request_user_input requires at least one valid question with 2-3 options.',
		};
	}
	return { ok: true, questions };
}

/**
 * 发起用户输入等待（工具 execute 内调用，阻塞到用户提交）
 * @returns JSON 字符串 { answers }（与 Yuna 参考实现的工具结果格式一致）
 */
export function waitUserInput(params: {
	threadId: string;
	signal: AbortSignal;
	emit: (req: InteractionUserInputRequest) => void;
	questions: InteractionUserQuestion[];
	agentId?: string;
	agentTitle?: string;
}): Promise<string> {
	const requestId = key(params.threadId, 'ui', waitUserInputSeq++);
	const request: InteractionUserInputRequest = {
		requestId,
		agentId: params.agentId ?? 'ide-agent',
		agentTitle: params.agentTitle ?? 'IDE Agent',
		questions: params.questions,
		createdAt: Date.now(),
	};
	return new Promise<string>((resolve) => {
		const finish = (payload: { answers: Record<string, string> }): void => {
			resolve(JSON.stringify({ answers: payload.answers }, null, 2));
		};
		if (params.signal.aborted) {
			finish({ answers: { _status: 'aborted' } });
			return;
		}
		// info 已中止轮次不再下发输入载荷（先查 aborted 再 emit），防悬空提问卡
		params.emit(request);
		const onAbort = () => {
			userInputWaiters.delete(requestId);
			notifyGate({ action: 'remove', kind: 'user_input', id: requestId, threadId: params.threadId });
			finish({ answers: { _status: 'aborted' } });
		};
		params.signal.addEventListener('abort', onAbort, { once: true });
		userInputWaiters.set(requestId, {
			fn: (payload) => {
				params.signal.removeEventListener('abort', onAbort);
				userInputWaiters.delete(requestId);
				finish(payload);
			},
			threadId: params.threadId,
			createdAt: Date.now(),
			request,
		});
		// info 挂起成功通知观察者（持久化联动数据源）
		notifyGate({
			action: 'add',
			kind: 'user_input',
			id: requestId,
			threadId: params.threadId,
			createdAt: Date.now(),
			request,
		});
	});
}
let waitUserInputSeq = 0;

/** 归一化答案映射（非法键值过滤） */
function normalizeAnswersMap(raw: unknown): Record<string, string> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		const id = String(k ?? '').trim();
		const answer = String(v ?? '').trim();
		if (id && answer) {
			out[id] = answer;
		}
	}
	return out;
}

/** 由 RPC 通道解析用户输入（无对应等待器时返回 false） */
export function resolveUserInput(
	requestId: string,
	answers: unknown
): boolean {
	const entry = userInputWaiters.get(requestId);
	if (!entry) {
		return false;
	}
	userInputWaiters.delete(requestId);
	notifyGate({ action: 'remove', kind: 'user_input', id: requestId, threadId: entry.threadId });
	entry.fn({ answers: normalizeAnswersMap(answers) });
	return true;
}

// ── 计划提问门 ──

/**
 * 发起计划提问等待（计划模式下向用户提问，阻塞到回复/跳过）
 * @returns answerText 用户回复文本；skipped 为 true 时表示用户跳过
 */
export function waitPlanQuestion(params: {
	threadId: string;
	signal: AbortSignal;
	emit: (q: InteractionPlanQuestion) => void;
	question: InteractionPlanQuestion['question'];
}): Promise<{ answerText: string; skipped: boolean }> {
	const requestId = key(params.threadId, 'pq', waitPlanQuestionSeq++);
	const payload: InteractionPlanQuestion = { requestId, question: params.question };
	return new Promise((resolve) => {
		if (params.signal.aborted) {
			resolve({ answerText: '', skipped: true });
			return;
		}
		// info 已中止轮次不再下发提问载荷（先查 aborted 再 emit），防悬空提问卡
		params.emit(payload);
		const onAbort = () => {
			planQuestionWaiters.delete(requestId);
			notifyGate({ action: 'remove', kind: 'plan_question', id: requestId, threadId: params.threadId });
			resolve({ answerText: '', skipped: true });
		};
		params.signal.addEventListener('abort', onAbort, { once: true });
		planQuestionWaiters.set(requestId, {
			fn: (p) => {
				params.signal.removeEventListener('abort', onAbort);
				planQuestionWaiters.delete(requestId);
				resolve({ answerText: p.answerText, skipped: p.skipped === true });
			},
			threadId: params.threadId,
			createdAt: Date.now(),
			request: payload,
		});
		// info 挂起成功通知观察者（持久化联动数据源）
		notifyGate({
			action: 'add',
			kind: 'plan_question',
			id: requestId,
			threadId: params.threadId,
			createdAt: Date.now(),
			request: payload,
		});
	});
}
let waitPlanQuestionSeq = 0;

/** 由 RPC 通道解析计划提问（无对应等待器时返回 false） */
export function resolvePlanQuestion(
	requestId: string,
	answerText: string,
	skipped?: boolean
): boolean {
	const entry = planQuestionWaiters.get(requestId);
	if (!entry) {
		return false;
	}
	planQuestionWaiters.delete(requestId);
	notifyGate({ action: 'remove', kind: 'plan_question', id: requestId, threadId: entry.threadId });
	entry.fn({ answerText, skipped });
	return true;
}

// ── 连续失败上限门 ──

/**
 * 发起错误上限恢复等待（达到阈值时暂停，用户可选继续/停止/补充说明）
 */
export function waitMistakeLimit(params: {
	threadId: string;
	signal: AbortSignal;
	emit: (payload: {
		recoveryId: string;
		consecutiveFailures: number;
		threshold: number;
	}) => void;
	consecutiveFailures: number;
	threshold: number;
}): Promise<MistakeLimitDecision> {
	const recoveryId = key(params.threadId, 'ml', waitMistakeLimitSeq++);
	return new Promise((resolve) => {
		if (params.signal.aborted) {
			resolve({ action: 'stop', message: '已中止生成。' });
			return;
		}
		// info 已中止轮次不再下发恢复载荷（先查 aborted 再 emit），防悬空恢复卡
		params.emit({
			recoveryId,
			consecutiveFailures: params.consecutiveFailures,
			threshold: params.threshold,
		});
		const onAbort = () => {
			mistakeLimitWaiters.delete(recoveryId);
			notifyGate({ action: 'remove', kind: 'mistake_limit', id: recoveryId, threadId: params.threadId });
			resolve({ action: 'stop', message: '已中止生成。' });
		};
		params.signal.addEventListener('abort', onAbort, { once: true });
		mistakeLimitWaiters.set(recoveryId, {
			fn: (d) => {
				params.signal.removeEventListener('abort', onAbort);
				mistakeLimitWaiters.delete(recoveryId);
				resolve(d);
			},
			threadId: params.threadId,
			createdAt: Date.now(),
			payload: {
				recoveryId,
				consecutiveFailures: params.consecutiveFailures,
				threshold: params.threshold,
			},
		});
		// info 挂起成功通知观察者（持久化联动数据源）
		notifyGate({
			action: 'add',
			kind: 'mistake_limit',
			id: recoveryId,
			threadId: params.threadId,
			createdAt: Date.now(),
			request: {
				recoveryId,
				consecutiveFailures: params.consecutiveFailures,
				threshold: params.threshold,
			},
		});
	});
}
let waitMistakeLimitSeq = 0;

/** 由 RPC 通道解析错误上限恢复（无对应等待器时返回 false） */
export function resolveMistakeLimit(
	recoveryId: string,
	action: 'continue' | 'stop' | 'hint',
	hint: string
): boolean {
	const entry = mistakeLimitWaiters.get(recoveryId);
	if (!entry) {
		return false;
	}
	mistakeLimitWaiters.delete(recoveryId);
	notifyGate({ action: 'remove', kind: 'mistake_limit', id: recoveryId, threadId: entry.threadId });
	entry.fn(
		action === 'continue'
			? { action: 'continue' }
			: action === 'hint'
				? { action: 'hint', userText: hint }
				: { action: 'stop' }
	);
	return true;
}
