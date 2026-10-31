/**
 * @jest-environment node
 */
// info 波次2 E2：同名不同根技能的碰撞命名空间分配与 skill://<ns>/<name> 可寻址
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeUrlRouter } from '../ideUrlRouterCore';
import { IdeSkillUrlHandler, setProcessSkills } from '../ideSkillUrlCore';
import { assignSkillNamespaces } from '../ideSkillRediscovery';
import { executeInternalUrlRead } from '../ideUrlDispatch';
import type { UrlSkillMeta } from '../ideUrlRouterTypes';

/** 构造一个同名技能（不同来源根），返回元数据与正文 */
async function makeSkill(sourceRoot: string, owner: string): Promise<{ meta: UrlSkillMeta; body: string }> {
	const baseDir = path.join(sourceRoot, owner, 'skills', 'demo');
	await fs.mkdir(baseDir, { recursive: true });
	const body = `# ${owner} demo body`;
	await fs.writeFile(path.join(baseDir, 'SKILL.md'), body, 'utf8');
	const normalized = baseDir.replace(/\\/g, '/');
	return { meta: { name: 'demo', filePath: `${normalized}/SKILL.md`, baseDir: normalized }, body };
}

describe('技能碰撞命名空间（assignSkillNamespaces + skill:// 寻址）', () => {
	let sourceRoot = '';

	beforeEach(async () => {
		sourceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-w2-ns-'));
		IdeUrlRouter.resetForTests();
		IdeUrlRouter.instance().register(new IdeSkillUrlHandler());
	});

	afterEach(async () => {
		setProcessSkills([]);
		IdeUrlRouter.resetForTests();
		await fs.rm(sourceRoot, { recursive: true, force: true });
	});

	it('同名不同根技能改写为 <ns>/<name> 且两侧都可经 skill:// 寻址', async () => {
		const first = await makeSkill(sourceRoot, 'owner-a');
		const second = await makeSkill(sourceRoot, 'owner-b');
		const namespaced = assignSkillNamespaces([first.meta, second.meta]);
		expect(namespaced.map((skill) => skill.name).sort()).toEqual(['owner-a/demo', 'owner-b/demo']);
		setProcessSkills(namespaced);
		const firstRead = await executeInternalUrlRead('skill://owner-a/demo', {});
		const secondRead = await executeInternalUrlRead('skill://owner-b/demo', {});
		expect(firstRead).toContain(first.body);
		expect(secondRead).toContain(second.body);
		expect(firstRead).not.toContain(second.body);
		expect(secondRead).not.toContain(first.body);
	});

	it('无碰撞的技能保持原名（命名空间只在碰撞时分配）', async () => {
		const solo = await makeSkill(sourceRoot, 'solo-root');
		const namespaced = assignSkillNamespaces([solo.meta]);
		expect(namespaced.map((skill) => skill.name)).toEqual(['demo']);
		setProcessSkills(namespaced);
		const read = await executeInternalUrlRead('skill://demo', {});
		expect(read).toContain(solo.body);
	});
});
