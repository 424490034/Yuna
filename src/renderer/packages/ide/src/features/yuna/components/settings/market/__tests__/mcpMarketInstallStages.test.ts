/**
 * MCP 市场安装阶段与空态纯逻辑用例。
 */
import {
	filterMarketPackages,
	resolveInstallPhase,
	resolveInstallStages,
	resolveMarketEmptyReason,
	sanitizeInstallErrorMessage,
} from '../../../../../../../../agent-chat/src/components/settings/market/mcpMarketInstallStages';

/** 基础空态入参（默认已就绪、有关键词、有结果） */
const EMPTY_BASE = {
	hasShell: true,
	keyword: 'demo',
	searching: false,
	hasSearchError: false,
	filter: '',
	totalCount: 2,
	filteredCount: 2,
};

describe('resolveInstallStages', () => {
	it('确认阶段仅确认高亮', () => {
		const stages = resolveInstallStages({ kind: 'confirm', name: 'mcp' });
		expect(stages.map((s) => s.status)).toEqual(['active', 'pending', 'pending', 'pending', 'pending']);
	});

	it('安装中下载与注册同时进行', () => {
		const stages = resolveInstallStages({ kind: 'installing', name: 'mcp' });
		expect(stages.map((s) => s.id)).toEqual(['confirm', 'download', 'register', 'connect', 'done']);
		expect(stages.map((s) => s.status)).toEqual(['done', 'active', 'active', 'pending', 'pending']);
	});

	it('成功后全部阶段完成', () => {
		const stages = resolveInstallStages({ kind: 'done', name: 'mcp' });
		expect(stages.every((s) => s.status === 'done')).toBe(true);
	});

	it('空闲与失败态不渲染阶段条', () => {
		expect(resolveInstallStages({ kind: 'idle' })).toEqual([]);
		expect(resolveInstallStages({ kind: 'failed', name: 'mcp', message: 'x' })).toEqual([]);
	});
});

describe('resolveMarketEmptyReason', () => {
	it('有结果或搜索中不展示空态', () => {
		expect(resolveMarketEmptyReason(EMPTY_BASE)).toBeNull();
		expect(resolveMarketEmptyReason({ ...EMPTY_BASE, searching: true, filteredCount: 0, totalCount: 0 })).toBeNull();
	});

	it('通道不可用优先于其他原因', () => {
		expect(resolveMarketEmptyReason({ ...EMPTY_BASE, hasShell: false, filteredCount: 0 })).toBe('channel');
	});

	it('网络失败展示网络空态', () => {
		expect(
			resolveMarketEmptyReason({ ...EMPTY_BASE, hasSearchError: true, filteredCount: 0 }),
		).toBe('network');
	});

	it('无关键词展示初始空态', () => {
		expect(
			resolveMarketEmptyReason({ ...EMPTY_BASE, keyword: '  ', filteredCount: 0, totalCount: 0 }),
		).toBe('initial');
	});

	it('关键词搜索无结果与筛选为空分别归因', () => {
		expect(
			resolveMarketEmptyReason({ ...EMPTY_BASE, totalCount: 0, filteredCount: 0 }),
		).toBe('noResults');
		expect(
			resolveMarketEmptyReason({ ...EMPTY_BASE, filter: 'installed', filteredCount: 0 }),
		).toBe('installed');
		expect(
			resolveMarketEmptyReason({ ...EMPTY_BASE, filter: '@demo', filteredCount: 0 }),
		).toBe('filtered');
	});
});

describe('resolveInstallPhase', () => {
	it('按失败 > 安装中 > 成功 > 待确认 > 空闲优先级推导', () => {
		expect(
			resolveInstallPhase({
				failureName: 'a',
				failureMessage: 'boom',
				installingName: 'b',
				installedName: 'c',
				pendingName: 'd',
			}),
		).toEqual({ kind: 'failed', name: 'a', message: 'boom' });
		expect(
			resolveInstallPhase({
				failureName: null,
				failureMessage: null,
				installingName: 'b',
				installedName: 'c',
				pendingName: 'd',
			}),
		).toEqual({ kind: 'installing', name: 'b' });
		expect(
			resolveInstallPhase({
				failureName: null,
				failureMessage: null,
				installingName: null,
				installedName: 'c',
				pendingName: 'd',
			}),
		).toEqual({ kind: 'done', name: 'c' });
		expect(
			resolveInstallPhase({
				failureName: null,
				failureMessage: null,
				installingName: null,
				installedName: null,
				pendingName: 'd',
			}),
		).toEqual({ kind: 'confirm', name: 'd' });
		expect(
			resolveInstallPhase({
				failureName: null,
				failureMessage: null,
				installingName: null,
				installedName: null,
				pendingName: null,
			}),
		).toEqual({ kind: 'idle' });
	});
});

describe('filterMarketPackages', () => {
	/** 样例包 */
	const packages = [
		{ name: 'Alpha', scope: '@demo', fullName: '@demo/alpha' },
		{ name: 'beta', scope: '@other', fullName: '@other/beta' },
	];

	it('全部筛选原样返回', () => {
		expect(filterMarketPackages({ results: packages, filter: '', installedSet: new Set<string>() })).toBe(packages);
	});

	it('已安装按小写 name 命中', () => {
		expect(
			filterMarketPackages({ results: packages, filter: 'installed', installedSet: new Set<string>(['alpha']) }),
		).toEqual([packages[0]]);
	});

	it('scope 筛选按 scope 或完整包名前缀', () => {
		expect(
			filterMarketPackages({ results: packages, filter: '@other', installedSet: new Set<string>() }),
		).toEqual([packages[1]]);
	});
});

describe('sanitizeInstallErrorMessage', () => {
	it('折叠空白并保留原始错误，空值回退通用文案', () => {
		expect(sanitizeInstallErrorMessage('  registry \n down  ', 'fallback')).toBe('registry down');
		expect(sanitizeInstallErrorMessage('', '安装失败')).toBe('安装失败');
		expect(sanitizeInstallErrorMessage(undefined, '安装失败')).toBe('安装失败');
	});

	it('超长错误截断到 300 字符', () => {
		expect(sanitizeInstallErrorMessage('x'.repeat(400), 'fallback')).toHaveLength(300);
	});
});
