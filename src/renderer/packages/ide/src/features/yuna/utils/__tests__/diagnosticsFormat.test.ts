/**
 * 工具结果诊断展示纯函数测试：排序、去重、5 行阈值、+N more 文案与空诊断。
 */
import type { ToolDiagnostic } from '../../../../../../agent-chat/src/vendor/shared/ide/toolDiagnostics';
import { interpolate } from '../../../../../../agent-chat/src/i18n/createTranslate';
import { messagesEn } from '../../../../../../agent-chat/src/i18n/messages.en';
import { messagesZhCN } from '../../../../../../agent-chat/src/i18n/messages.zh-CN';
import {
	buildDiagnosticsView,
	dedupeDiagnostics,
	formatDiagnosticLocation,
	formatDiagnosticsMore,
	MAX_VISIBLE_DIAGNOSTICS,
	sortDiagnostics,
} from '../../../../../../agent-chat/src/utils/diagnosticsFormat';

/** 构造诊断 */
function diagnostic(overrides: Partial<ToolDiagnostic>): ToolDiagnostic {
	return {
		severity: 'info',
		message: 'diagnostic',
		...overrides,
	};
}

describe('diagnosticsFormat', () => {
	it('按 error → warning → info → hint 排序，同严重度按文件与行号', () => {
		const sorted = sortDiagnostics([
			diagnostic({ severity: 'hint', message: 'hint' }),
			diagnostic({ severity: 'warning', message: 'warn' }),
			diagnostic({ severity: 'error', message: 'second', file: 'b.ts', line: 2 }),
			diagnostic({ severity: 'error', message: 'first', file: 'a.ts', line: 9 }),
			diagnostic({ severity: 'info', message: 'info' }),
		]);
		expect(sorted.map((item) => item.severity)).toEqual([
			'error',
			'error',
			'warning',
			'info',
			'hint',
		]);
		expect(sorted[0]?.file).toBe('a.ts');
	});

	it('按严重度 + 位置 + 消息去重', () => {
		const duplicate = diagnostic({ severity: 'error', message: 'dup', file: 'a.ts', line: 1 });
		const deduped = dedupeDiagnostics([
			duplicate,
			{ ...duplicate },
			diagnostic({ severity: 'warning', message: 'dup', file: 'a.ts', line: 1 }),
		]);
		expect(deduped).toHaveLength(2);
		expect(deduped[0]?.severity).toBe('error');
		expect(deduped[1]?.severity).toBe('warning');
	});

	it('首屏最多 5 行，其余计入 hiddenCount 与 total', () => {
		const many = Array.from({ length: 7 }, (_, index) =>
			diagnostic({ severity: 'warning', message: `m${index}`, line: index + 1 }),
		);
		const view = buildDiagnosticsView(many);
		expect(view.visible).toHaveLength(MAX_VISIBLE_DIAGNOSTICS);
		expect(view.hiddenCount).toBe(2);
		expect(view.total).toBe(7);
		expect(view.highestSeverity).toBe('warning');
	});

	it('+N more 文案中英文正确', () => {
		expect(interpolate(messagesZhCN['agent.diagnostics.more'] ?? '', { count: 2 })).toBe(
			'+2 更多',
		);
		expect(interpolate(messagesEn['agent.diagnostics.more'] ?? '', { count: 2 })).toBe(
			'+2 more',
		);
		const translate = (key: string, params?: Record<string, string | number | boolean | undefined>) =>
			interpolate(messagesZhCN[key] ?? '', params);
		expect(formatDiagnosticsMore(2, translate)).toBe('+2 更多');
	});

	it('空诊断返回零值视图', () => {
		expect(buildDiagnosticsView([])).toEqual({
			items: [],
			visible: [],
			hiddenCount: 0,
			total: 0,
			highestSeverity: null,
		});
	});

	it('格式化文件、行、列位置', () => {
		expect(
			formatDiagnosticLocation(diagnostic({ file: 'a.ts', line: 3, column: 4 })),
		).toBe('a.ts:3:4');
		expect(formatDiagnosticLocation(diagnostic({ line: 3 }))).toBe('L3');
		expect(formatDiagnosticLocation(diagnostic({}))).toBe('');
	});
});
