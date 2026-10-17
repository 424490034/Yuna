import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeSkillUrlHandler } from './ideSkillUrlCore';
import { syncProcessSkills } from './ideXdevRuntimeCore';
import { parseInternalUrl } from './ideUrlParseCore';

/** 建插件包目录（含技能 + 包外逃逸目标） */
async function makePlugin(): Promise<{ root: string; outside: string; cleanup: () => Promise<void> }> {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-'));
	const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-outside-'));
	const skillDir = path.join(root, 'skills', 'alpha');
	await fs.mkdir(skillDir, { recursive: true });
	await fs.writeFile(path.join(skillDir, 'SKILL.md'), '# 插件技能 alpha\n', 'utf8');
	// info 包内合法资源 + 包外逃逸目标
	await fs.writeFile(path.join(skillDir, 'note.md'), '# 包内笔记\n', 'utf8');
	await fs.writeFile(path.join(outside, 'secret.md'), '# 包外机密\n', 'utf8');
	return {
		root,
		outside,
		cleanup: async () => {
			await fs.rm(root, { recursive: true, force: true });
			await fs.rm(outside, { recursive: true, force: true });
		},
	};
}

describe('插件技能 containRoot 包裹校验', () => {
	const handler = new IdeSkillUrlHandler();

	it('syncProcessSkills：插件技能带 containRoot（插件包根）', async () => {
		const { root, cleanup } = await makePlugin();
		try {
			const metas = syncProcessSkills([
				{
					slug: 'alpha',
					name: 'alpha',
					description: '插件技能',
					skillBaseDirAbs: path.join(root, 'skills', 'alpha'),
					pluginRootAbs: root,
				},
			]);
			expect(metas[0]?.baseDir).toBe(path.join(root, 'skills', 'alpha').replace(/\\/g, '/'));
			expect(metas[0]?.containRoot).toBe(root.replace(/\\/g, '/'));
		} finally {
			await cleanup();
		}
	});

	it('包内技能正文与相对资源正常读取', async () => {
		const { root, cleanup } = await makePlugin();
		try {
			syncProcessSkills([
				{ slug: 'alpha', name: 'alpha', skillBaseDirAbs: path.join(root, 'skills', 'alpha'), pluginRootAbs: root },
			]);
			const body = await handler.resolve(parseInternalUrl('skill://alpha'));
			expect(body.content).toContain('插件技能 alpha');
			const note = await handler.resolve(parseInternalUrl('skill://alpha/note.md'));
			expect(note.content).toContain('包内笔记');
		} finally {
			await cleanup();
		}
	});

	it('包外 symlink 逃逸拒绝（containRoot 校验）', async () => {
		const { root, outside, cleanup } = await makePlugin();
		try {
			const skillDir = path.join(root, 'skills', 'alpha');
			const link = path.join(skillDir, 'escape.md');
			// info 无 symlink 权限环境跳过（Windows 普通权限）
			let linked = false;
			try {
				await fs.symlink(path.join(outside, 'secret.md'), link, 'file');
				linked = true;
			} catch {
				// 权限不足：跳过
			}
			syncProcessSkills([
				{ slug: 'alpha', name: 'alpha', skillBaseDirAbs: skillDir, pluginRootAbs: root },
			]);
			if (linked) {
				await expect(handler.resolve(parseInternalUrl('skill://alpha/escape.md'))).rejects.toThrow(/escapes|containment/i);
			}
		} finally {
			await cleanup();
		}
	});
});