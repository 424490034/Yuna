import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeSkillUrlHandler, setProcessSkills, setSkillMcpReader } from './ideSkillUrlCore';
import type { UrlSkillMeta } from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';

/** 创建临时技能目录（SKILL.md + 资源文件 + 第二技能） */
async function makeSkillRoot(): Promise<{ root: string; skills: UrlSkillMeta[] }> {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-'));
	const alphaDir = path.join(root, 'alpha');
	await fs.mkdir(alphaDir, { recursive: true });
	await fs.writeFile(path.join(alphaDir, 'SKILL.md'), '# alpha 技能正文\n', 'utf8');
	await fs.writeFile(path.join(alphaDir, 'ref.md'), '# alpha 参考\n', 'utf8');
	const betaDir = path.join(root, 'ns', 'beta');
	await fs.mkdir(betaDir, { recursive: true });
	await fs.writeFile(path.join(betaDir, 'SKILL.md'), '# beta 技能正文\n', 'utf8');
	return {
		root,
		skills: [
			{ name: 'alpha', description: 'alpha', filePath: path.join(alphaDir, 'SKILL.md'), baseDir: alphaDir },
			{ name: 'ns/beta', description: 'beta', filePath: path.join(betaDir, 'SKILL.md'), baseDir: betaDir },
		],
	};
}

describe('skill:// handler', () => {
	const handler = new IdeSkillUrlHandler();

	it('spec：file backing + unbounded', () => {
		expect(handler.spec.backing).toBe('file');
		expect(handler.spec.unbounded).toBe(true);
	});

	it('读 SKILL.md 正文；读相对路径资源；命名空间技能', async () => {
		const { root, skills } = await makeSkillRoot();
		try {
			setProcessSkills(skills);
			const body = await handler.resolve(parseInternalUrl('skill://alpha'));
			expect(body.content).toContain('alpha 技能正文');
			expect(body.unbounded).toBeUndefined();
			const ref = await handler.resolve(parseInternalUrl('skill://alpha/ref.md'));
			expect(ref.content).toContain('alpha 参考');
			expect(ref.contentType).toBe('text/markdown');
			const beta = await handler.resolve(parseInternalUrl('skill://ns/beta'));
			expect(beta.content).toContain('beta 技能正文');
			void root;
		} finally {
			setProcessSkills([]);
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('未知技能报错列可用清单；相对路径遍历拒绝', async () => {
		const { root, skills } = await makeSkillRoot();
		try {
			setProcessSkills(skills);
			setSkillMcpReader(undefined);
			await expect(handler.resolve(parseInternalUrl('skill://nope'))).rejects.toThrow(/Unknown skill: nope/);
			await expect(handler.resolve(parseInternalUrl('skill://alpha/../../etc'))).rejects.toThrow(
				/Path traversal|escapes/,
			);
		} finally {
			setProcessSkills([]);
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('未知名 MCP 兜底：命中返回资源（unbounded 关闭）；未命中保持原诊断', async () => {
		const { root, skills } = await makeSkillRoot();
		try {
			setProcessSkills(skills);
			setSkillMcpReader(async (url) => ({
				url: url.href,
				content: 'MCP 广播的技能资源',
				contentType: 'text/plain' as const,
			}));
		 const mcpHit = await handler.resolve(parseInternalUrl('skill://remote-skill'));
			expect(mcpHit.content).toBe('MCP 广播的技能资源');
			expect(mcpHit.unbounded).toBe(false);
			setSkillMcpReader(async () => undefined);
			await expect(handler.resolve(parseInternalUrl('skill://nope'))).rejects.toThrow(/Unknown skill: nope/);
		} finally {
			setProcessSkills([]);
			setSkillMcpReader(undefined);
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('locate：SKILL.md 路径与目录形态；缺失返回 null', async () => {
		const { root, skills } = await makeSkillRoot();
		try {
			setProcessSkills(skills);
			const file = await handler.locate(parseInternalUrl('skill://alpha'));
			expect(file).toContain('SKILL.md');
			const dir = await handler.locate(parseInternalUrl('skill://alpha'), undefined, { directory: true });
			expect(dir).toBe(skills[0].baseDir);
			expect(await handler.locate(parseInternalUrl('skill://alpha/missing.md'))).toBeNull();
		} finally {
			setProcessSkills([]);
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
