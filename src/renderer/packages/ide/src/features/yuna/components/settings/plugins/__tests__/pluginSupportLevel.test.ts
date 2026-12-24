/**
 * @jest-environment jsdom
 */
/**
 * pluginSupportLevel 用例：从诊断检查项推导支持级别（忽略 activation）。
 */
import { derivePluginSupportLevel } from '../../../../../../../../agent-chat/src/components/settings/plugins/pluginSupportLevel';

describe('derivePluginSupportLevel', () => {
	it('全部 ok（含 activation error）时判为完全支持', () => {
		expect(
			derivePluginSupportLevel([
				{ id: 'manifest', severity: 'ok' },
				{ id: 'services', severity: 'ok' },
				{ id: 'preflight', severity: 'ok' },
				{ id: 'activation', severity: 'error' },
			])
		).toBe('full');
	});

	it('存在非 activation 的 warn 时判为部分支持', () => {
		expect(
			derivePluginSupportLevel([
				{ id: 'manifest', severity: 'ok' },
				{ id: 'services', severity: 'warn' },
				{ id: 'activation', severity: 'error' },
			])
		).toBe('partial');
	});

	it('存在非 activation 的 error 时判为暂不支持', () => {
		expect(
			derivePluginSupportLevel([
				{ id: 'manifest', severity: 'ok' },
				{ id: 'services', severity: 'error' },
				{ id: 'preflight', severity: 'warn' },
			])
		).toBe('unsupported');
	});
});
