/**
 * lspRpcCore — 通用 LSP 的 nodeServer 入口实现。
 *
 * 单入口设计：渲染层以 `{ op, relPath, line, character, text, rootKey }` 一次调用，
 * 主进程按 op 分派到 LspLanguageService，并把协议结果换算为编辑器可直接使用的形状。
 * 未命中语言服务器的文件一律返回 handled:false / 空集合，由渲染层静默降级。
 */
import { app } from 'electron';
import { getEffectiveLspServers } from '../../../aiRuntime/ide/plugins/getAllLspServers';
import type { ScopedLspServerConfig } from '../../../aiRuntime/ide/plugins/pluginLspTypes';
import { readInstallState } from '../../../aiRuntime/ide/lsp/lspInstallState';
import { stateFileUnder } from '../../../aiRuntime/ide/lsp/lspInstallPaths';
import { LspLanguageService } from '../../../aiRuntime/ide/lsp/lspLanguageService';
import { describeMissingRootMarkers, resolveNestedServers } from '../../../aiRuntime/ide/lsp/lspNestedRoot';
import { buildQueryExtras, prepareQueryPosition } from '../../../aiRuntime/ide/lsp/lspQueryEnrichment';
import { resolveYunaLspSettings } from '../../../aiRuntime/ide/settings/lspSettings';
import { resolveInRoot } from './workspacePath';
import type { LspQueryKind } from '../../../aiRuntime/ide/lsp/lspLanguageService';
import {
	toMonacoCodeActions,
	toMonacoCompletionList,
	toMonacoDiagnostics,
	toMonacoDocumentSymbols,
	toMonacoHoverMarkdown,
	toMonacoLocations,
	toMonacoTextEdits,
	toMonacoWorkspaceEdit,
} from '../../../aiRuntime/ide/lsp/lspResultMapping';
import type { CompletionItem, CompletionList, Diagnostic, Hover, Location, LocationLink, TextEdit } from 'vscode-languageserver-protocol';

/** 通用 LSP 动作响应 */
export interface GenericLspResp {
	/** 是否处理成功（无归属 server 时仍为 true，以 handled 字段区分） */
	ok: boolean;
	/** 失败原因 */
	error?: string;
	/** 是否有语言服务器接管该文件 */
	handled?: boolean;
	/** 其他载荷 */
	[key: string]: unknown;
}

/** 渲染层传入的动作载荷 */
export interface GenericLspPayload {
	/** 动作名 */
	op?: unknown;
	/** 工作区相对路径（POSIX 分隔） */
	relPath?: unknown;
	/** 行号（1 起始） */
	line?: unknown;
	/** 列号（1 起始） */
	character?: unknown;
	/** 文档全文（同步类动作使用） */
	text?: unknown;
	/** 归属根标识（多根工作区） */
	rootKey?: unknown;
	/** 新名称（rename 使用） */
	newName?: unknown;
	/** 选中区间结束行（1 起始；codeAction 使用） */
	endLine?: unknown;
	/** 选中区间结束列（1 起始；codeAction 使用） */
	endCharacter?: unknown;
	/** 代码操作 kind 过滤（如 source / source.organizeImports） */
	only?: unknown;
	/** 服务器命令名（executeCommand 使用） */
	command?: unknown;
	/** 服务器命令参数（executeCommand 使用） */
	arguments?: unknown;
	/** 服务器标识（serverReload 使用） */
	serverId?: unknown;
	/** 符号规格（name 或 name#N；用于位置解析与完整性提示） */
	symbol?: unknown;
	/** 查询文本（文件内符号过滤使用） */
	query?: unknown;
}

/** 通用 LSP 查询动作集合 */
const QUERY_OPS: readonly LspQueryKind[] = [
	'completion',
	'hover',
	'definition',
	'typeDefinition',
	'implementation',
	'references',
	'rename',
	'codeAction',
	'formatting',
	'documentSymbol',
];

/** 各工作区未找到根标记的服务器（查询无结果时说明原因） */
const unresolvedServersByRoot = new Map<string, Record<string, ScopedLspServerConfig>>();

