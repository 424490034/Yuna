/**
 * searchRgResolvePath 测试 — rg 路径解析：DSH 打包解析优先、成功缓存、失败回退系统 rg。
 */

// info 隔离打包版解析器，测试无需加载真实原生二进制
jest.mock('@deepseek-ai/dsh-util-ripgrep', () => ({
	resolveRgPath: jest.fn(),
}));

describe('resolveRgPath memo', () => {
	beforeEach(() => {
		jest.resetModules();
	});

	/** 载入全新模块对（memo 为模块级状态，resetModules 后重新创建） */
	async function loadModules(): Promise<{
		resolveRgPath: () => Promise<string>;
		resolvePackagedRgPath: jest.Mock;
	}> {
		const util = jest.requireMock('@deepseek-ai/dsh-util-ripgrep') as {
			resolveRgPath: jest.Mock;
		};
		const core = await import('../searchRgCore');
		return { resolveRgPath: core.resolveRgPath, resolvePackagedRgPath: util.resolveRgPath };
	}

	it('打包版解析成功：结果在进程内缓存', async () => {
		const { resolveRgPath, resolvePackagedRgPath } = await loadModules();
		resolvePackagedRgPath.mockResolvedValue('C:/app/resources/rg.exe');
		expect(await resolveRgPath()).toBe('C:/app/resources/rg.exe');
		expect(await resolveRgPath()).toBe('C:/app/resources/rg.exe');
		expect(resolvePackagedRgPath).toHaveBeenCalledTimes(1);
	});

	it('打包版解析失败：回退系统 rg 且不缓存失败结果', async () => {
		const { resolveRgPath, resolvePackagedRgPath } = await loadModules();
		resolvePackagedRgPath.mockRejectedValue(new Error('missing packaged rg'));
		expect(await resolveRgPath()).toBe('rg');
		expect(await resolveRgPath()).toBe('rg');
		expect(resolvePackagedRgPath).toHaveBeenCalledTimes(2);
	});

	it('失败后恢复：后续打包版解析成功时缓存新路径', async () => {
		const { resolveRgPath, resolvePackagedRgPath } = await loadModules();
		resolvePackagedRgPath.mockRejectedValueOnce(new Error('missing packaged rg'));
		expect(await resolveRgPath()).toBe('rg');
		resolvePackagedRgPath.mockResolvedValue('C:/app/resources/rg.exe');
		expect(await resolveRgPath()).toBe('C:/app/resources/rg.exe');
		expect(await resolveRgPath()).toBe('C:/app/resources/rg.exe');
		expect(resolvePackagedRgPath).toHaveBeenCalledTimes(2);
	});
});
