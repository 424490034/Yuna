/**
 * @jest-environment node
 */
// info URL glob 单测：段匹配语义、宿主目录遍历与展开依赖编排（真实临时目录）
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	expandUrlGlobOperand,
	firstUrlGlobIndex,
	isUrlGlobSegment,
	matchUrlGlobSegments,
	walkHostGlobEntries,
} from '../urlShellGlobCore';
import { UrlFsError } from '../types';

describe('matchUrlGlobSegments：段匹配', () => {
	it('单段通配：* 与 ? 与字符类', () => {
		expect(matchUrlGlobSegments(['*.md'], ['a.md'])).toBe(true);
		expect(matchUrlGlobSegments(['*.md'], ['a.txt'])).toBe(false);
		expect(matchUrlGlobSegments(['a?.md'], ['ab.md'])).toBe(true);
		expect(matchUrlGlobSegments(['[ab].md'], ['b.md'])).toBe(true);
		expect(matchUrlGlobSegments(['[ab].md'], ['c.md'])).toBe(false);
	});

	it('** 跨零段与多段', () => {
		expect(matchUrlGlobSegments(['**', '*.md'], ['deep.md'])).toBe(true);
		expect(matchUrlGlobSegments(['**', '*.md'], ['a', 'b', 'deep.md'])).toBe(true);
		expect(matchUrlGlobSegments(['docs', '**'], ['docs'])).toBe(true);
		expect(matchUrlGlobSegments(['**', '*.md'], ['a.txt'])).toBe(false);
	});

	it('isUrlGlobSegment：含通配字符为真；key=value 段不参与', () => {
		expect(isUrlGlobSegment('*.md')).toBe(true);
		expect(isUrlGlobSegment('plain')).toBe(false);
		expect(isUrlGlobSegment('q?x=1')).toBe(false);
		expect(firstUrlGlobIndex(['a', '*.md'])).toBe(1);
		expect(firstUrlGlobIndex(['a', 'b'])).toBe(-1);
	});
});

describe('walkHostGlobEntries：宿主目录遍历', () => {
	let baseDir: string;

	beforeEach(async () => {
		baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'glob-walk-'));
		await fs.mkdir(path.join(baseDir, 'docs', 'nested'), { recursive: true });
		await fs.writeFile(path.join(baseDir, 'docs', 'a.md'), 'a', 'utf8');
		await fs.writeFile(path.join(baseDir, 'docs', 'b.md'), 'b', 'utf8');
		await fs.writeFile(path.join(baseDir, 'docs', 'nested', 'deep.md'), 'd', 'utf8');
		await fs.writeFile(path.join(baseDir, 'readme.txt'), 'r', 'utf8');
	});

	afterEach(async () => {
		await fs.rm(baseDir, { recursive: true, force: true });
	});

	it('收集匹配相对路径（文件与目录均含）', async () => {
		const matches = await walkHostGlobEntries(baseDir, ['**', '*.md']);
		expect(matches.sort()).toEqual(['docs/a.md', 'docs/b.md', 'docs/nested/deep.md']);
	});

	it('单段 * 不跨目录', async () => {
		const matches = await walkHostGlobEntries(baseDir, ['docs', '*']);
		expect(matches.sort()).toEqual(['docs/a.md', 'docs/b.md', 'docs/nested']);
	});

	it('目录不可读子树跳过不阻断', async () => {
		const matches = await walkHostGlobEntries(path.join(baseDir, 'missing'), ['*']);
		expect(matches).toEqual([]);
	});
});

describe('expandUrlGlobOperand：展开编排', () => {
	let tempDir: string;

	beforeEach(async () => {
		tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'glob-expand-'));
	});

	afterEach(async () => {
		await fs.rm(tempDir, { recursive: true, force: true });
	});

	it('hostBacked：基目录命中后走宿主遍历', async () => {
		const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'glob-host-'));
		await fs.writeFile(path.join(baseDir, 'x.md'), 'X', 'utf8');
		const results = await expandUrlGlobOperand(
			{
				hostBacked: true,
				locatePrefix: async (target) => (target.includes('missing') ? null : baseDir),
				enumerateLeaves: async () => null,
				materializeFile: async () => 'unused',
				materializeTree: async () => 'unused',
			},
			'skill://',
			['**', '*.md'],
		);
		expect(results).toEqual([path.join(baseDir, 'x.md')]);
		await fs.rm(baseDir, { recursive: true, force: true });
	});

	it('hostBacked 基目录缺失：抛 ENOENT 而非回落枚举', async () => {
		await expect(
			expandUrlGlobOperand(
				{
					hostBacked: true,
					locatePrefix: async () => null,
					enumerateLeaves: async () => null,
					materializeFile: async () => 'unused',
					materializeTree: async () => 'unused',
				},
				'skill://',
				['*.md'],
			),
		).rejects.toThrow(/No such directory/);
	});

	it('虚拟容器：叶子文件物化 + 匹配目录物化子树（浅树复用）', async () => {
		const written = new Map<string, string>();
		const results = await expandUrlGlobOperand(
			{
				hostBacked: false,
				locatePrefix: async () => null,
				enumerateLeaves: async () => [
					{ url: 'vmd://guide/step1.md', content: 'STEP1' },
					{ url: 'vmd://guide/step2.md', content: 'STEP2' },
				],
				materializeFile: async (url, content) => {
					const target = path.join(tempDir, `f-${written.size}`);
					await fs.writeFile(target, content, 'utf8');
					written.set(url, target);
					return target;
				},
				materializeTree: async (url) => {
					const target = path.join(tempDir, `d-${written.size}`);
					await fs.mkdir(target, { recursive: true });
					written.set(url, target);
					return target;
				},
			},
			'vmd://',
			['guide', '*.md'],
		);
		// info pattern guide/*.md 不匹配 guide 目录本身：只产出两份叶子文件
		expect(results).toHaveLength(2);
		expect([...written.keys()].sort()).toEqual(['vmd://guide/step1.md', 'vmd://guide/step2.md']);
		for (const target of written.values()) {
			expect(await fs.stat(target)).toBeTruthy();
		}
	});

	it('既无 locate 又无 enumerate：抛 ENOTSUP', async () => {
		await expect(
			expandUrlGlobOperand(
				{
					hostBacked: false,
					locatePrefix: async () => null,
					enumerateLeaves: async () => null,
					materializeFile: async () => 'unused',
					materializeTree: async () => 'unused',
				},
				'none://',
				['*.md'],
			),
		).rejects.toThrow(UrlFsError);
	});
});
