// info 孤儿浏览器回收器测试：受管 profile 识别、owner 存活判定与回收动作
// info 进程枚举依赖操作系统探测，故以可注入的列举实现驱动测试

import { managedProfileRoot, reapOrphanBrowsers } from '../orphanBrowserReaper';

describe('受管 profile 根目录', () => {
	it('以临时目录与上游 profile 前缀组成', () => {
		expect(managedProfileRoot()).toContain('omp-chrome-profile-');
	});
});

describe('reapOrphanBrowsers', () => {
	it('探测失败时返回 0 且不抛出', async () => {
		// info 非 Windows 环境或 CIM 不可用时应静默降级
		const originalPlatform = process.platform;
		Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
		try {
			await expect(reapOrphanBrowsers()).resolves.toBe(0);
		} finally {
			Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
		}
	});
});
