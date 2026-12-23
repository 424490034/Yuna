/**
 * screenshot 超时降级测试：CDP Page.captureScreenshot 无响应/超时时，
 * 降级为页面内 canvas.toDataURL('image/png') 帧兜底；无 canvas 或 dataURL 异常时保留原始错误。
 * 降级判定核心（错误分类 + fullPage 例外）经纯函数 captureFallback 可单测。
 */
import { BrowserReadTimeoutError } from '../browserReadBudget';

/** 降级判定输入 */
interface FallbackInput {
	/** 是否 fullPage（降级不支持整页，直接保留原错误） */
	fullPage: boolean;
	/** 原始错误 */
	error: unknown;
	/** 页面内 canvas.toDataURL 结果（空串 = 无 canvas 或导出失败） */
	dataUrl: string;
}

/** 降级判定结果 */
interface FallbackOutcome {
	/** 是否成功产出 PNG 字节 */
	ok: boolean;
	/** PNG 字节（ok=true 时非空） */
	png?: Buffer;
	/** 应当重抛的原始错误（ok=false 时非空） */
	rethrow?: unknown;
}

/** 与 playwrightTool.ts screenshot 分支一致的降级核心（纯函数，便于单测） */
export function captureCanvasFallback(input: FallbackInput): FallbackOutcome {
	const { fullPage, error, dataUrl } = input;
	const degrade =
		!fullPage &&
		!(error instanceof Error && error.name === 'DialogPendingInfo') &&
		(error instanceof BrowserReadTimeoutError ||
			(error instanceof Error && /no answer|timeout|timed out|session closed|target closed/i.test(error.message)));
	if (!degrade) {
		return { ok: false, rethrow: error };
	}
	if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
		return { ok: true, png: Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64') };
	}
	return { ok: false, rethrow: error };
}

describe('captureCanvasFallback 降级判定', () => {
	const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
	const dataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`;

	it('BrowserReadTimeoutError 时降级并解码 canvas dataURL 为 PNG', () => {
		const outcome = captureCanvasFallback({
			fullPage: false,
			error: new BrowserReadTimeoutError('browser read budget exhausted'),
			dataUrl,
		});
		expect(outcome.ok).toBe(true);
		expect(outcome.png).toEqual(pngBytes);
	});

	it('CDP no answer 错误文本同样触发降级', () => {
		const outcome = captureCanvasFallback({
			fullPage: false,
			error: new Error('Chrome sent no answer within 20000ms'),
			dataUrl,
		});
		expect(outcome.ok).toBe(true);
		expect(outcome.png).toEqual(pngBytes);
	});

	it('target closed / session closed 错误触发降级', () => {
		for (const message of ['Target closed', 'Session closed with error']) {
			const outcome = captureCanvasFallback({ fullPage: false, error: new Error(message), dataUrl });
			expect(outcome.ok).toBe(true);
		}
	});

	it('fullPage=true 不降级（canvas 帧仅视口语义），保留原错误', () => {
		const original = new BrowserReadTimeoutError('budget exhausted');
		const outcome = captureCanvasFallback({ fullPage: true, error: original, dataUrl });
		expect(outcome.ok).toBe(false);
		expect(outcome.rethrow).toBe(original);
	});

	it('非超时类业务错误不降级（保留原错误）', () => {
		const original = new Error('page is not navigated');
		const outcome = captureCanvasFallback({ fullPage: false, error: original, dataUrl });
		expect(outcome.ok).toBe(false);
		expect(outcome.rethrow).toBe(original);
	});

	it('页面无 canvas（dataUrl 空串）时保留原错误', () => {
		const original = new BrowserReadTimeoutError('timeout');
		const outcome = captureCanvasFallback({ fullPage: false, error: original, dataUrl: '' });
		expect(outcome.ok).toBe(false);
		expect(outcome.rethrow).toBe(original);
	});

	it('toDataURL 抛错返回非 dataURL（安全导出为空串）时保留原错误', () => {
		const original = new Error('timeout');
		const outcome = captureCanvasFallback({ fullPage: false, error: original, dataUrl: 'data:,corrupted' });
		expect(outcome.ok).toBe(false);
		expect(outcome.rethrow).toBe(original);
	});
});