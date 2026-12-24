/**
 * lspDocumentSync — 通用 LSP 的文档生命周期同步与诊断刷新。
 *
 * 订阅 Monaco model 创建 / 内容变更 / 销毁，把文档真值同步给主进程语言服务器；
 * 诊断按固定延迟查询（服务器异步分析），写入既有 `ide-lsp` markers 通道。
 * TypeScript / JavaScript 由既有通道接管，本模块一律让位（避免双 provider 与回归）。
 */
import type * as Monaco from 'monaco-editor';
import type { YunaShellAPI } from '../../../../../../agent-chat/src/types/yunaShell';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';
import { applyLspDiagnostics } from './lspDiagnosticsSink';
import type { LspDiagnosticDto } from './lspDiagnosticsSink';
import { resolveModelTarget } from '../../../../../../agent-chat/src/components/editor/lspBridge';
import type { ModelTarget } from '../../../../../../agent-chat/src/components/editor/lspBridge';

/** 同步上下文 */
export interface LspSyncContext {
	/** shell 通道 */
	shell: YunaShellAPI;
	/** Monaco 命名空间 */
	monaco: typeof Monaco;
	/** 主工作区根获取器 */
	getWorkspaceRoot: () => string;
	/** 多根 folder 获取器 */
	getFolders: () => YunaFolder[];
}

/** 由既有 TS 通道接管的语言 */
const RESERVED_LANGUAGES = new Set(['typescript', 'javascript']);

/** 内容变更合并窗口（ms；100-150 区间内取小值以降低输入反馈延迟） */
const CHANGE_DEBOUNCE_MS = 120;

/** 内容变更最长等待（ms；持续输入时按窗口上限强制刷新，避免无限推迟） */
const CHANGE_MAX_WAIT_MS = 150;

/** 诊断查询延迟（ms；语言服务器分析异步，过早查询会拿到空结果） */
const DIAGNOSTICS_DELAY_MS = 1200;

/** 打开失败重试间隔（ms；会话初始化失败/未就绪时按此退避重试） */
const OPEN_RETRY_DELAY_MS = 500;

/** 打开失败最大重试次数（有界，避免无休止重试） */
const OPEN_MAX_RETRIES = 5;

/** 已通知主进程打开的模型 uri */
const openedModels = new Set<string>();

/** 在途打开任务（uri → 任务；去重并发打开） */
const openInFlight = new Map<string, Promise<boolean>>();

/** 打开失败重试计时器（uri → 计时器） */
const openRetryTimers = new Map<string, number>();

/** 打开失败已重试次数（uri → 次数） */
const openRetryAttempts = new Map<string, number>();

/** 等待打开完成的变更（打开就绪后补发最新正文） */
const pendingOpenChanges = new Set<string>();

/** 各模型的计时器（内容防抖与诊断刷新） */
const changeTimers = new Map<string, number>();
const diagnosticsTimers = new Map<string, number>();

/** 各模型本轮变更合并的起始时间（用于最长等待上限） */
const changeWindowStart = new Map<string, number>();

/** 各模型诊断代次（异步查询返回时据此丢弃过期结果） */
const diagnosticsEpoch = new Map<string, number>();

/** 模型内容变更订阅（uri → 句柄） */
const modelSubscriptions = new Map<string, Monaco.IDisposable>();

/** 全局监听句柄 */
let disposables: Monaco.IDisposable[] = [];

/** 主进程诊断推送订阅句柄（attach 时挂接，detach 时解绑） */
let diagnosticsUnsubscribe: (() => void) | null = null;

/** 同步上下文（attach 后可用） */
let ctx: LspSyncContext | null = null;

/** 解析模型归属（保留语言与未挂载工作区返回 null） */
export function modelTargetOf(model: Monaco.editor.ITextModel): ModelTarget | null {
	if (!ctx || RESERVED_LANGUAGES.has(model.getLanguageId())) {
		return null;
	}
	return resolveModelTarget(model.uri.toString(), ctx.getFolders(), ctx.getWorkspaceRoot());
}

