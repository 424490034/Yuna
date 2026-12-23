/**
 * usePluginInstallJob 连点防重用例：
 * 验证同一 tick 内连续发起安装只触发一次 plugins:startInstall。
 */
import { act, renderHook } from '@testing-library/react';
import { usePluginInstallJob } from '../../../../../../../../agent-chat/src/components/settings/plugins/usePluginInstallJob';

/** 平台 shell 替身 */
type ShellLike = NonNullable<Window['yunaShell']>;

describe('usePluginInstallJob 连点防重', () => {
	it('同一 tick 内连续 start 只发出一次 plugins:startInstall', async () => {
		let resolveStart: (value: unknown) => void = () => undefined;
		const invoke = jest.fn((channel: string) => {
			if (channel === 'plugins:startInstall') {
				return new Promise((resolve) => {
					resolveStart = resolve;
				});
			}
			return Promise.resolve({ ok: true });
		});
		const shell = { invoke } as unknown as ShellLike;
		const { result } = renderHook(() => usePluginInstallJob({ shell }));

		const params = { pluginName: 'demo', scope: 'user' as const };
		let first: Promise<void> = Promise.resolve();
		let second: Promise<void> = Promise.resolve();
		act(() => {
			first = result.current.start(params);
			second = result.current.start(params);
		});
		// info 第二次 start 被同步 in-flight 标记拦下，不产生第二次请求
		expect(
			invoke.mock.calls.filter((call: unknown[]) => call[0] === 'plugins:startInstall'),
		).toHaveLength(1);

		await act(async () => {
			resolveStart({
				ok: true,
				job: {
					id: 'job-1',
					marketplaceName: null,
					pluginName: 'demo',
					scope: 'user',
					status: 'failed',
					phase: 'queued',
					error: 'stop',
					cancelRequested: false,
					startedAt: Date.now(),
				},
			});
			await Promise.all([first, second]);
		});
		expect(result.current.starting).toBe(false);
	});
});
