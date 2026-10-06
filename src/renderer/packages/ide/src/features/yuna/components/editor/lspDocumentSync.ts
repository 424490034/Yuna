/**
 * lspDocumentSync — 通用 LSP 的文档生命周期同步与诊断刷新。
 *
 * 订阅 Monaco model 创建 / 内容变更 / 销毁，把文档真值同步给主进程语言服务器；
 * 诊断按固定延迟查询（服务器异步分析），写入既有 `ide-lsp` markers 通道。
 * TypeScript / JavaScript 由既有通道接管，本模块一律让位（避免双 provider 与回归）。
 */
import type * as Monaco from 'monaco-editor';
import type { YunaShellAPI } from '../../types/yunaShell';
import type { YunaFolder } from '../../utils/workspaceFolders';
import { applyLspDiagnostics } from './lspDiagnosticsSink';
import type { LspDiagnosticDto } from './lspDiagnosticsSink';
import { resolveModelTarget } from './lspBridge';
import type { ModelTarget } from './lspBridge';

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

/** 内容变更同步防抖（ms） */
const CHANGE_DEBOUNCE_MS = 300;

/** 诊断查询延迟（ms；语言服务器分析异步，过早查询会拿到空结果） */
const DIAGNOSTICS_DELAY_MS = 1200;

/** 已通知主进程打开的模型 uri */
const openedModels = new Set<string>();

/** 各模型的计时器（内容防抖与诊断刷新） */
const changeTimers = new Map<string, number>();
const diagnosticsTimers = new Map<string, number>();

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
	const timers = [...changeTimers.values(), ...diagnosticsTimers.values()];
	timers.forEach((timer) => window.clearTimeout(timer));
	changeTimers.clear();
	diagnosticsTimers.clear();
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
	void syncOpen(model);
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
}

/** 内容变更：防抖同步 */
function scheduleChange(model: Monaco.editor.ITextModel): void {
	const key = model.uri.toString();
	const previous = changeTimers.get(key);
	if (previous) {
		window.clearTimeout(previous);
	}
	changeTimers.set(
		key,
		window.setTimeout(() => {
			changeTimers.delete(key);
			void flushChange(model);
		}, CHANGE_DEBOUNCE_MS)
	);
}

/** 执行一次内容同步（未登记打开时按打开处理） */
async function flushChange(model: Monaco.editor.ITextModel): Promise<void> {
	const key = model.uri.toString();
	if (!openedModels.has(key)) {
		await syncOpen(model);
		// info await 期间可能已 detach 或销毁：复检后再继续，避免登记与主进程会话状态不一致
		if (!ctx || model.isDisposed() || !openedModels.has(key)) {
			return;
		}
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

/** 打开文档：命中语言服务器时登记并安排诊断刷新 */
async function syncOpen(model: Monaco.editor.ITextModel): Promise<void> {
	const target = modelTargetOf(model);
	if (!target) {
		return;
	}
	const resp = await invokeGenericLsp({
		op: 'docOpen',
		relPath: target.rel,
		text: model.getValue(),
		rootKey: target.rootKey,
	});
	if (resp?.handled === true) {
		openedModels.add(model.uri.toString());
		scheduleDiagnostics(model);
	}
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

/** 查询并写入模型诊断 markers（查询失败保留原有 markers；返回后模型已销毁则丢弃） */
async function refreshModelDiagnostics(model: Monaco.editor.ITextModel): Promise<void> {
	const target = modelTargetOf(model);
	const context = ctx;
	if (!target || !context) {
		return;
	}
	const resp = await invokeGenericLsp({ op: 'diagnostics', relPath: target.rel, rootKey: target.rootKey });
	// info await 期间模型可能已销毁：markers 不得写回已释放 model
	if (!resp || model.isDisposed()) {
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
	applyLspDiagnostics(context.monaco, model, Array.isArray(payload.diagnostics) ? payload.diagnostics : []);
}