/** 调用通用 LSP 单入口；异常与失败一律返回 null（编辑器侧静默降级） */
export async function invokeGenericLsp(payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
	if (!ctx) {
		return null;
	}
	try {
		const resp = (await ctx.shell.invoke('workspace:lsp:generic', payload)) as Record<string, unknown> | null;
		return resp && resp.ok === true ? resp : null;
	} catch {
		return null;
	}
}

/** 挂接文档同步（幂等：重复调用仅更新上下文） */
export function attachDocumentSync(context: LspSyncContext): void {
	ctx = context;
	// info 主进程诊断推送订阅：语言服务器异步推送的诊断实时落 markers（幂等：先解旧绑再挂新绑）
	diagnosticsUnsubscribe?.();
	const subscribe = context.shell.subscribeLspDiagnostics;
	diagnosticsUnsubscribe = subscribe ? subscribe((payload) => onPushedDiagnostics(payload)) : null;
	if (disposables.length > 0) {
		return;
	}
	const { monaco } = context;
	disposables.push(
		monaco.editor.onDidCreateModel((model) => {
			watchModel(model);
		}),
		monaco.editor.onWillDisposeModel((model) => {
			unwatchModel(model);
			void syncClose(model);
		})
	);
	// info 挂接前已存在的 model 需补订阅与补发 open
	for (const model of monaco.editor.getModels()) {
		watchModel(model);
	}
}

/** 解除文档同步并清空全部状态 */
export function detachDocumentSync(): void {
	disposables.forEach((d) => d.dispose());
	disposables = [];
	diagnosticsUnsubscribe?.();
	diagnosticsUnsubscribe = null;
	modelSubscriptions.forEach((d) => d.dispose());
	modelSubscriptions.clear();
	const timers = [
		...changeTimers.values(),
		...diagnosticsTimers.values(),
		...openRetryTimers.values(),
	];
	timers.forEach((timer) => window.clearTimeout(timer));
	changeTimers.clear();
	diagnosticsTimers.clear();
	openRetryTimers.clear();
	openRetryAttempts.clear();
	pendingOpenChanges.clear();
	openInFlight.clear();
	changeWindowStart.clear();
	diagnosticsEpoch.clear();
	openedModels.clear();
	ctx = null;
}

/** 订阅单个模型：内容变更防抖同步 + 立即补发打开 */
function watchModel(model: Monaco.editor.ITextModel): void {
	const key = model.uri.toString();
	if (!modelSubscriptions.has(key)) {
		modelSubscriptions.set(
			key,
			model.onDidChangeContent(() => {
				scheduleChange(model);
			})
		);
	}
	void attemptOpen(model);
}

/** 取消单个模型订阅并清理其 in-flight 计时器（防抖窗口内销毁不再触发任何 RPC） */
function unwatchModel(model: Monaco.editor.ITextModel): void {
	const key = model.uri.toString();
	modelSubscriptions.get(key)?.dispose();
	modelSubscriptions.delete(key);
	// info 销毁即撤销挂起的内容/诊断计时器：dispose 后再触发会读到已释放 model 并违反 LSP 状态机
	const changeTimer = changeTimers.get(key);
	if (changeTimer) {
		window.clearTimeout(changeTimer);
		changeTimers.delete(key);
	}
	const diagnosticsTimer = diagnosticsTimers.get(key);
	if (diagnosticsTimer) {
		window.clearTimeout(diagnosticsTimer);
		diagnosticsTimers.delete(key);
	}
	clearOpenRetry(key);
	openRetryAttempts.delete(key);
	pendingOpenChanges.delete(key);
	changeWindowStart.delete(key);
	diagnosticsEpoch.delete(key);
}