/** 进程级单例（惰性创建：避免模块加载期触碰 electron 依赖） */
let serviceSingleton: LspLanguageService | null = null;

/** 取通用 LSP 服务单例 */
export function getGenericLspService(): LspLanguageService {
	if (!serviceSingleton) {
		serviceSingleton = new LspLanguageService({
			// info 总开关关闭时不解析任何配置：编辑器侧退回纯语法高亮，且不起任何语言服务器进程
			resolveServers: async (workspaceRoot) => {
				const state = await readInstallState(stateFileUnder(app.getPath('userData')));
				if (!state.enabled) {
					unresolvedServersByRoot.set(workspaceRoot, {});
					return {};
				}
				const servers = await getEffectiveLspServers(workspaceRoot || null);
				// info 嵌套项目根按标记展开，标记缺失的服务器留作失败说明
				const resolution = workspaceRoot
					? resolveNestedServers(servers, workspaceRoot)
					: { servers, unresolved: {} };
				unresolvedServersByRoot.set(workspaceRoot, resolution.unresolved);
				// info 全局请求超时作为单服务器缺省；服务器显式配置优先
				const defaultTimeoutMs = resolveYunaLspSettings().requestTimeout * 1000;
				return Object.fromEntries(
					Object.entries(resolution.servers).map(([serverId, config]) => [
						serverId,
						config.requestTimeoutMs ? config : { ...config, requestTimeoutMs: defaultTimeoutMs },
					])
				);
			},
		});
	}
	return serviceSingleton;
}

/** 归一化工作区相对路径（统一 POSIX 并去前导斜杠） */
function normalizeRelPath(raw: unknown): string {
	return String(raw ?? '')
		.replace(/\\/g, '/')
		.replace(/^\/+/, '');
}

/** 行号/列号解析（1 起始，非法值回落 1） */
function positiveInt(raw: unknown): number {
	const value = Number(raw);
	return Number.isFinite(value) && value > 0 ? Math.floor(value) : 1;
}

/** 字符串数组解析（过滤非字符串与空串；无有效项时返回 undefined） */
function stringArrayOf(raw: unknown): string[] | undefined {
	if (!Array.isArray(raw)) {
		return undefined;
	}
	const values = raw.filter((item): item is string => typeof item === 'string' && item.length > 0);
	return values.length > 0 ? values : undefined;
}

