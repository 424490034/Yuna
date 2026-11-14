/**
 * lspPullDiagnostics — 拉取诊断（textDocument/diagnostic）的解析与合并。
 *
 * 推送（publishDiagnostics）与拉取（diagnostic）可能同时存在：双模服务器在编辑后
 * 既推送又接受拉取。合并口径为「按根因去重」——范围、级别、代码、来源与文本全同
 * 视为同一诊断，仅保留首个来源，避免同一问题重复显示。
 */
import type { Diagnostic } from 'vscode-languageserver-protocol';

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
	| { status: 'declined' };

/** 单服务器拉取结果（失败与无报告分开，避免把失败当干净） */
export interface LspPullOutcome {
	/** server 标识 */
	serverId: string;
	/** 原始响应（即 DocumentDiagnosticReport） */
	report?: unknown;
	/** 请求失败原因 */
	error?: unknown;
}

/** 合并后的拉取结果 */
export interface LspMergedPullResult {
	/** 去重后的诊断 */
	diagnostics: Diagnostic[];
	/** 未给出可用报告的服务器（不代表文件干净） */
	unreported: string[];
}

/** 诊断去重键（范围 + 级别 + 代码 + 来源 + 文本） */
export function diagnosticKey(diagnostic: Diagnostic): string {
	const { start, end } = diagnostic.range;
	const code = typeof diagnostic.code === 'object' ? JSON.stringify(diagnostic.code) : String(diagnostic.code ?? '');
	return [
		start.line,
		start.character,
		end.line,
		end.character,
		diagnostic.severity ?? '',
		code,
		diagnostic.source ?? '',
		diagnostic.message,
	].join('|');
}

/** 合并多来源诊断并按根因去重（保持各来源原始顺序） */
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
	return merged;
}

/** 解析服务器返回的 DocumentDiagnosticReport */
export function parsePullReport(report: unknown): LspPullReportResult {
	if (report === null || report === undefined) {
		return { status: 'declined' };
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

/** 汇总拉取结果：成功报告进入来源，失败或无报告记为未报告 */
export function collectPullOutcomes(outcomes: readonly LspPullOutcome[]): {
	sources: LspDiagnosticSource[];
	pulled: Map<string, Diagnostic[]>;
	unreported: string[];
} {
	const sources: LspDiagnosticSource[] = [];
	const pulled = new Map<string, Diagnostic[]>();
	const unreported: string[] = [];
	for (const outcome of outcomes) {
		const parsed = outcome.error === undefined ? parsePullReport(outcome.report) : null;
		if (!parsed || parsed.status !== 'full') {
			unreported.push(outcome.serverId);
			continue;
		}
		sources.push({ serverId: outcome.serverId, diagnostics: parsed.diagnostics });
		pulled.set(outcome.serverId, parsed.diagnostics);
	}
	return { sources, pulled, unreported };
}

/** 合并拉取结果（供测试与服务层共用） */
export function mergePullOutcomes(outcomes: readonly LspPullOutcome[]): LspMergedPullResult {
	const { sources, unreported } = collectPullOutcomes(outcomes);
	return { diagnostics: mergeDiagnosticSources(sources), unreported };
}