/** 内容变更：窗口内合并，最长等待上限保证持续输入也能及时同步 */
function scheduleChange(model: Monaco.editor.ITextModel): void {
	const key = model.uri.toString();
	const now = Date.now();
	const startedAt = changeWindowStart.get(key) ?? now;
	changeWindowStart.set(key, startedAt);
	const remainingMax = Math.max(0, CHANGE_MAX_WAIT_MS - (now - startedAt));
	const delay = Math.max(0, Math.min(CHANGE_DEBOUNCE_MS, remainingMax));
	const previous = changeTimers.get(key);
	if (previous) {
		window.clearTimeout(previous);
	}
	changeTimers.set(
		key,
		window.setTimeout(() => {
			changeTimers.delete(key);
			changeWindowStart.delete(key);
			void flushChange(model);
		}, delay)
	);
}

/** 执行一次内容同步；打开未就绪时先把变更挂起，就绪后自动补发 */
async function flushChange(model: Monaco.editor.ITextModel): Promise<void> {
	const key = model.uri.toString();
	if (!openedModels.has(key)) {
		// info 打开不阻塞变更链路：挂起本次内容，打开成功后由 attemptOpen 补发最终正文
		pendingOpenChanges.add(key);
		attemptOpen(model);
		return;
	}
	const target = modelTargetOf(model);
	if (!target) {
		return;
	}
	const resp = await invokeGenericLsp({
		op: 'docChange',
		relPath: target.rel,
		text: model.getValue(),
		rootKey: target.rootKey,
	});
	if (resp && !model.isDisposed()) {
		scheduleDiagnostics(model);
	}
}

/** 清理指定模型的打开重试计时器 */
function clearOpenRetry(key: string): void {
	const timer = openRetryTimers.get(key);
	if (timer) {
		window.clearTimeout(timer);
		openRetryTimers.delete(key);
	}
}

/** 串行化同一模型的打开（并发复用同一在途任务） */
function ensureOpened(model: Monaco.editor.ITextModel): Promise<boolean> {
	const key = model.uri.toString();
	const existing = openInFlight.get(key);
	if (existing) {
		return existing;
	}
	const task: Promise<boolean> = syncOpen(model).finally(() => {
		if (openInFlight.get(key) === task) {
			openInFlight.delete(key);
		}
	});
	openInFlight.set(key, task);
	return task;
}

/** 尝试打开模型；失败按有界退避重试，成功后补发挂起的变更 */
function attemptOpen(model: Monaco.editor.ITextModel): void {
	const key = model.uri.toString();
	if (!ctx || model.isDisposed() || !modelTargetOf(model)) {
		return;
	}
	clearOpenRetry(key);
	void ensureOpened(model).then((opened) => {
		if (opened) {
			openRetryAttempts.delete(key);
			if (pendingOpenChanges.delete(key) && !model.isDisposed()) {
				void flushChange(model);
			}
			return;
		}
		if (!ctx || model.isDisposed()) {
			return;
		}
		const attempts = openRetryAttempts.get(key) ?? 0;
		if (attempts >= OPEN_MAX_RETRIES) {
			return;
		}
		openRetryAttempts.set(key, attempts + 1);
		openRetryTimers.set(
			key,
			window.setTimeout(() => {
				openRetryTimers.delete(key);
				attemptOpen(model);
			}, OPEN_RETRY_DELAY_MS)
		);
	});
}

/** 打开文档：命中语言服务器时登记并安排诊断刷新（失败返回 false 交由调用方退避重试） */
async function syncOpen(model: Monaco.editor.ITextModel): Promise<boolean> {
	const target = modelTargetOf(model);
	if (!target) {
		return false;
	}
	const resp = await invokeGenericLsp({
		op: 'docOpen',
		relPath: target.rel,
		text: model.getValue(),
		rootKey: target.rootKey,
	});
	// info await 期间可能已 detach 或销毁：不得把已失效的打开结果登记为可用
	if (resp?.handled !== true || !ctx || model.isDisposed()) {
		return false;
	}
	openedModels.add(model.uri.toString());
	scheduleDiagnostics(model);
	return true;
}

