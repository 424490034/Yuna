import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	findStaleSkillStandIn,
	isMissingFile,
	isSkillSuperseded,
	rediscoverSkills,
	setSkillRediscoveryHook,
} from './ideSkillRediscovery';
import type { UrlSkillMeta } from './ideUrlRouterTypes';

/** 构造技能元数据 */
function makeSkill(overrides: Partial<UrlSkillMeta> & { name: string; filePath: string }): UrlSkillMeta {
	return { baseDir: path.dirname(overrides.filePath), ...overrides };
}

describe('ideSkillRediscovery：替身查找', () => {
	afterEach(() => {
		setSkillRediscoveryHook(undefined);
	});

	it('findStaleSkillStandIn：同名本地技能顶替（均无包裹根）', () => {
		const stale = makeSkill({ name: 'alpha', filePath: 'D:/old/alpha/SKILL.md' });
		const fresh = makeSkill({ name: 'alpha', filePath: 'D:/new/alpha/SKILL.md' });
		expect(findStaleSkillStandIn(stale, [fresh])).toBe(fresh);
	});

	it('findStaleSkillStandIn：本地技能不被插件技能顶替（归属隔离）', () => {
		const stale = makeSkill({ name: 'alpha', filePath: 'D:/local/alpha/SKILL.md' });
		const pluginSkill = makeSkill({
			name: 'alpha',
			filePath: 'D:/pkg/skills/alpha/SKILL.md',
			containRoot: 'D:/pkg',
		});
		expect(findStaleSkillStandIn(stale, [pluginSkill])).toBeUndefined();
	});

	it('findStaleSkillStandIn：同包同相对路径顶替（碰撞改名场景）', () => {
		const stale = makeSkill({
			name: 'old-name',
			filePath: 'D:/pkg/skills/alpha/SKILL.md',
			containRoot: 'D:/pkg',
		});
		const renamed = makeSkill({
			name: 'new-name',
			filePath: 'D:/pkg/skills/alpha/SKILL.md',
			containRoot: 'D:/pkg',
		});
		expect(findStaleSkillStandIn(stale, [renamed])).toBe(renamed);
	});

	it('findStaleSkillStandIn：包路径升级换目录时按同名插件技能近似顶替', () => {
		const stale = makeSkill({
			name: 'ns/alpha',
			filePath: 'D:/cache/v1/skills/alpha/SKILL.md',
			containRoot: 'D:/cache/v1',
		});
		const upgraded = makeSkill({
			name: 'ns/alpha',
			filePath: 'D:/cache/v2/skills/alpha/SKILL.md',
			containRoot: 'D:/cache/v2',
		});
		expect(findStaleSkillStandIn(stale, [upgraded])).toBe(upgraded);
	});

	it('findStaleSkillStandIn：同包同名优先于换目录同名', () => {
		const stale = makeSkill({
			name: 'alpha',
			filePath: 'D:/pkg/skills/alpha/SKILL.md',
			containRoot: 'D:/pkg',
		});
		const sameRoot = makeSkill({ name: 'alpha', filePath: 'D:/pkg/new/alpha/SKILL.md', containRoot: 'D:/pkg' });
		const relocated = makeSkill({
			name: 'alpha',
			filePath: 'D:/pkg2/alpha/SKILL.md',
			containRoot: 'D:/pkg2',
		});
		expect(findStaleSkillStandIn(stale, [relocated, sameRoot])).toBe(sameRoot);
	});

	it('findStaleSkillStandIn：插件技能不被本地同名技能顶替', () => {
		const stale = makeSkill({
			name: 'alpha',
			filePath: 'D:/pkg/skills/alpha/SKILL.md',
			containRoot: 'D:/pkg',
		});
		const local = makeSkill({ name: 'alpha', filePath: 'D:/local/alpha/SKILL.md' });
		expect(findStaleSkillStandIn(stale, [local])).toBeUndefined();
	});
});

describe('ideSkillRediscovery：陈旧判定与重发现', () => {
	afterEach(() => {
		setSkillRediscoveryHook(undefined);
	});

	it('isMissingFile：仅 ENOENT 判缺（文件存在 false）', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-stale-'));
		try {
			const file = path.join(dir, 'SKILL.md');
			await fs.writeFile(file, 'x', 'utf8');
			expect(await isMissingFile(file)).toBe(false);
			expect(await isMissingFile(path.join(dir, 'missing.md'))).toBe(true);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it('isSkillSuperseded：无重同步回调恒 false（固定清单语义）', () => {
		const skill = makeSkill({ name: 'alpha', filePath: 'D:/old/SKILL.md' });
		const host = { skills: [makeSkill({ name: 'alpha', filePath: 'D:/new/SKILL.md' })] };
		expect(isSkillSuperseded(skill, host)).toBe(false);
	});

	it('isSkillSuperseded：可重同步宿主持有清单指向别处时 true；同 filePath false', () => {
		const oldSkill = makeSkill({ name: 'alpha', filePath: 'D:/old/SKILL.md' });
		const newSkill = makeSkill({ name: 'alpha', filePath: 'D:/new/SKILL.md' });
		const host = { skills: [newSkill], refreshSkills: async () => [newSkill] };
		expect(isSkillSuperseded(oldSkill, host)).toBe(true);
		expect(isSkillSuperseded(newSkill, host)).toBe(false);
	});

	it('内联技能：同正文不判取代，正文更新判取代', () => {
		const inline = { name: 'computer-use', inlineContent: 'v1' };
		const same = { name: 'computer-use', inlineContent: 'v1' };
		const updated = { name: 'computer-use', inlineContent: 'v2' };
		const host = {
			skills: [same],
			refreshSkills: async () => [same],
		};
		expect(isSkillSuperseded(inline, host)).toBe(false);
		expect(isSkillSuperseded(inline, { ...host, skills: [updated] })).toBe(true);
	});

	it('rediscoverSkills：缺省返回宿主清单；注入回调时返回新鲜清单', async () => {
		const held = [makeSkill({ name: 'alpha', filePath: 'D:/old/SKILL.md' })];
		const fresh = [makeSkill({ name: 'alpha', filePath: 'D:/new/SKILL.md' })];
		expect(await rediscoverSkills({ skills: held })).toBe(held);
		expect(await rediscoverSkills({ skills: held, refreshSkills: async () => fresh })).toBe(fresh);
	});
});
