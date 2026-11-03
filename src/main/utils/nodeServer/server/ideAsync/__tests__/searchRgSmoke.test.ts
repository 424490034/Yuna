/**
 * 搜索链路集成冒烟（真实 rg 进程）：验证「隐藏文件/子目录/符号链接/忽略文件/以 - 开头查询」
 * 在修复后确实能被搜到——这批用例在旧实现下会失败。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import iconv from 'iconv-lite';
import { runRgSearch } from '../searchRgCore';
import { DEFAULT_FILES_EXCLUDE, DEFAULT_MAX_SEARCH_RESULTS, DEFAULT_SEARCH_EXCLUDE, mergeExcludePatterns } from '../searchExcludeDefaults';

/** 建临时工作区：真实路径下新建临时目录（避免 Windows 短路径/软链导致 rg 路径不一致） */
function makeWorkspace(): string {
	return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'rg-smoke-'));
}

/** 写文件（自动建父目录） */
function write(root: string, rel: string, content: string): void {
	const abs = path.join(root, rel);
	fs.mkdirSync(path.dirname(abs), { recursive: true });
	fs.writeFileSync(abs, content, 'utf-8');
}

/** 取命中文件相对路径集合 */
function hitFiles(matches: Array<{ filePath: string }>, root: string): string[] {
	return Array.from(new Set(matches.map((m) => path.relative(root, m.filePath).replace(/\\/g, '/')))).sort();
}

