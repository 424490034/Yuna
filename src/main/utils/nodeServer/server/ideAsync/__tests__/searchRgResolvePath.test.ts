/**
 * searchRgResolvePath 测试 — rg 路径解析进程级 memo：成功缓存、失败不缓存（后置安装可恢复）
 */

// info 隔离二进制解析：每个用例通过 mock 控制解析结果并统计探测次数
jest.mock('../../../../binary/binaryResolver', () => ({
	getBinaryPath: jest.fn(),
}));

describe('resolveRgPath memo', () => {
	beforeEach(() => {
		jest.resetModules();
	});

	/** 载入全新模块对（memo 为模块级状态，resetModules 后重新创建） */
	async function loadModules(): Promise<{
		resolveRgPath: () => Promise<string>;
		getBinaryPath: jest.Mock;
	}> {
		const bin = (await import('../../../../binary/binaryResolver')) as unknown as {
			getBinaryPath: jest.Mock;
		};
		const core = await import('../searchRgCore');
		return { resolveRgPath: core.resolveRgPath, getBinaryPath: bin.getBinaryPath };
	}

	it('解析成功缓存：重复调用仅探测一次', async () => {
		const { resolveRgPath, getBinaryPath } = await loadModules();
		getBinaryPath.mockReturnValue('C:/tools/bin/rg.exe');
		expect(await resolveRgPath()).toBe('C:/tools/bin/rg.exe');
		expect(await resolveRgPath()).toBe('C:/tools/bin/rg.exe');
		expect(getBinaryPath).toHaveBeenCalledTimes(1);
	});

	it('解析失败不缓存：每次调用重新探测并回退系统 rg', async () => {
		const { resolveRgPath, getBinaryPath } = await loadModules();
		getBinaryPath.mockReturnValue(null);
		expect(await resolveRgPath()).toBe('rg');
		expect(await resolveRgPath()).toBe('rg');
		expect(getBinaryPath).toHaveBeenCalledTimes(2);
	});

	it('失败后置安装可恢复：后续调用探测到新路径并缓存', async () => {
		const { resolveRgPath, getBinaryPath } = await loadModules();
		getBinaryPath.mockReturnValue(null);
		expect(await resolveRgPath()).toBe('rg');
		getBinaryPath.mockReturnValue('C:/tools/bin/rg.exe');
		expect(await resolveRgPath()).toBe('C:/tools/bin/rg.exe');
		expect(await resolveRgPath()).toBe('C:/tools/bin/rg.exe');
		expect(getBinaryPath).toHaveBeenCalledTimes(2);
	});
});
