/**
 * lspPullDiagnostics — 拉取诊断（textDocument/diagnostic）的解析与合并。
 *
 * 推送（publishDiagnostics）与拉取（diagnostic）可能同时存在：双模服务器在编辑后
 * 既推送又接受拉取。合并口径为「按根因去重」——范围、级别、代码、来源与文本全同
 * 视为同一诊断，仅保留首个来源，避免同一问题重复显示。
 */
import type { Diagnostic } from 'vscode-languageserver-protocol';

/** 单文件一次返回的诊断条数硬上限（多服务器合并后仍生效） */
export const LSP_DIAGNOSTIC_MESSAGE_LIMIT = 50;

/**
 * 截断诊断列表到硬上限，保留原始顺序。
 * @param diagnostics 诊断列表
 * @param limit 上限（缺省 50）
 * @returns 截断后的列表
 */
export function limitDiagnosticMessages(
	diagnostics: readonly Diagnostic[],
	limit = LSP_DIAGNOSTIC_MESSAGE_LIMIT,
): Diagnostic[] {
	return diagnostics.length <= limit ? [...diagnostics] : diagnostics.slice(0, Math.max(0, limit));
}

/** 单服务器诊断来源 */
export interface LspDiagnosticSource {
	/** server 标识 */
	serverId: string;
	/** 该服务器给出的诊断 */
	diagnostics: Diagnostic[];
}

/** 拉取报告解析结果 */
export type LspPullReportResult =
	| { status: 'full'; diagnostics: Diagnostic[] }
	| { status: 'unchanged' }
	| { status: 'missing' }
	| { status: 'declined' };

/** JSON-RPC 文档内容已变更（服务器建议重新拉取） */
export const PULL_CONTENT_MODIFIED = -32801;

/** JSON-RPC 拉取被服务器取消 */
export const PULL_SERVER_CANCELLED = -32802;

/** 读取结构化错误码（非响应错误返回 undefined） */
function errorCodeOf(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') {
		return undefined;
	}
	const code = (error as { code?: unknown }).code;
	return typeof code === 'number' ? code : undefined;
}

/**
 * 判断拉取失败是否应由客户端重新发起。
 * 服务器明确拒绝重试（retriggerRequest=false）时按失败处理，避免无意义轮询。
 */
export function shouldRetryPull(error: unknown): boolean {
	const code = errorCodeOf(error);
	if (code === PULL_CONTENT_MODIFIED) {
		return true;
	}
	if (code !== PULL_SERVER_CANCELLED) {
		return false;
	}
	const data = (error as { data?: unknown }).data;
	return !(data && typeof data === 'object' && (data as { retriggerRequest?: unknown }).retriggerRequest === false);
}

/** 单服务器拉取结果（失败、未报告与未变化分开，避免把失败当干净） */
export interface LspPullOutcome {
	/** server 标识 */
	serverId: string;
	/** 原始响应（即 DocumentDiagnosticReport） */
	report?: unknown;
	/** 请求失败原因 */
	error?: unknown;
	/** 会话未能启动（未发出请求，计入未报告） */
	startupFailed?: boolean;
	/** 是否因被新请求取代而取消（结果不可信，计入未报告） */
	cancelled?: boolean;
}

/** 拉取结果分类汇总 */
export interface LspPullCollection {
	/** 成功报告来源 */
	sources: LspDiagnosticSource[];
	/** 成功报告按服务器缓存 */
	pulled: Map<string, Diagnostic[]>;
	/** 未给出报告（缺失响应或会话未启动） */
	unreported: string[];
	/** 报告未变化（沿用上次结果） */
	unchanged: string[];
	/** 请求失败或报告无效 */
	failed: string[];
}

/** 合并后的拉取结果 */
export interface LspMergedPullResult {
	/** 去重后的诊断 */
	diagnostics: Diagnostic[];
	/** 未给出报告的服务器（不代表文件干净） */
	unreported: string[];
	/** 报告未变化的服务器 */
	unchanged: string[];
	/** 请求失败或报告无效的服务器 */
	failed: string[];
}

/** 诊断代码文本（兼容数字、字符串与结构化 code） */
function diagnosticCodeText(code: Diagnostic['code']): string {
	return typeof code === 'object' ? JSON.stringify(code) : String(code ?? '');
}

/** 诊断去重键（范围 + 级别 + 代码 + 来源 + 文本） */
export function diagnosticKey(diagnostic: Diagnostic): string {
	const { start, end } = diagnostic.range;
	return [
		start.line,
		start.character,
		end.line,
		end.character,
		diagnostic.severity ?? '',
		diagnosticCodeText(diagnostic.code),
		diagnostic.source ?? '',
		diagnostic.message,
	].join('|');
}

