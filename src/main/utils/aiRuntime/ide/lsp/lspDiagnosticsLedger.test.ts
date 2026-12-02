import type { Diagnostic } from 'vscode-languageserver-protocol';
import { LspDiagnosticsLedger, diagnosticIdentity } from './lspDiagnosticsLedger';
import { LSP_DIAGNOSTIC_MESSAGE_LIMIT, limitDiagnosticMessages } from './lspPullDiagnostics';

/** 构造诊断 */
function diag(message: string, line = 0): Diagnostic {
	return {
		message,
		severity: 1,
		range: { start: { line, character: 0 }, end: { line, character: 1 } },
	};
}

describe('LspDiagnosticsLedger', () => {
	it('消息身份裁掉行号列号前缀', () => {
		expect(diagnosticIdentity(diag('src/a.ts:10:2 类型不匹配'))).toBe('类型不匹配');
		expect(diagnosticIdentity(diag('类型不匹配'))).toBe('类型不匹配');
	});

	it('首轮返回全部，第二轮无变化返回空', () => {
		const ledger = new LspDiagnosticsLedger();
		const items = [diag('a'), diag('b')];
		expect(ledger.reduce('/ws/a.ts', items)).toEqual(items);
		expect(ledger.reduce('/ws/a.ts', items)).toEqual([]);
	});

	it('只返回新增诊断，移除后重新出现可再次报告', () => {
		const ledger = new LspDiagnosticsLedger();
		expect(ledger.reduce('/ws/a.ts', [diag('a'), diag('b')])).toEqual([diag('a'), diag('b')]);
		expect(ledger.reduce('/ws/a.ts', [diag('a'), diag('b'), diag('c')])).toEqual([diag('c')]);
		expect(ledger.reduce('/ws/a.ts', [])).toEqual([]);
		expect(ledger.reduce('/ws/a.ts', [diag('a')])).toEqual([diag('a')]);
	});

	it('清空指定文件后重新报告，不影响其他文件', () => {
		const ledger = new LspDiagnosticsLedger();
		expect(ledger.reduce('/ws/a.ts', [diag('a')])).toHaveLength(1);
		expect(ledger.reduce('/ws/b.ts', [diag('a')])).toHaveLength(1);
		ledger.clear('/ws/a.ts');
		expect(ledger.reduce('/ws/a.ts', [diag('a')])).toHaveLength(1);
		expect(ledger.reduce('/ws/b.ts', [diag('a')])).toHaveLength(0);
	});
});

describe('诊断条数上限', () => {
	it('超过 50 条只保留前 50 条', () => {
		const items = Array.from({ length: LSP_DIAGNOSTIC_MESSAGE_LIMIT + 10 }, (_, index) =>
			diag(`m${index}`),
		);
		const limited = limitDiagnosticMessages(items);
		expect(limited).toHaveLength(LSP_DIAGNOSTIC_MESSAGE_LIMIT);
		expect(limited[0]).toEqual(items[0]);
		expect(limited.at(-1)).toEqual(items[LSP_DIAGNOSTIC_MESSAGE_LIMIT - 1]);
	});

	it('未超限保持原顺序', () => {
		const items = [diag('a'), diag('b')];
		expect(limitDiagnosticMessages(items)).toEqual(items);
	});
});