/** 关闭文档：仅对已登记模型投递 */
async function syncClose(model: Monaco.editor.ITextModel): Promise<void> {
	const key = model.uri.toString();
	if (!openedModels.delete(key)) {
		return;
	}
	const target = modelTargetOf(model);
	if (!target) {
		return;
	}
	await invokeGenericLsp({ op: 'docClose', relPath: target.rel, rootKey: target.rootKey });
}

/** 安排诊断刷新（防抖） */
function scheduleDiagnostics(model: Monaco.editor.ITextModel): void {
	const key = model.uri.toString();
	const previous = diagnosticsTimers.get(key);
	if (previous) {
		window.clearTimeout(previous);
	}
	diagnosticsTimers.set(
		key,
		window.setTimeout(() => {
			diagnosticsTimers.delete(key);
			void refreshModelDiagnostics(model);
		}, DIAGNOSTICS_DELAY_MS)
	);
}

/** 推进诊断代次（新的推送或刷新开始后，旧的在途结果失效） */
function bumpDiagnosticsEpoch(key: string): number {
	const next = (diagnosticsEpoch.get(key) ?? 0) + 1;
	diagnosticsEpoch.set(key, next);
	return next;
}

/** 查询并写入模型诊断 markers（查询失败保留原有 markers；过期或已销毁结果丢弃） */
async function refreshModelDiagnostics(model: Monaco.editor.ITextModel): Promise<void> {
	const target = modelTargetOf(model);
	const context = ctx;
	if (!target || !context) {
		return;
	}
	// info 查询开始即推进代次：期间到达的推送或新刷新会让本次结果过期
	const epoch = bumpDiagnosticsEpoch(model.uri.toString());
	const resp = await invokeGenericLsp({ op: 'diagnostics', relPath: target.rel, rootKey: target.rootKey });
	// info await 期间模型可能已销毁或已有更新诊断：markers 不得被旧结果覆盖
	if (!resp || model.isDisposed() || diagnosticsEpoch.get(model.uri.toString()) !== epoch) {
		return;
	}
	const list = Array.isArray(resp.diagnostics) ? (resp.diagnostics as LspDiagnosticDto[]) : [];
	applyLspDiagnostics(context.monaco, model, list);
}

/** 推送载荷形状（订阅回调收到的数据结构） */
interface PushedDiagnosticsPayload {
	/** 文档 uri（file 协议） */
	uri?: string;
	/** Monaco 形状诊断（1 起始坐标） */
	diagnostics?: LspDiagnosticDto[];
}

/** 主进程诊断推送入口：按路径归属匹配已打开模型，实时写入 markers（无匹配模型则丢弃） */
function onPushedDiagnostics(payload: PushedDiagnosticsPayload): void {
	const context = ctx;
	const uri = payload.uri ?? '';
	if (!context || !uri) {
		return;
	}
	// info 主进程 uri 与 Monaco 模型 uri 可能存在盘符大小写等形态差异，按路径归属匹配而非字符串直比
	const pushed = resolveModelTarget(uri, context.getFolders(), context.getWorkspaceRoot());
	if (!pushed) {
		return;
	}
	const model = context.monaco.editor.getModels().find((item) => {
		const target = modelTargetOf(item);
		return Boolean(target) && target?.rootKey === pushed.rootKey && target?.rel === pushed.rel;
	});
	if (!model) {
		return;
	}
	// info 推送代表更新的诊断真值：作废在途的拉取结果，避免旧拉取回写覆盖
	bumpDiagnosticsEpoch(model.uri.toString());
	applyLspDiagnostics(context.monaco, model, Array.isArray(payload.diagnostics) ? payload.diagnostics : []);
}