/** 严重度排序权重（缺省级别排最后） */
function severityWeight(diagnostic: Diagnostic): number {
	return diagnostic.severity ?? 5;
}

/**
 * 诊断稳定排序比较器：严重度 → 起始行列 → 结束行列 → 来源 → 代码。
 * 键相同的诊断保持原有相对顺序（稳定序）。
 * @param left 左诊断
 * @param right 右诊断
 * @returns 排序符号
 */
export function compareDiagnostics(left: Diagnostic, right: Diagnostic): number {
	const severity = severityWeight(left) - severityWeight(right);
	if (severity !== 0) {
		return severity;
	}
	const startLine = left.range.start.line - right.range.start.line;
	if (startLine !== 0) {
		return startLine;
	}
	const startCharacter = left.range.start.character - right.range.start.character;
	if (startCharacter !== 0) {
		return startCharacter;
	}
	const endLine = left.range.end.line - right.range.end.line;
	if (endLine !== 0) {
		return endLine;
	}
	const endCharacter = left.range.end.character - right.range.end.character;
	if (endCharacter !== 0) {
		return endCharacter;
	}
	const source = (left.source ?? '').localeCompare(right.source ?? '');
	if (source !== 0) {
		return source;
	}
	return diagnosticCodeText(left.code).localeCompare(diagnosticCodeText(right.code));
}

/**
 * 按严重度与范围稳定排序诊断（错误优先、位置靠前优先）。
 * @param diagnostics 诊断列表
 * @returns 排序后的新数组
 */
export function sortDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
	return [...diagnostics].sort(compareDiagnostics);
}

/** 合并多来源诊断并按根因去重，随后按严重度稳定排序 */
export function mergeDiagnosticSources(sources: readonly LspDiagnosticSource[]): Diagnostic[] {
	const seen = new Set<string>();
	const merged: Diagnostic[] = [];
	for (const source of sources) {
		for (const diagnostic of source.diagnostics) {
			const key = diagnosticKey(diagnostic);
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			merged.push(diagnostic);
		}
	}
	return sortDiagnostics(merged);
}

/** 解析服务器返回的 DocumentDiagnosticReport */
export function parsePullReport(report: unknown): LspPullReportResult {
	if (report === null || report === undefined) {
		return { status: 'missing' };
	}
	if (typeof report !== 'object' || !('kind' in report)) {
		return { status: 'declined' };
	}
	const kind = (report as { kind?: unknown }).kind;
	if (kind === 'unchanged') {
		return { status: 'unchanged' };
	}
	if (kind !== 'full') {
		return { status: 'declined' };
	}
	const items = (report as { items?: unknown }).items;
	return Array.isArray(items) ? { status: 'full', diagnostics: items as Diagnostic[] } : { status: 'declined' };
}

/** 汇总拉取结果：成功、未变化、未报告与失败分别归类 */
export function collectPullOutcomes(outcomes: readonly LspPullOutcome[]): LspPullCollection {
	const sources: LspDiagnosticSource[] = [];
	const pulled = new Map<string, Diagnostic[]>();
	const unreported: string[] = [];
	const unchanged: string[] = [];
	const failed: string[] = [];
	for (const outcome of outcomes) {
		if (outcome.startupFailed || outcome.cancelled) {
			unreported.push(outcome.serverId);
			continue;
		}
		if (outcome.error !== undefined) {
			failed.push(outcome.serverId);
			continue;
		}
		const parsed = parsePullReport(outcome.report);
		if (parsed.status === 'unchanged') {
			unchanged.push(outcome.serverId);
			continue;
		}
		if (parsed.status === 'missing') {
			unreported.push(outcome.serverId);
			continue;
		}
		if (parsed.status === 'declined') {
			failed.push(outcome.serverId);
			continue;
		}
		sources.push({ serverId: outcome.serverId, diagnostics: parsed.diagnostics });
		pulled.set(outcome.serverId, parsed.diagnostics);
	}
	return { sources, pulled, unreported, unchanged, failed };
}

/** 合并拉取结果（供测试与服务层共用） */
export function mergePullOutcomes(outcomes: readonly LspPullOutcome[]): LspMergedPullResult {
	const { sources, unreported, unchanged, failed } = collectPullOutcomes(outcomes);
	return {
		diagnostics: limitDiagnosticMessages(mergeDiagnosticSources(sources)),
		unreported,
		unchanged,
		failed,
	};
}
