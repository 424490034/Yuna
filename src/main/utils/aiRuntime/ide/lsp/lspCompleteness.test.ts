/**
 * lspCompleteness — 位置完整性提示的单测。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
	locationsNotMentioning,
	missingOccurrencesNote,
	type CompletenessLocation,
} from './lspCompleteness';

/** 临时工作区 */
let tempDir: string | undefined;

/** 创建临时目录并写入若干文件 */
async function makeWorkspace(files: Record<string, string>): Promise<string> {
	tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-complete-'));
	for (const [rel, content] of Object.entries(files)) {
		const filePath = path.join(tempDir, rel);
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, content, 'utf8');
	}
	return tempDir;
}

/** 构造覆盖指定 0 起始行的位置 */
function location(filePath: string, startLine: number, endLine = startLine): CompletenessLocation {
	return { uri: pathToFileURL(filePath).toString(), startLine, endLine };
}

afterEach(async () => {
	if (tempDir) {
		await fs.rm(tempDir, { recursive: true, force: true });
		tempDir = undefined;
	}
});

describe('missingOccurrencesNote', () => {
	it('列出未被结果覆盖的整词出现', async () => {
		const root = await makeWorkspace({
			'a.ts': 'const target = 1;\nfunction target() {}\ntarget();\n',
			'b.js': 'target();\n',
		});
		const note = await missingOccurrencesNote({
			name: 'target',
			root,
			filePath: path.join(root, 'a.ts'),
			locations: [location(path.join(root, 'a.ts'), 0)],
			cwd: root,
		});
		expect(note).toContain('2 textual occurrence(s)');
		expect(note).toContain('a.ts:2');
		expect(note).toContain('a.ts:3');
	});

	it('全部出现都被覆盖时返回 undefined', async () => {
		const root = await makeWorkspace({ 'a.ts': 'target();\ntarget();\n' });
		const note = await missingOccurrencesNote({
			name: 'target',
			root,
			filePath: path.join(root, 'a.ts'),
			locations: [location(path.join(root, 'a.ts'), 0), location(path.join(root, 'a.ts'), 1)],
			cwd: root,
		});
		expect(note).toBeUndefined();
	});

	it('非标识符名称不做文本检查', async () => {
		const root = await makeWorkspace({ 'a.ts': 'foo bar;\n' });
		const note = await missingOccurrencesNote({
			name: 'foo bar',
			root,
			filePath: path.join(root, 'a.ts'),
			locations: [],
			cwd: root,
		});
		expect(note).toBeUndefined();
	});

	it('根目录不可读时降级为 undefined', async () => {
		const root = path.join(os.tmpdir(), 'missing-lsp-complete-root');
		const note = await missingOccurrencesNote({
			name: 'target',
			root,
			filePath: path.join(root, 'a.ts'),
			locations: [],
			cwd: root,
		});
		expect(note).toBeUndefined();
	});

	it('扫描达到上限时放弃提示（降级不误报）', async () => {
		const root = await makeWorkspace({ 'a.ts': 'target();\ntarget();\ntarget();\n' });
		const note = await missingOccurrencesNote({
			name: 'target',
			root,
			filePath: path.join(root, 'a.ts'),
			locations: [],
			cwd: root,
			options: { maxMatches: 1 },
		});
		expect(note).toBeUndefined();
	});

	it('重复检查同一文件命中行缓存，不重复全文读取', async () => {
		const root = await makeWorkspace({ 'a.ts': 'const target = 1;\ntarget();\n' });
		const spy = jest.spyOn(fs, 'readFile');
		try {
			const input = {
				name: 'target',
				root,
				filePath: path.join(root, 'a.ts'),
				locations: [location(path.join(root, 'a.ts'), 0)],
				cwd: root,
			};
			await missingOccurrencesNote(input);
			const readsAfterFirst = spy.mock.calls.length;
			await missingOccurrencesNote(input);
			expect(spy.mock.calls.length).toBe(readsAfterFirst);
		} finally {
			spy.mockRestore();
		}
	});

	it('文件内容变化后行缓存失效并重新读取', async () => {
		const root = await makeWorkspace({ 'a.ts': 'target();\n' });
		const input = {
			name: 'target',
			root,
			filePath: path.join(root, 'a.ts'),
			locations: [],
			cwd: root,
		};
		expect(await missingOccurrencesNote(input)).toContain('a.ts:1');
		await fs.writeFile(path.join(root, 'a.ts'), 'other();\n', 'utf8');
		expect(await missingOccurrencesNote(input)).toBeUndefined();
	});
});

describe('locationsNotMentioning', () => {
	it('位置所在行不含符号名时返回该位置', async () => {
		const root = await makeWorkspace({ 'a.ts': 'const target = 1;\nconst other = 2;\n' });
		const filePath = path.join(root, 'a.ts');
		const misses = await locationsNotMentioning(
			[location(filePath, 0), location(filePath, 1)],
			'target'
		);
		expect(misses).toHaveLength(1);
		expect(misses[0]?.startLine).toBe(1);
	});

	it('文件不可读时跳过该位置（降级）', async () => {
		const missing = path.join(os.tmpdir(), 'missing-lsp-location.ts');
		const misses = await locationsNotMentioning([location(missing, 0)], 'target');
		expect(misses).toEqual([]);
	});

	it('非标识符名称不做行检查', async () => {
		const root = await makeWorkspace({ 'a.ts': 'foo bar;\n' });
		const misses = await locationsNotMentioning([location(path.join(root, 'a.ts'), 0)], 'foo bar');
		expect(misses).toEqual([]);
	});
});
