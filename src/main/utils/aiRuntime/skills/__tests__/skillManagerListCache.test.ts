/**
 * @jest-environment node
 */
/**
 * getSkillManagerList 缓存与合流测试：
 * - TTL 窗口内重复调用复用缓存（底层收集只执行一次）；
 * - 并发调用合流为一次底层收集；
 * - invalidate 后重新收集；
 * - ClawHub listInstalled 优先直读 lock 文件不 spawn CLI。
 */
jest.mock('../../../openclaw/gateway/clawhub', () => ({
	ClawHubService: jest.fn().mockImplementation(() => ({
		listInstalled: jest.fn(async () => {
			(calls.clawhub as number) += 1;
			return [{ slug: 'market-skill', version: '1.0.0', source: 'openclaw-managed', baseDir: '/x' }];
		}),
	})),
}));

const calls = { clawhub: 0, loadInstalled: 0 };

jest.mock('../../prompt/installedSkills', () => ({
	loadInstalledSkills: jest.fn(async () => {
		(calls.loadInstalled as number) += 1;
		return [
			{
				slug: 'local-skill',
				name: 'local-skill',
				description: 'local',
				enabled: true,
				source: 'managed' as const,
				checksum: '',
			},
		];
	}),
	loadEnabledInstalledSkills: jest.fn(async () => []),
}));

jest.mock('../../../nodeServer/store/ai/skillManager', () => ({
	SkillManagerStore: {
		getAllPreferences: jest.fn(async () => []),
		getInherit: jest.fn(async () => true),
		setInherit: jest.fn(async () => undefined),
		setPreference: jest.fn(async () => undefined),
	},
}));

jest.mock('../../../logger', () => ({
	aiLogger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../SkillService', () => ({
	SkillService: { syncBundledSkills: jest.fn() },
}));

import {
	getSkillManagerList,
	invalidateSkillManagerListCache,
} from '../SkillManagerService';


describe('getSkillManagerList 缓存与合流', () => {
	beforeEach(() => {
		calls.clawhub = 0;
		calls.loadInstalled = 0;
		invalidateSkillManagerListCache();
	});

	it('TTL 窗口内重复调用复用缓存（底层只收集一次）', async () => {
		await getSkillManagerList();
		await getSkillManagerList();
		await getSkillManagerList();
		expect(calls.loadInstalled).toBe(1);
		expect(calls.clawhub).toBe(1);
	});

	it('并发调用合流为一次底层收集', async () => {
		await Promise.all([getSkillManagerList(), getSkillManagerList(), getSkillManagerList()]);
		expect(calls.loadInstalled).toBe(1);
		expect(calls.clawhub).toBe(1);
	});

	it('invalidate 后重新收集，列表含文件系统与 ClawHub 并集', async () => {
		const first = await getSkillManagerList();
		// info managed/bundled 源归 bundledSkills 分区；断言并集包含即可
		const firstSlugs = [...first.bundledSkills, ...first.customSkills].map((s) => s.slug);
		expect(firstSlugs).toContain('local-skill');
		expect(firstSlugs).toContain('market-skill');
		invalidateSkillManagerListCache();
		await getSkillManagerList();
		expect(calls.loadInstalled).toBe(2);
	});

	it('setSkillLocalEnabled 写入后失效缓存', async () => {
		await getSkillManagerList();
		expect(calls.loadInstalled).toBe(1);
		const { setSkillLocalEnabled } = await import('../SkillManagerService');
		await setSkillLocalEnabled('local-skill', false);
		await getSkillManagerList();
		expect(calls.loadInstalled).toBe(2);
	});
});

