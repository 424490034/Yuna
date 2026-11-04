/**
 * 搜索引擎参数单测（rg 命令行构建 + glob 展开）：
 * - buildRgArgs：隐藏文件/忽略文件/符号链接/大小写/全字/多行/查询分隔符/路径位置
 * - searchRgGlob：用户 glob 归一展开（这是「文件搜不到」的直接根因）
 * - searchExcludeDefaults：默认排除合并
 */

import { buildRgArgs } from '../searchRgCore';
import {
	anchorGlob,
	buildRgGlobArgs,
	expandUserGlob,
	normalizeGlobPattern,
	performBraceExpansion,
	splitGlobAware,
	spreadGlobComponents,
} from '../searchRgGlob';
import { DEFAULT_FILES_EXCLUDE, DEFAULT_MAX_SEARCH_RESULTS, DEFAULT_SEARCH_EXCLUDE, mergeExcludePatterns } from '../searchExcludeDefaults';

/** 取出 -g 之后的 glob 值序列 */
function globsOf(args: string[]): string[] {
	const out: string[] = [];
	for (let i = 0; i < args.length; i++) {
		if (args[i] === '-g' || args[i] === '--glob') {
			out.push(args[i + 1]);
		}
	}
	return out;
}

describe('searchRgGlob 基础工具', () => {
	it('花括号展开为平铺 glob', () => {
		expect(performBraceExpansion('*.{ts,tsx}')).toEqual(['*.ts', '*.tsx']);
	});

	it('无花括号时原样返回', () => {
		expect(performBraceExpansion('src/**')).toEqual(['src/**']);
	});

	it('花括号内的分隔符不参与切分', () => {
		expect(splitGlobAware('a/{b,c}/d', '/')).toEqual(['a', '{b,c}', 'd']);
	});

	it('逐级展开 glob 分量', () => {
		expect(spreadGlobComponents('foo/bar')).toEqual(['foo', 'foo/bar']);
	});

	it('锚定：非 **// 开头补前导斜杠', () => {
		expect(anchorGlob('dist')).toBe('/dist');
		expect(anchorGlob('**/dist')).toBe('**/dist');
		expect(anchorGlob('/dist')).toBe('/dist');
	});

	it('归一：反斜杠转正斜杠、去 ./ 与尾斜杠', () => {
		expect(normalizeGlobPattern('.\\src\\components\\')).toBe('src/components');
	});
});

describe('expandUserGlob（跨目录语义）', () => {
	it('*.ts 展开为跨目录匹配（rg 的 * 不跨 /）', () => {
		expect(expandUserGlob('*.ts')).toEqual(['**/*.ts', '**/*.ts/**']);
	});

	it('.ts 自动补 * 前缀', () => {
		expect(expandUserGlob('.ts')).toEqual(['**/*.ts', '**/*.ts/**']);
	});

	it('目录名 src 展开为目录与其内容', () => {
		expect(expandUserGlob('src/')).toEqual(['**/src', '**/src/**']);
	});

	it('已带 ** 前缀的项保持原样，不重复展开', () => {
		expect(expandUserGlob('**/*.ts')).toEqual(['**/*.ts']);
	});

	it('显式子目录模式逐级展开', () => {
		expect(expandUserGlob('src/renderer')).toEqual(['**/src', '**/src/**', '**/src/renderer', '**/src/renderer/**']);
	});
});

describe('buildRgGlobArgs', () => {
	it('无 include 时只输出排除项', () => {
		expect(buildRgGlobArgs({ exclude: ['dist'] })).toEqual(['-g', '!**/dist', '-g', '!**/dist/**']);
	});

	it('包含项中的 ! 前缀并入排除集合', () => {
		const globs = globsOf(buildRgGlobArgs({ include: ['*.ts', '!*.spec.ts'] }));
		expect(globs).toContain('**/*.ts');
		expect(globs).toContain('!**/*.spec.ts');
		expect(globs).toContain('!**/*.spec.ts/**');
	});

	it('重复项去重', () => {
		const globs = globsOf(buildRgGlobArgs({ include: ['*.ts', '*.ts'] }));
		expect(globs).toEqual(['**/*.ts', '**/*.ts/**']);
	});

	it('空串项被忽略', () => {
		expect(buildRgGlobArgs({ include: ['', '  '], exclude: [] })).toEqual([]);
	});

	it('排除项去重（默认排除与用户排除常重叠）', () => {
		const globs = globsOf(buildRgGlobArgs({ exclude: ['**/dist', '**/dist'] }));
		expect(globs.filter((g) => g === '!**/dist')).toHaveLength(1);
	});

	it('pathGlobs 精确锚定：不做搜索框前缀展开（防单文件目标放大为整棵祖先目录）', () => {
		const globs = globsOf(buildRgGlobArgs({ pathGlobs: ['src/utils/tools.ts', 'src/components/Table/**'] }));
		expect(globs).toEqual(['/src/utils/tools.ts', '/src/components/Table/**']);
		// info 反例护栏：不得出现 `**/src/**` 这类前缀放大项
		expect(globs).not.toContain('**/src/**');
	});

	it('pathGlobs 与 include 并存：pathGlobs 先于 include，排除最后', () => {
		const globs = globsOf(buildRgGlobArgs({ pathGlobs: ['src/**'], include: ['*.ts'], exclude: ['dist'] }));
		expect(globs[0]).toBe('/src/**');
		expect(globs).toContain('**/*.ts');
		expect(globs[globs.length - 1]).toBe('!**/dist/**');
	});
});

