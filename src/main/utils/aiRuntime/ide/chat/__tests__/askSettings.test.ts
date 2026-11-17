/**
 * ask 设置归一化测试：超时边界与通知默认值。
 */
import { normalizeAskSettings } from '../askSettings';

describe('normalizeAskSettings', () => {
	it('默认不超时且开启通知', () => {
		expect(normalizeAskSettings({})).toEqual({ timeoutMs: 0, notifyEnabled: true });
	});

	it('秒级超时转毫秒并限制范围', () => {
		expect(normalizeAskSettings({ askTimeoutSeconds: 30 })).toEqual({
			timeoutMs: 30_000,
			notifyEnabled: true,
		});
		expect(normalizeAskSettings({ askTimeoutSeconds: -5 }).timeoutMs).toBe(0);
		expect(normalizeAskSettings({ askTimeoutSeconds: 99999 }).timeoutMs).toBe(3_600_000);
		expect(normalizeAskSettings({ askTimeoutSeconds: 'bad' }).timeoutMs).toBe(0);
	});

	it('通知仅显式 false 时关闭', () => {
		expect(normalizeAskSettings({ askNotifyEnabled: false }).notifyEnabled).toBe(false);
		expect(normalizeAskSettings({ askNotifyEnabled: 'false' }).notifyEnabled).toBe(true);
	});
});