/** 执行通用 LSP 动作；service 可注入以便单测 */
export async function runGenericLspAction(
	payload: GenericLspPayload,
	absRoot: string,
	service: LspLanguageService
): Promise<GenericLspResp> {
	const op = String(payload.op ?? '');
	const relPath = normalizeRelPath(payload.relPath);
	if (!op || !relPath) {
		return { ok: false, error: 'invalid-lsp-payload' };
	}
	// info 沙箱校验：../ 越界或绝对路径一律拒绝（与同族工作区通道的拒绝语义一致）
	const filePath = resolveInRoot(absRoot, relPath);
	if (!filePath) {
		return { ok: false, error: 'path-outside-workspace' };
	}
	switch (op) {
		case 'docOpen': {
			const handled = await service.openDocument(absRoot, filePath, String(payload.text ?? ''));
			return { ok: true, handled };
		}
		case 'docChange': {
			const handled = await service.changeDocument(absRoot, filePath, String(payload.text ?? ''));
			return { ok: true, handled };
		}
		case 'docClose': {
			const handled = await service.closeDocument(absRoot, filePath);
			return { ok: true, handled };
		}
		case 'diagnostics': {
			// info 拉取诊断合并推送缓存；未报告、未变化与失败分别回传，避免把失败当干净
			const result = await service.pullDiagnostics(absRoot, filePath);
			// info 服务器仍在索引时，诊断可能不完整：回传索引进度供上游提示
			const indexing = service.describeDocumentProgress?.(absRoot, filePath);
			return {
				ok: true,
				diagnostics: toMonacoDiagnostics(result.diagnostics),
				...(indexing ? { indexing } : {}),
				...(result.unreported.length > 0 ? { unreported: result.unreported } : {}),
				...(result.unchanged.length > 0 ? { unchanged: result.unchanged } : {}),
				...(result.failed.length > 0 ? { failed: result.failed } : {}),
			};
		}
		case 'executeCommand': {
			const command = String(payload.command ?? '');
			if (!command) {
				return { ok: false, error: 'invalid-command' };
			}
			const args = Array.isArray(payload.arguments) ? payload.arguments : [];
			const result = await service.executeCommand(absRoot, filePath, command, args);
			return { ok: true, result };
		}
		case 'serverReload': {
			const serverId = String(payload.serverId ?? '');
			if (!serverId) {
				return { ok: false, error: 'invalid-server' };
			}
			const outcome = await service.reloadServer(absRoot, serverId);
			return outcome ? { ok: true, action: outcome.action } : { ok: false, error: 'no-server-session' };
		}
		default:
			break;
	}
	if (!QUERY_OPS.includes(op as LspQueryKind)) {
		return { ok: false, error: 'invalid-action' };
	}
	const kind = op as LspQueryKind;
	/** 代码操作 kind 过滤（仅 codeAction 使用） */
	const only = stringArrayOf(payload.only);
	const symbolSpec = typeof payload.symbol === 'string' ? payload.symbol.trim() : '';
	const queryText = typeof payload.query === 'string' ? payload.query.trim() : '';
	const position = await prepareQueryPosition({
		kind,
		filePath,
		symbolSpec,
		rawLine: payload.line,
		fallbackLine: positiveInt(payload.line),
		fallbackCharacter: positiveInt(payload.character),
	});
	if (position.failure) {
		return { ok: false, ...position.failure };
	}
	const result = await service.query({
		workspaceRoot: absRoot,
		filePath,
		kind,
		line: position.line,
		character: position.character,
		...(typeof payload.newName === 'string' ? { newName: payload.newName } : {}),
		...(payload.endLine !== undefined ? { endLine: positiveInt(payload.endLine) } : {}),
		...(payload.endCharacter !== undefined ? { endCharacter: positiveInt(payload.endCharacter) } : {}),
		...(only ? { only } : {}),
		...(typeof payload.text === 'string' ? { content: payload.text } : {}),
	});
	const response = toQueryPayload(kind, result);
	const extras = await buildQueryExtras({
		kind,
		symbolName: position.symbolName,
		queryText,
		root: absRoot,
		filePath,
		result,
	});
	Object.assign(response, extras);
	// info 服务器仍在索引时，查询结果可能不完整：回传索引进度供上游提示
	const indexing = service.describeDocumentProgress?.(absRoot, filePath);
	if (indexing) {
		response.indexing = indexing;
	}
	if (result === null && !position.symbolName) {
		// info 无结果且无符号定位时，补充根标记缺失说明（不能把配置缺失当成干净结果）
		const hint = describeMissingRootMarkers(unresolvedServersByRoot.get(absRoot) ?? {}, filePath);
		if (hint) {
			response.note = hint;
		}
	}
	return { ok: true, ...response };
}

/** 把查询结果换算为响应载荷 */
function toQueryPayload(kind: LspQueryKind, result: unknown): Record<string, unknown> {
	switch (kind) {
		case 'completion':
			// info 连同 isIncomplete 一起回传：渲染层要据此告诉 Monaco「还有更多」，否则窗口外成员永远拿不到
			return toMonacoCompletionList(result as CompletionList | CompletionItem[] | null);
		case 'hover':
			return { contents: toMonacoHoverMarkdown(result as Hover | null) };
		case 'definition':
		case 'typeDefinition':
		case 'implementation':
		case 'references':
			return { locations: toMonacoLocations(result as Location | Location[] | LocationLink[] | null) };
		case 'rename':
			return { edit: toMonacoWorkspaceEdit(result) };
		case 'codeAction':
			return { actions: toMonacoCodeActions(result) };
		case 'formatting':
			return { edits: toMonacoTextEdits(result as TextEdit[] | null) };
		case 'documentSymbol':
			return { symbols: toMonacoDocumentSymbols(result) };
		default:
			return {};
	}
}

/** 诊断类型再导出（供上层声明响应形状，避免直接依赖协议包） */
export type GenericDiagnostic = Diagnostic;
