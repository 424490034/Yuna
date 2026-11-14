import type { Diagnostic } from 'vscode-languageserver-protocol';
import {
	collectPullOutcomes,
	diagnosticKey,
	mergeDiagnosticSources,
	mergePullOutcomes,
	parsePullReport,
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
});

describe('parsePullReport', () => {
	it('full 报告取 items', () => {
		const parsed = parsePullReport({ kind: 'full', items: [diag('m')] });
		expect(parsed).toEqual({ status: 'full', diagnostics: [diag('m')] });
	});

	it('unchanged 与缺报告分别标记', () => {
		expect(parsePullReport({ kind: 'unchanged', resultId: '1' })).toEqual({ status: 'unchanged' });
		expect(parsePullReport(null)).toEqual({ status: 'declined' });
		expect(parsePullReport({ kind: 'full' })).toEqual({ status: 'declined' });
	});
});

describe('collectPullOutcomes / mergePullOutcomes', () => {
	it('成功报告进来源，失败与无报告记为未报告', () => {
		const collected = collectPullOutcomes([
			{ serverId: 'a', report: { kind: 'full', items: [diag('m')] } },
			{ serverId: 'b', report: { kind: 'unchanged' } },
			{ serverId: 'c', error: new Error('boom') },
		]);
		expect(collected.pulled.get('a')).toEqual([diag('m')]);
		expect(collected.unreported).toEqual(['b', 'c']);
	});

	it('合并结果去重并保留未报告清单', () => {
		expect(
			mergePullOutcomes([
				{ serverId: 'a', report: { kind: 'full', items: [diag('m')] } },
				{ serverId: 'b', report: { kind: 'full', items: [diag('m')] } },
			])
		).toEqual({ diagnostics: [diag('m')], unreported: [] });
	});
});