describe('mergeExcludePatterns', () => {
	it('多来源按传入顺序合并并去重', () => {
		expect(mergeExcludePatterns(['**/dist'], ['**/out'], undefined)).toEqual(['**/dist', '**/out']);
	});

	it('跨来源重复项只保留首次出现', () => {
		expect(mergeExcludePatterns(['**/dist'], ['**/dist', '**/out'])).toEqual(['**/dist', '**/out']);
	});

	it('全部来源缺省时返回空数组', () => {
		expect(mergeExcludePatterns(undefined, undefined)).toEqual([]);
	});

	it('默认排除集合符合预期（依赖 + 构建产物，多语言兼容）', () => {
		expect(DEFAULT_SEARCH_EXCLUDE).toEqual([
			'**/node_modules',
			'**/bower_components',
			'**/*.code-search',
			'**/.worktree',
			'**/target',
			'**/.gradle',
			'**/.mvn',
			'**/__pycache__',
			'**/.venv',
			'**/venv',
			'**/.tox',
			'**/.pytest_cache',
			'**/.mypy_cache',
			'**/*.egg-info',
		]);
	});

	it('文件排除默认为版本库元数据与系统垃圾文件', () => {
		expect(DEFAULT_FILES_EXCLUDE).toEqual(['**/.git', '**/.svn', '**/.hg', '**/.DS_Store', '**/Thumbs.db']);
	});

	it('默认结果上限为 20000', () => {
		expect(DEFAULT_MAX_SEARCH_RESULTS).toBe(20000);
	});
});

