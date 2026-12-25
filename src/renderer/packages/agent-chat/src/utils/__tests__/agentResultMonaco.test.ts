/**
 * agentResultMonaco.getMonaco 统一守卫测试：
 * Monaco 分包必须等官方服务图终态守卫放行后才允许加载（防包装超时放行后桩冻结服务集合）；
 * 守卫超限 false 时按失败放行给上层降级（colorize 返回 null），不得加载 monaco 分包。
 */

/** 模块加载时序记录（守卫 vs monaco 分包） */
const loadedOrder: string[] = [];

// info virtual：monaco-editor 主入口在 jest 解析器下不可解析（package.json 无匹配 main），
// info 测试环境以 virtual mock 直接提供模块记录，不解析真实包
jest.mock(
	'monaco-editor',
	() => {
		loadedOrder.push('monaco-editor');
		return { editor: { setTheme: () => undefined, colorize: () => Promise.resolve('') } };
	},
	{ virtual: true },
);

jest.mock('../monacoSetup', () => {
	loadedOrder.push('monacoSetup');
	return {};
});

describe('agentResultMonaco.getMonaco 统一守卫', () => {
	beforeEach(() => {
		loadedOrder.length = 0;
		// info 清模块注册表：agentResultMonaco 的 monaco 模块缓存每用例重建，防跨用例泄漏
		jest.resetModules();
	});

	it('colorize 先等守卫放行再加载 monaco 分包', async () => {
		const guardMod = await import('../../../../ide/src/features/yuna/extensions/monacoServiceGraphReady');
		const spy = jest.spyOn(guardMod, 'ensureMonacoServiceGraphReady').mockResolvedValue(true);
		const { colorizeJoinedLines } = await import('../agentResultMonaco');
		const out = await colorizeJoinedLines(['const a = 1;'], 'typescript');
		expect(spy).toHaveBeenCalledTimes(1);
		expect(loadedOrder).toEqual(['monaco-editor', 'monacoSetup']);
		// info 守卫放行后 colorize 正常执行：伪 colorize 返回空串 → 拆行补齐为等长空行数组
		expect(out).toEqual(['']);
		spy.mockRestore();
	});

	it('守卫超限 false 时不加载 monaco 分包并按失败降级', async () => {
		const guardMod = await import('../../../../ide/src/features/yuna/extensions/monacoServiceGraphReady');
		const spy = jest.spyOn(guardMod, 'ensureMonacoServiceGraphReady').mockResolvedValue(false);
		const { colorizeJoinedLines } = await import('../agentResultMonaco');
		const out = await colorizeJoinedLines(['x'], 'typescript');
		expect(spy).toHaveBeenCalledTimes(1);
		expect(loadedOrder).toEqual([]);
		expect(out).toBeNull();
		spy.mockRestore();
	});
});
