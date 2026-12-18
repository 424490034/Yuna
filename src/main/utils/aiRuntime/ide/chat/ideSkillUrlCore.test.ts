import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	IdeSkillUrlHandler,
	setProcessSkills,
	setSkillMcpReader,
	setSkillReadUsageHook,
} from './ideSkillUrlCore';
import { setSkillRediscoveryHook } from './ideSkillRediscovery';
import { McpResourceNotFoundError } from './ideMcpUrlCore';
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

	it('SKILL.md 读取打点：read 成功回调使用钩子；资源/未命中不打点', async () => {
		const { root, skills } = await makeSkillRoot();
		const hits: string[] = [];
		try {
			setProcessSkills(skills);
			setSkillReadUsageHook((skill) => {
				hits.push(skill.name);
			});
			// info 正文读取打点（locate+read 全通）
			await handler.resolve(parseInternalUrl('skill://alpha'));
			expect(hits).toEqual(['alpha']);
			// info 带路径资源不计数（正文使用统计口径）
			await handler.resolve(parseInternalUrl('skill://alpha/ref.md'));
			expect(hits).toEqual(['alpha']);
			// info 读取失败（未知名）不打点
			await expect(handler.resolve(parseInternalUrl('skill://nope'))).rejects.toThrow();
			expect(hits).toEqual(['alpha']);
		} finally {
			setSkillReadUsageHook(undefined);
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

	it('内联正文技能：裸 skill:// 可读、子路径明确不可用、locate 无磁盘落点且读取打点', async () => {
		const hits: string[] = [];
		try {
			setProcessSkills([
				{
					name: 'computer-use',
					description: '操作规范',
					inlineContent: '# computer-use 规则正文',
				},
			]);
			setSkillReadUsageHook((skill) => {
				hits.push(skill.name);
			});
			const body = await handler.resolve(parseInternalUrl('skill://computer-use'));
			expect(body.content).toBe('# computer-use 规则正文');
			expect(body.contentType).toBe('text/markdown');
			expect(hits).toEqual(['computer-use']);
			await expect(handler.resolve(parseInternalUrl('skill://computer-use/ref.md'))).rejects.toThrow(
				/unavailable for inline skill/,
			);
			expect(await handler.locate(parseInternalUrl('skill://computer-use'))).toBeNull();
			expect(await handler.complete()).toEqual([
				{ value: 'computer-use', description: '操作规范' },
			]);
		} finally {
			setSkillReadUsageHook(undefined);
			setProcessSkills([]);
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

	it('locate create：缺失目标返回可创建路径（绝不创建文件）；创建后可读', async () => {
		const { root, skills } = await makeSkillRoot();
		try {
			setProcessSkills(skills);
			const target = await handler.locate(parseInternalUrl('skill://alpha/new-note.md'), undefined, {
				create: true,
			});
			const alphaBaseDir = skills[0]?.baseDir ?? '';
			expect(alphaBaseDir).not.toBe('');
			expect(target).toBe(path.join(alphaBaseDir, 'new-note.md'));
			await expect(fs.stat(target!)).rejects.toThrow();
		} finally {
			setProcessSkills([]);
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});

describe('skill:// 陈旧检测与重发现全链路', () => {
	const handler = new IdeSkillUrlHandler();

	afterEach(() => {
		setProcessSkills([]);
		setSkillRediscoveryHook(undefined);
		setSkillMcpReader(undefined);
	});

	/** 建两代技能目录（旧目录可整体删除模拟升级替换） */
	async function makeGenerations(): Promise<{
		v1Dir: string;
		v2Dir: string;
		v1: UrlSkillMeta;
		v2: UrlSkillMeta;
		cleanup: () => Promise<void>;
	}> {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-gen-'));
		const v1Dir = path.join(root, 'v1', 'alpha');
		const v2Dir = path.join(root, 'v2', 'alpha');
		await fs.mkdir(v1Dir, { recursive: true });
		await fs.mkdir(v2Dir, { recursive: true });
		await fs.writeFile(path.join(v1Dir, 'SKILL.md'), '# v1 正文\n', 'utf8');
		await fs.writeFile(path.join(v2Dir, 'SKILL.md'), '# v2 正文\n', 'utf8');
		const make = (dir: string): UrlSkillMeta => ({
			name: 'alpha',
			filePath: path.join(dir, 'SKILL.md'),
			baseDir: dir,
		});
		return {
			v1Dir,
			v2Dir,
			v1: make(v1Dir),
			v2: make(v2Dir),
			cleanup: () => fs.rm(root, { recursive: true, force: true }),
		};
	}

	it('上下文清单陈旧（文件缺失）：从进程快照替身顶替读取', async () => {
		const gen = await makeGenerations();
		try {
			// info 旧目录整体删除（插件升级替换竞态），快照已持有新路径
			await fs.rm(gen.v1Dir, { recursive: true, force: true });
			setProcessSkills([gen.v2]);
			const body = await handler.resolve(parseInternalUrl('skill://alpha'), {
				skills: [gen.v1],
			});
			expect(body.content).toContain('v2 正文');
		} finally {
			await gen.cleanup();
		}
	});

	it('可重同步宿主：旧文件仍在但快照已改址 → 判陈旧并走替身', async () => {
		const gen = await makeGenerations();
		try {
			setSkillRediscoveryHook(async () => [gen.v2]);
			setProcessSkills([gen.v2]);
			const body = await handler.resolve(parseInternalUrl('skill://alpha'), {
				skills: [gen.v1],
			});
			expect(body.content).toContain('v2 正文');
		} finally {
			await gen.cleanup();
		}
	});

	it('固定清单语义（无重同步回调）：旧文件仍可读不判陈旧', async () => {
		const gen = await makeGenerations();
		try {
			setProcessSkills([gen.v2]);
			const body = await handler.resolve(parseInternalUrl('skill://alpha'), {
				skills: [gen.v1],
			});
			expect(body.content).toContain('v1 正文');
		} finally {
			await gen.cleanup();
		}
	});

	it('重发现回调：宿主与上下文均陈旧时经回调重同步顶替', async () => {
		const gen = await makeGenerations();
		try {
			await fs.rm(gen.v1Dir, { recursive: true, force: true });
			// info 进程快照同样陈旧（仍指旧路径）；回调重跑发现后给出新路径
			setProcessSkills([gen.v1]);
			setSkillRediscoveryHook(async () => [gen.v2]);
			const body = await handler.resolve(parseInternalUrl('skill://alpha'), {
				skills: [gen.v1],
			});
			expect(body.content).toContain('v2 正文');
		} finally {
			await gen.cleanup();
		}
	});

	it('重发现丢弃技能（无替身）：抛普通 Unknown skill（不进 MCP 兜底、不附可用清单）', async () => {
		const gen = await makeGenerations();
		try {
			await fs.rm(gen.v1Dir, { recursive: true, force: true });
			setProcessSkills([gen.v1]);
			// info 重同步后的新清单已不含该技能（升级将其丢弃）
			setSkillRediscoveryHook(async () => []);
			// info 即便 MCP 读取器可用且能命中，重发现丢弃的诊断也不得被 MCP 冒名
			setSkillMcpReader(async (url) => ({
				url: url.href,
				content: '不应到达',
				contentType: 'text/plain' as const,
			}));
			await expect(handler.resolve(parseInternalUrl('skill://alpha'), { skills: [gen.v1] })).rejects.toThrow(
				/^Unknown skill: alpha$/,
			);
		} finally {
			await gen.cleanup();
		}
	});
});

describe('skill:// containSkillPaths 选项（本地技能根包裹）', () => {
	const handler = new IdeSkillUrlHandler();

	afterEach(() => {
		setProcessSkills([]);
	});

	/** 探测当前环境是否具备文件 symlink 创建权限（Windows 无特权模式 EPERM） */
	async function canSymlinkFile(dir: string): Promise<boolean> {
		const probeTarget = path.join(dir, 'symlink-probe-target.txt');
		const probe = path.join(dir, 'symlink-probe-file');
		try {
			await fs.symlink(probeTarget, probe, 'file');
			await fs.rm(probe, { force: true });
			return true;
		} catch {
			return false;
		}
	}

	it('containSkillPaths=true：本地技能包外 symlink 逃逸拒绝；缺省放行读取', async () => {
		const skillRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-contain-'));
		const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-outside-'));
		try {
			const skillDir = path.join(skillRoot, 'alpha');
			await fs.mkdir(skillDir, { recursive: true });
			await fs.writeFile(path.join(skillDir, 'SKILL.md'), '# alpha\n', 'utf8');
			await fs.writeFile(path.join(outside, 'secret.md'), '# 包外机密\n', 'utf8');
			const linked = await canSymlinkFile(skillDir);
			if (!linked) return;
			await fs.symlink(path.join(outside, 'secret.md'), path.join(skillDir, 'escape.md'), 'file');
			const skills: UrlSkillMeta[] = [
				{ name: 'alpha', filePath: path.join(skillDir, 'SKILL.md'), baseDir: skillDir },
			];
			setProcessSkills(skills);
			// info 缺省（无 contain）：本地技能不强制包裹
			const read = await handler.resolve(parseInternalUrl('skill://alpha/escape.md'));
			expect(read.content).toContain('包外机密');
			// info containSkillPaths 开启：真实路径逃出技能根即拒绝
			await expect(
				handler.locate(parseInternalUrl('skill://alpha/escape.md'), { containSkillPaths: true, skills }),
			).rejects.toThrow(/escapes/i);
		} finally {
			await fs.rm(skillRoot, { recursive: true, force: true });
			await fs.rm(outside, { recursive: true, force: true });
		}
	});
});

describe('skill:// MCP 兜底的类型化诊断区分', () => {
	const handler = new IdeSkillUrlHandler();

	afterEach(() => {
		setProcessSkills([]);
		setSkillMcpReader(undefined);
	});

	it('读取器抛 McpResourceNotFoundError：维持原 Unknown skill 诊断', async () => {
		setProcessSkills([]);
		setSkillMcpReader(async () => {
			throw new McpResourceNotFoundError('No MCP server has resource "skill://ghost"');
		});
		await expect(handler.resolve(parseInternalUrl('skill://ghost'))).rejects.toThrow(/Unknown skill: ghost/);
	});

	it('读取器抛传输错误：Unknown skill 判定之外外露真实故障原因（可辨 server 挂了）', async () => {
		setProcessSkills([]);
		setSkillMcpReader(async () => {
			throw new Error('transport down');
		});
		// info 两条诊断并列：既保留「名字未命中」判定，也标注兜底传输故障
		await expect(handler.resolve(parseInternalUrl('skill://ghost'))).rejects.toThrow(
			/Unknown skill: ghost[\s\S]*transport down/,
		);
	});
});
