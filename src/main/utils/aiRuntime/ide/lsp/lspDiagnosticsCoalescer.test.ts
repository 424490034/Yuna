/**
 * @jest-environment node
 */
/**
 * DiagnosticsCoalescer 单测：同 uri 窗口合并只投递最后一次、不同 uri 各自投递、dispose 清理计时器。
 */
import { DiagnosticsCoalescer } from './lspDiagnosticsCoalescer';
import type { MonacoDiagnosticDto } from './lspResultMapping';

/** 构造诊断样例 */
function diag(message: string): MonacoDiagnosticDto {
	return { line: 1, character: 1, endLine: 1, endCharacter: 2, message, severity: 'error' };
}

describe('DiagnosticsCoalescer', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('同 uri 窗口内多次推送只投递最后一次', () => {
		const flush = jest.fn();
		const coalescer = new DiagnosticsCoalescer({ windowMs: 80, flush });
		coalescer.push('file:///a.py', [diag('first')]);
		jest.advanceTimersByTime(30);
		coalescer.push('file:///a.py', [diag('second')]);
		expect(flush).not.toHaveBeenCalled();
		jest.advanceTimersByTime(50);
		expect(flush).toHaveBeenCalledTimes(1);
		expect(flush).toHaveBeenCalledWith('file:///a.py', [diag('second')]);
	});

	it('不同 uri 各自按窗口投递', () => {
		const flush = jest.fn();
		const coalescer = new DiagnosticsCoalescer({ windowMs: 80, flush });
		coalescer.push('file:///a.py', [diag('a')]);
		coalescer.push('file:///b.py', [diag('b')]);
		jest.advanceTimersByTime(80);
		expect(flush).toHaveBeenCalledTimes(2);
		expect(flush).toHaveBeenCalledWith('file:///a.py', [diag('a')]);
		expect(flush).toHaveBeenCalledWith('file:///b.py', [diag('b')]);
	});

	it('dispose 丢弃待投递诊断且不再触发回调', () => {
		const flush = jest.fn();
		const coalescer = new DiagnosticsCoalescer({ windowMs: 80, flush });
		coalescer.push('file:///a.py', [diag('a')]);
		coalescer.dispose();
		jest.advanceTimersByTime(200);
		expect(flush).not.toHaveBeenCalled();
	});

	it('flush 可立即投递并清理该 uri 的计时器', () => {
		const flush = jest.fn();
		const coalescer = new DiagnosticsCoalescer({ windowMs: 80, flush });
		coalescer.push('file:///a.py', [diag('a')]);
		coalescer.flush('file:///a.py');
		expect(flush).toHaveBeenCalledTimes(1);
		jest.advanceTimersByTime(200);
		expect(flush).toHaveBeenCalledTimes(1);
	});
});
