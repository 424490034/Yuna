import type { Diagnostic } from 'vscode-languageserver-protocol';
import {
	collectPullOutcomes,
	compareDiagnostics,
	diagnosticKey,
	mergeDiagnosticSources,
	mergePullOutcomes,
	parsePullReport,
	shouldRetryPull,
	sortDiagnostics,
} from './lspPullDiagnostics';

/** 构造诊断 */
function diag(message: string, line = 0, source = 'ts'): Diagnostic {
	return {
		message,
		source,
		severity: 1,
		code: 'E1',
		range: { start: { line, character: 0 }, end: { line, character: 3 } },
	};
}

/** 构造带完整排序维度的诊断 */
function diagWith(input: {
	message: string;
	severity?: Diagnostic['severity'];
	line?: number;
	character?: number;
	source?: string;
	code?: Diagnostic['code'];
}): Diagnostic {
	const line = input.line ?? 0;
	const character = input.character ?? 0;
	const result: Diagnostic = {
		message: input.message,
		range: {
			start: { line, character },
			end: { line, character: character + 1 },
		},
	};
	if (input.severity !== undefined) {
		result.severity = input.severity;
	}
	if (input.source !== undefined) {
		result.source = input.source;
	}
	if (input.code !== undefined) {
		result.code = input.code;
	}
	return result;
}

describe('diagnosticKey', () => {
	it('范围、级别、代码、来源与文本共同决定去重键', () => {
		expect(diagnosticKey(diag('m'))).toBe(diagnosticKey(diag('m')));
		expect(diagnosticKey(diag('m'))).not.toBe(diagnosticKey(diag('m', 1)));
		expect(diagnosticKey(diag('m'))).not.toBe(diagnosticKey(diag('m', 0, 'eslint')));
	});
});

describe('mergeDiagnosticSources', () => {
	it('跨服务器同根因诊断只保留首个来源', () => {
		const merged = mergeDiagnosticSources([
			{ serverId: 'ts', diagnostics: [diag('m')] },
			{ serverId: 'eslint', diagnostics: [diag('m')] },
		]);
		expect(merged).toHaveLength(1);
		expect(merged[0]!.source).toBe('ts');
	});

	it('不同诊断全部保留且顺序稳定', () => {
		const merged = mergeDiagnosticSources([
			{ serverId: 'ts', diagnostics: [diag('a'), diag('b')] },
			{ serverId: 'lint', diagnostics: [diag('b'), diag('c')] },
		]);
		expect(merged.map((item) => item.message)).toEqual(['a', 'b', 'c']);
	});

	it('合并后按严重度排序，错误排在警告前', () => {
		const merged = mergeDiagnosticSources([
			{ serverId: 'ts', diagnostics: [diagWith({ message: 'warn', severity: 2 })] },
			{ serverId: 'lint', diagnostics: [diagWith({ message: 'error', severity: 1 })] },
		]);
		expect(merged.map((item) => item.message)).toEqual(['error', 'warn']);
	});
});

describe('sortDiagnostics', () => {
	it('按严重度升序（错误优先），缺省级别排最后', () => {
		const sorted = sortDiagnostics([
			diagWith({ message: 'hint', severity: 4 }),
			diagWith({ message: 'none' }),
			diagWith({ message: 'error', severity: 1 }),
			diagWith({ message: 'warning', severity: 2 }),
		]);
		expect(sorted.map((item) => item.message)).toEqual(['error', 'warning', 'hint', 'none']);
	});

	it('同严重度按范围、来源、代码稳定排序', () => {
		const sorted = sortDiagnostics([
			diagWith({ message: 'b', severity: 2, line: 2, source: 'eslint', code: 'B' }),
			diagWith({ message: 'a', severity: 2, line: 1, source: 'ts', code: 'A' }),
			diagWith({ message: 'c', severity: 2, line: 1, character: 5, source: 'eslint', code: 'C' }),
			diagWith({ message: 'd', severity: 2, line: 1, character: 0, source: 'eslint', code: 'A' }),
		]);
		expect(sorted.map((item) => item.message)).toEqual(['d', 'a', 'c', 'b']);
	});

	it('排序键完全相同的诊断保持原始相对顺序', () => {
		const first = diagWith({ message: 'a', severity: 1 });
		const second = diagWith({ message: 'b', severity: 1 });
		expect(compareDiagnostics(first, second)).toBe(0);
		expect(sortDiagnostics([first, second]).map((item) => item.message)).toEqual(['a', 'b']);
	});
});

describe('parsePullReport', () => {
	it('full 报告取 items', () => {
		const parsed = parsePullReport({ kind: 'full', items: [diag('m')] });
		expect(parsed).toEqual({ status: 'full', diagnostics: [diag('m')] });
	});

	it('unchanged、缺报告与无效报告分别标记', () => {
		expect(parsePullReport({ kind: 'unchanged', resultId: '1' })).toEqual({ status: 'unchanged' });
		expect(parsePullReport(null)).toEqual({ status: 'missing' });
		expect(parsePullReport({ kind: 'full' })).toEqual({ status: 'declined' });
	});
});

describe('shouldRetryPull', () => {
	it('内容变更与服务器取消请求可重试', () => {
		expect(shouldRetryPull({ code: -32801 })).toBe(true);
		expect(shouldRetryPull({ code: -32802 })).toBe(true);
		expect(shouldRetryPull({ code: -32802, data: { retriggerRequest: false } })).toBe(false);
	});

	it('普通错误与超时不重试', () => {
		expect(shouldRetryPull(new Error('boom'))).toBe(false);
		expect(shouldRetryPull(undefined)).toBe(false);
	});
});

describe('collectPullOutcomes / mergePullOutcomes', () => {
	it('成功、未变化、未报告与失败分开标记，启动失败计入未报告', () => {
		const collected = collectPullOutcomes([
			{ serverId: 'a', report: { kind: 'full', items: [diag('m')] } },
			{ serverId: 'b', report: { kind: 'unchanged' } },
			{ serverId: 'c', report: null },
			{ serverId: 'd', report: { kind: 'full' } },
			{ serverId: 'e', error: new Error('boom') },
			{ serverId: 'f', startupFailed: true },
		]);
		expect(collected.pulled.get('a')).toEqual([diag('m')]);
		expect(collected.unchanged).toEqual(['b']);
		expect(collected.unreported).toEqual(['c', 'f']);
		expect(collected.failed).toEqual(['d', 'e']);
	});

	it('被取消的拉取计入未报告而非干净', () => {
		const collected = collectPullOutcomes([{ serverId: 'a', cancelled: true }]);
		expect(collected.unreported).toEqual(['a']);
		expect(collected.failed).toEqual([]);
	});

	it('合并结果去重并保留未报告、未变化与失败清单', () => {
		expect(
			mergePullOutcomes([
				{ serverId: 'a', report: { kind: 'full', items: [diag('m')] } },
				{ serverId: 'b', report: { kind: 'full', items: [diag('m')] } },
				{ serverId: 'c', report: { kind: 'unchanged' } },
				{ serverId: 'd', error: new Error('boom') },
			])
		).toEqual({ diagnostics: [diag('m')], unreported: [], unchanged: ['c'], failed: ['d'] });
	});
});