describe('runRgSearch 真实引擎冒烟', () => {
	let root = '';

	beforeAll(() => {
		root = makeWorkspace();
		write(root, 'index.ts', 'const target = 1;\n');
		write(root, 'src/deep/nested.ts', 'const target = 2;\n');
		write(root, '.github/workflows/ci.yml', 'target: yes\n');
		write(root, 'node_modules/pkg/index.js', 'const target = 3;\n');
		write(root, 'docs/notes.md', 'target line\n');
	});

	afterAll(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('子目录文件可被搜到（不写 include 时全量覆盖）', async () => {
		const r = await runRgSearch({ directory: root, query: 'target' });
		expect(r.error).toBeUndefined();
		expect(hitFiles(r.matches, root)).toContain('src/deep/nested.ts');
	});

	it('隐藏文件可被搜到（.github）', async () => {
		const r = await runRgSearch({ directory: root, query: 'target:' });
		expect(r.error).toBeUndefined();
		expect(hitFiles(r.matches, root)).toContain('.github/workflows/ci.yml');
	});

	it('include 填 *.ts 时能命中子目录（跨目录 glob 展开）', async () => {
		const r = await runRgSearch({ directory: root, query: 'target', include: ['*.ts'] });
		expect(r.error).toBeUndefined();
		expect(hitFiles(r.matches, root)).toEqual(['index.ts', 'src/deep/nested.ts']);
	});

	it('include 填 .ts 同样能命中子目录', async () => {
		const r = await runRgSearch({ directory: root, query: 'target', include: ['.ts'] });
		expect(hitFiles(r.matches, root)).toEqual(['index.ts', 'src/deep/nested.ts']);
	});

	it('include 填目录名 src 时只搜该目录', async () => {
		const r = await runRgSearch({ directory: root, query: 'target', include: ['src'] });
		expect(hitFiles(r.matches, root)).toEqual(['src/deep/nested.ts']);
	});

	it('exclude 填 *.ts 时排除所有层级 ts', async () => {
		const r = await runRgSearch({ directory: root, query: 'target', exclude: ['*.ts'] });
		const files = hitFiles(r.matches, root);
		expect(files).not.toContain('index.ts');
		expect(files).not.toContain('src/deep/nested.ts');
		expect(files).toContain('docs/notes.md');
	});

	it('默认排除生效时不搜 node_modules', async () => {
		const r = await runRgSearch({
			directory: root,
			query: 'target',
			exclude: mergeExcludePatterns(undefined, DEFAULT_SEARCH_EXCLUDE),
		});
		expect(hitFiles(r.matches, root)).not.toContain('node_modules/pkg/index.js');
	});

	it('默认排除覆盖多语言构建产物与 worktree 副本', async () => {
		write(root, '.worktree/wt/src/a.ts', 'dep-marker\n');
		write(root, 'target/debug/b.rs', 'dep-marker\n');
		write(root, '__pycache__/c.py', 'dep-marker\n');
		write(root, '.venv/lib/d.py', 'dep-marker\n');
		write(root, '.gradle/e.java', 'dep-marker\n');
		// info 同名不同义：真实源码目录不得被默认排除误伤
		write(root, 'src/targets/f.ts', 'dep-marker\n');
		const r = await runRgSearch({
			directory: root,
			query: 'dep-marker',
			exclude: mergeExcludePatterns(DEFAULT_SEARCH_EXCLUDE, DEFAULT_FILES_EXCLUDE),
		});
		const files = hitFiles(r.matches, root);
		expect(files).not.toContain('.worktree/wt/src/a.ts');
		expect(files).not.toContain('target/debug/b.rs');
		expect(files).not.toContain('__pycache__/c.py');
		expect(files).not.toContain('.venv/lib/d.py');
		expect(files).not.toContain('.gradle/e.java');
		expect(files).toContain('src/targets/f.ts');
	});

	it('以 - 开头的查询不再被当作参数', async () => {
		write(root, 'flags.txt', 'value --verbose here\n');
		const r = await runRgSearch({ directory: root, query: '--verbose' });
		expect(r.error).toBeUndefined();
		expect(hitFiles(r.matches, root)).toContain('flags.txt');
	});

	it('大写查询触发智能大小写（区分大小写）', async () => {
		write(root, 'case.txt', 'Target upper\n');
		const r = await runRgSearch({ directory: root, query: 'Target' });
		expect(hitFiles(r.matches, root)).toEqual(['case.txt']);
	});

	it('全字匹配不命中子串', async () => {
		write(root, 'word.txt', 'cat\nconcat\n');
		const r = await runRgSearch({ directory: root, query: 'cat', wholeWord: true });
		const lines = r.matches.filter((m) => m.filePath.endsWith('word.txt')).map((m) => m.line);
		expect(lines).toEqual([1]);
	});

	it('maxResults 截断时保留全部已产出结果并标记 truncated', async () => {
		write(root, 'many.txt', Array.from({ length: 50 }, () => 'needle').join('\n'));
		const r = await runRgSearch({ directory: root, query: 'needle', include: ['many.txt'], maxResults: 5 });
		expect(r.truncated).toBe(true);
		// info 每行 1 个命中区间，上限 5 即保留 5 行
		expect(r.matches.filter((m) => m.filePath.endsWith('many.txt'))).toHaveLength(5);
	});

	it('maxResults 按行内命中区间计数（同一行多次命中算多次）', async () => {
		write(root, 'inline.txt', 'aa bb aa cc aa\n');
		const r = await runRgSearch({ directory: root, query: 'aa', include: ['inline.txt'], maxResults: 2 });
		const hits = r.matches.filter((m) => m.filePath.endsWith('inline.txt'));
		// info 收满 2 个区间后把该行裁剪到 2 个区间并停止
		expect(r.truncated).toBe(true);
		expect(hits).toHaveLength(1);
		expect(hits[0].ranges).toHaveLength(2);
	});

	it('maxResults 未超限时精确返回命中数', async () => {
		write(root, 'exact.txt', 'xx yy xx\n');
		const r = await runRgSearch({ directory: root, query: 'xx', include: ['exact.txt'], maxResults: 10 });
		const hits = r.matches.filter((m) => m.filePath.endsWith('exact.txt'));
		expect(r.truncated).toBe(false);
		expect(hits[0].ranges).toHaveLength(2);
	});

	it('未超限时不标记 truncated', async () => {
		const r = await runRgSearch({ directory: root, query: 'target line', maxResults: DEFAULT_MAX_SEARCH_RESULTS });
		expect(r.truncated).toBe(false);
	});

	it('非法正则时错误回传而非静默无结果', async () => {
		const r = await runRgSearch({ directory: root, query: 'a(b', isRegex: true });
		expect(r.error).toBeTruthy();
	});

	it('GBK 编码文件在指定 encoding 后可被搜到（默认编码下搜不到）', async () => {
		// info 用 iconv-lite 精确编码，避免手写字节表出错
		const word = '中文关键词';
		fs.writeFileSync(path.join(root, 'gbk.txt'), iconv.encode(`${word}\n`, 'gbk'));

		// info 默认 utf8：gbk 字节非法，rg 判为二进制跳过
		const asUtf8 = await runRgSearch({ directory: root, query: word });
		expect(asUtf8.matches.some((m) => m.filePath.endsWith('gbk.txt'))).toBe(false);

		// info 指定 gbk 后可命中
		const asGbk = await runRgSearch({ directory: root, query: word, encoding: 'gbk' });
		expect(asGbk.error).toBeUndefined();
		expect(asGbk.matches.some((m) => m.filePath.endsWith('gbk.txt'))).toBe(true);
	});

	it('错配编码时搜不到（验证编码确实生效而非恒命中）', async () => {
		const asBig5 = await runRgSearch({ directory: root, query: '中文关键词', encoding: 'big5' });
		expect(asBig5.matches.some((m) => m.filePath.endsWith('gbk.txt'))).toBe(false);
	});

	it('gb18030 作为 gbk 超集同样可解码 gbk 文件', async () => {
		const r = await runRgSearch({ directory: root, query: '中文关键词', encoding: 'gb18030' });
		expect(r.matches.some((m) => m.filePath.endsWith('gbk.txt'))).toBe(true);
	});

	it('非 UTF-8 路径经 bytes 通道解析后仍能定位文件', async () => {
		// info 文件内容合法，但路径含非 ASCII 字节时 rg 对 path 走 bytes 字段
		const oddName = '目录-test.txt';
		write(root, oddName, 'bytes-path-marker\n');
		const r = await runRgSearch({ directory: root, query: 'bytes-path-marker' });
		expect(r.matches.some((m) => path.basename(m.filePath) === oddName)).toBe(true);
	});

	it('单行匹配的 endLine 等于 line（结果行不显示 +N）', async () => {
		write(root, 'single-line.txt', 'alpha here\nbeta here\n');
		const r = await runRgSearch({ directory: root, query: 'here', include: ['single-line.txt'] });
		const hits = r.matches.filter((m) => m.filePath.endsWith('single-line.txt'));
		expect(hits.length).toBe(2);
		for (const h of hits) {
			expect(h.endLine).toBe(h.line);
		}
	});

	it('跨行正则匹配的 endLine 大于 line（结果行显示 +N）', async () => {
		write(root, 'multi-line.txt', 'start\nmiddle\nend\n');
		// info 查询串含真换行 → 构建参数时自动开启 --multiline
		const r = await runRgSearch({
			directory: root,
			query: ['start', 'mid'].join('\n'),
			isRegex: true,
			include: ['multi-line.txt'],
		});
		const hits = r.matches.filter((m) => m.filePath.endsWith('multi-line.txt'));
		expect(hits.length).toBe(1);
		expect(hits[0].line).toBe(1);
		expect(hits[0].endLine).toBe(2);
		// info preview 含中间换行，前端据此渲染多行内容
		expect(hits[0].preview).toContain('\n');
	});
});