describe('buildRgArgs', () => {
	const base = { directory: 'D:\\proj', query: 'foo' };

	it('默认包含隐藏文件且不要求 git 仓库', () => {
		const args = buildRgArgs(base);
		expect(args).toContain('--hidden');
		expect(args).toContain('--no-require-git');
	});

	it('includeHidden=false 时不带 --hidden', () => {
		expect(buildRgArgs({ ...base, includeHidden: false })).not.toContain('--hidden');
	});

	it('默认不读取父目录与全局忽略文件', () => {
		const args = buildRgArgs(base);
		expect(args).toContain('--no-ignore-parent');
		expect(args).toContain('--no-ignore-global');
		expect(args).not.toContain('--no-ignore');
	});

	it('respectGitIgnore=false 时完全关闭忽略文件', () => {
		const args = buildRgArgs({ ...base, respectGitIgnore: false });
		expect(args).toContain('--no-ignore');
		expect(args).toContain('--no-ignore-vcs');
		expect(args).toContain('--no-ignore-parent');
	});

	it('显式开启父目录/全局忽略时不再传对应关闭参数', () => {
		const args = buildRgArgs({ ...base, respectParentIgnore: true, respectGlobalIgnore: true });
		expect(args).not.toContain('--no-ignore-parent');
		expect(args).not.toContain('--no-ignore-global');
	});

	it('默认不跟随符号链接，显式开启时才含 --follow', () => {
		// info 默认跟随会走进失效链接（退出码 2）与指向 node_modules 的 junction（重复扫描）
		expect(buildRgArgs(base)).not.toContain('--follow');
		expect(buildRgArgs({ ...base, followSymlinks: true })).toContain('--follow');
	});

	it('默认含 --crlf/--no-config/--json', () => {
		const args = buildRgArgs(base);
		expect(args).toContain('--crlf');
		expect(args).toContain('--no-config');
		expect(args).toContain('--json');
	});

	it('默认限制单文件 20MB', () => {
		const args = buildRgArgs(base);
		const idx = args.indexOf('--max-filesize');
		expect(idx).toBeGreaterThan(-1);
		expect(args[idx + 1]).toBe(String(20 * 1024 * 1024));
	});

	it('可覆盖单文件大小上限', () => {
		const args = buildRgArgs({ ...base, maxFileSize: 1024 });
		expect(args[args.indexOf('--max-filesize') + 1]).toBe('1024');
	});

	it('小写查询默认忽略大小写，含大写时区分大小写（智能大小写）', () => {
		expect(buildRgArgs(base)).toContain('--ignore-case');
		expect(buildRgArgs({ ...base, query: 'Foo' })).toContain('--case-sensitive');
	});

	it('smartCase=false 时仅由 matchCase 决定', () => {
		expect(buildRgArgs({ ...base, query: 'Foo', smartCase: false })).toContain('--ignore-case');
		expect(buildRgArgs({ ...base, matchCase: true, smartCase: false })).toContain('--case-sensitive');
	});

	it('字面量查询用 --fixed-strings 并置于 -- 之后', () => {
		const args = buildRgArgs(base);
		expect(args).toContain('--fixed-strings');
		const sep = args.indexOf('--');
		expect(args[sep + 1]).toBe('foo');
		expect(args[sep + 2]).toBe('D:\\proj');
	});

	it('以 - 开头的查询不会被当作参数', () => {
		const args = buildRgArgs({ ...base, query: '--verbose' });
		const sep = args.indexOf('--');
		expect(args[sep + 1]).toBe('--verbose');
	});

	it('查询恰为 -- 时转义为正则', () => {
		const args = buildRgArgs({ ...base, query: '--' });
		expect(args).toContain('--regexp');
		expect(args).toContain('\\-\\-');
	});

	it('正则查询走 --regexp 而非位置参数', () => {
		const args = buildRgArgs({ ...base, query: 'a+b', isRegex: true });
		expect(args).toContain('--regexp');
		expect(args[args.indexOf('--regexp') + 1]).toBe('a+b');
		const sep = args.indexOf('--');
		expect(args[sep + 1]).toBe('D:\\proj');
	});

	it('全字匹配统一转为带词边界的正则', () => {
		const args = buildRgArgs({ ...base, wholeWord: true });
		expect(args[args.indexOf('--regexp') + 1]).toBe('\\bfoo\\b');
	});

	it('上下文行使用 before/after-context', () => {
		const args = buildRgArgs({ ...base, contextLines: 3 });
		expect(args[args.indexOf('--before-context') + 1]).toBe('3');
		expect(args[args.indexOf('--after-context') + 1]).toBe('3');
	});

	it('上下文前后可分别指定，优先于 contextLines', () => {
		const args = buildRgArgs({ ...base, contextLines: 9, contextBefore: 1, contextAfter: 2 });
		expect(args[args.indexOf('--before-context') + 1]).toBe('1');
		expect(args[args.indexOf('--after-context') + 1]).toBe('2');
	});

	it('多行查询含换行时开启 --multiline 并转义为正则', () => {
		const args = buildRgArgs({ ...base, query: 'a\nb' });
		expect(args).toContain('--multiline');
		expect(args[args.indexOf('--regexp') + 1]).toBe('a\\r?\\nb');
	});

	it('include glob 传入 ripgrep -g', () => {
		const args = buildRgArgs({ ...base, include: ['*.ts'] });
		expect(globsOf(args)).toEqual(['**/*.ts', '**/*.ts/**']);
	});

	it('模式含转义换行序列 \\n 时开启 --multiline（单行输入框唯一的跨行表达）', () => {
		const args = buildRgArgs({ ...base, query: 'a\\nb', isRegex: true });
		expect(args).toContain('--multiline');
		expect(args).toContain('--regexp');
	});

	it('模式含真换行时开启 --multiline', () => {
		expect(buildRgArgs({ ...base, query: ['a', 'b'].join('\n'), isRegex: true })).toContain('--multiline');
	});

	it('普通单行正则不开启 --multiline', () => {
		expect(buildRgArgs({ ...base, query: 'abc', isRegex: true })).not.toContain('--multiline');
	});

	it('含 \\r 转义序列同样按跨行处理', () => {
		expect(buildRgArgs({ ...base, query: 'a\\rb', isRegex: true })).toContain('--multiline');
	});

	it('utf8/空编码不传 --encoding（用引擎默认）', () => {
		expect(buildRgArgs({ ...base, encoding: 'utf8' })).not.toContain('--encoding');
		expect(buildRgArgs({ ...base, encoding: 'UTF-8' })).not.toContain('--encoding');
		expect(buildRgArgs({ ...base, encoding: '' })).not.toContain('--encoding');
		expect(buildRgArgs(base)).not.toContain('--encoding');
	});

	it('非 utf8 编码传 --encoding 并归一为小写', () => {
		const args = buildRgArgs({ ...base, encoding: ' GBK ' });
		expect(args[args.indexOf('--encoding') + 1]).toBe('gbk');
	});

	it('maxFileSize 为 0 时仍回落到默认上限（不传 0 避免关闭限制的歧义）', () => {
		const args = buildRgArgs({ ...base, maxFileSize: 0 });
		expect(args[args.indexOf('--max-filesize') + 1]).toBe(String(20 * 1024 * 1024));
	});

	it('尊重显式关闭的跟随符号链接与智能大小写', () => {
		const args = buildRgArgs({ ...base, followSymlinks: false, smartCase: false, query: 'Foo' });
		expect(args).not.toContain('--follow');
		expect(args).toContain('--ignore-case');
	});
});
