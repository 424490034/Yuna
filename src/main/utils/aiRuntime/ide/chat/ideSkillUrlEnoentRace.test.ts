/**
 * skill:// 定位后读取前被移除（ENOENT 竞态）的重定位链路：
 * 插件升级发布新版本并删除旧目录发生在 stat 与 readFile 之间时，
 * resolve 必须重定位一次（此时旧技能已判陈旧，经替身找到新路径）后重读。
 * node:fs/promises 命名空间不可 spy，故以模块级 mock 注入一次性 ENOENT。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

/** 读取计数与首次失败开关（mock 闭包状态） */
let readFileCalls = 0;

jest.mock('node:fs/promises', () => {
	const actual = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
	return {
		...actual,
		readFile: async (...args: Parameters<typeof actual.readFile>) => {
			readFileCalls += 1;
			if (readFileCalls === 1) {
				const error = new Error('ENOENT: no such file, read') as NodeJS.ErrnoException;
				error.code = 'ENOENT';
				throw error;
			}
			return actual.readFile(...args);
		},
	};
});

// info mock 生效后再引 handler（模块内 fs 绑定到 mock 后的命名空间）
import { IdeSkillUrlHandler, setProcessSkills } from './ideSkillUrlCore';
import type { UrlSkillMeta } from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';

describe('skill:// 读取 ENOENT 竞态重定位', () => {
	const handler = new IdeSkillUrlHandler();

	afterEach(() => {
		setProcessSkills([]);
	});

	it('首次 readFile ENOENT：重定位一次后重读成功', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-enoent-'));
		try {
			const skillDir = path.join(root, 'alpha');
			await fs.mkdir(skillDir, { recursive: true });
			await fs.writeFile(path.join(skillDir, 'SKILL.md'), '# alpha 技能正文\n', 'utf8');
			const skills: UrlSkillMeta[] = [
				{ name: 'alpha', filePath: path.join(skillDir, 'SKILL.md'), baseDir: skillDir },
			];
			setProcessSkills(skills);
			readFileCalls = 0;
			const body = await handler.resolve(parseInternalUrl('skill://alpha'));
			expect(readFileCalls).toBe(2);
			expect(body.content).toContain('alpha 技能正文');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
