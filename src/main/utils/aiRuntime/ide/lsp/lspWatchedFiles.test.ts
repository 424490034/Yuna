import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
	buildWatchedFileEvents,
	compileWatchPatterns,
	globToRegExp,
	mapFsEventType,
	matchesWatchPattern,
} from './lspWatchedFiles';

/** 工作区根 */
const ROOT = path.resolve('/ws');
/** 拼接工作区绝对路径 */
function underWs(rel: string): string {
	return path.join(ROOT, rel);
}

describe('globToRegExp / matchesWatchPattern', () => {
	it('** 跨目录匹配，* 不跨目录', () => {
		expect(globToRegExp('**/*.ts').test('src/a.ts')).toBe(true);
		expect(globToRegExp('**/*.ts').test('a.ts')).toBe(true);
		expect(globToRegExp('*.ts').test('src/a.ts')).toBe(false);
		expect(globToRegExp('src/*.ts').test('src/a.ts')).toBe(true);
	});

	it('支持 ? 与 {ts,js} 分组', () => {
		expect(globToRegExp('src/?.ts').test('src/a.ts')).toBe(true);
		expect(globToRegExp('**/*.{ts,js}').test('src/a.js')).toBe(true);
		expect(globToRegExp('**/*.{ts,js}').test('src/a.css')).toBe(false);
	});

	it('相对模式以工作区根为基准，根外路径不命中', () => {
		const [pattern] = compileWatchPatterns({ watchers: [{ globPattern: 'src/**/*.ts', kind: 7 }] }, [ROOT]);
		expect(pattern).toBeDefined();
		expect(matchesWatchPattern(pattern!, underWs('src/a.ts'))).toBe(true);
		expect(matchesWatchPattern(pattern!, path.resolve('/other/src/a.ts'))).toBe(false);
	});
});

describe('compileWatchPatterns', () => {
	it('相对 glob 为每个根展开，绝对 glob 拆分基准与模式', () => {
		const relative = compileWatchPatterns({ watchers: [{ globPattern: '**/*.ts' }] }, [ROOT, path.resolve('/ws2')]);
		expect(relative.map((pattern) => pattern.base)).toEqual([ROOT, path.resolve('/ws2')]);
		expect(relative[0]!.kind).toBe(7);
		const absolute = compileWatchPatterns(
			{ watchers: [{ globPattern: `${path.resolve('/ws/src')}/**/*.ts`, kind: 1 }] },
			[ROOT]
		);
		expect(absolute).toHaveLength(1);
		expect(absolute[0]!.kind).toBe(1);
		expect(matchesWatchPattern(absolute[0]!, path.resolve('/ws/src/a.ts'))).toBe(true);
	});

	it('RelativePattern 形态按 baseUri 展开', () => {
		const patterns = compileWatchPatterns(
			{
				watchers: [{ globPattern: { baseUri: pathToFileURL(ROOT).toString(), pattern: '*.json' } }],
			},
			[ROOT]
		);
		expect(matchesWatchPattern(patterns[0]!, underWs('package.json'))).toBe(true);
	});

	it('格式非法时返回空数组', () => {
		expect(compileWatchPatterns(null, [ROOT])).toEqual([]);
		expect(compileWatchPatterns({ watchers: 'x' }, [ROOT])).toEqual([]);
	});
});

describe('内建忽略目录', () => {
	it('依赖、版本库与构建产物目录不被匹配，即使服务器显式声明', () => {
		const patterns = compileWatchPatterns({ watchers: [{ globPattern: '**/*' }] }, [ROOT]);
		expect(matchesWatchPattern(patterns[0]!, underWs('node_modules/pkg/a.ts'))).toBe(false);
		expect(matchesWatchPattern(patterns[0]!, underWs('.git/objects/pack/a.idx'))).toBe(false);
		expect(matchesWatchPattern(patterns[0]!, underWs('.yuna/cache.bin'))).toBe(false);
		expect(matchesWatchPattern(patterns[0]!, underWs('dist/app.js'))).toBe(false);
		expect(matchesWatchPattern(patterns[0]!, underWs('src/a.ts'))).toBe(true);
	});

  it('忽略目录可配置扩展，事件构建同样过滤', () => {
    const patterns = compileWatchPatterns({ watchers: [{ globPattern: '**/*.ts' }] }, [ROOT], ['generated']);
    const events = buildWatchedFileEvents(patterns, [
      { filePath: underWs('generated/a.ts'), type: 2 },
      { filePath: underWs('src/a.ts'), type: 2 },
    ]);
    expect(events.map((event) => event.uri)).toEqual([pathToFileURL(underWs('src/a.ts')).toString()]);
  });

  it('自定义忽略清单不能放开依赖目录与 VCS 对象库', () => {
    const patterns = compileWatchPatterns({ watchers: [{ globPattern: '**/*' }] }, [ROOT], ['generated']);
    expect(matchesWatchPattern(patterns[0]!, underWs('node_modules/pkg/a.ts'))).toBe(false);
    expect(matchesWatchPattern(patterns[0]!, underWs('.git/objects/pack/a.idx'))).toBe(false);
  });
});

describe('监听深度与基准目录', () => {
	it('含目录分隔的 glob 标记为递归监听，浅 glob 只监听当前层', () => {
		const deep = compileWatchPatterns({ watchers: [{ globPattern: '**/*.ts' }] }, [ROOT]);
		const flat = compileWatchPatterns({ watchers: [{ globPattern: '*.ts' }] }, [ROOT]);
		expect(deep[0]?.deep).toBe(true);
		expect(flat[0]?.deep).toBe(false);
	});

	it('基准目录位于忽略目录内时仍可监听其子项', () => {
		const base = path.resolve('/ws/node_modules/pkg');
		const patterns = compileWatchPatterns({ watchers: [{ globPattern: `${base}/**/*.ts` }] }, [ROOT]);
		expect(matchesWatchPattern(patterns[0]!, path.join(base, 'src/a.ts'))).toBe(true);
		expect(matchesWatchPattern(patterns[0]!, path.join(base, 'node_modules/b.ts'))).toBe(false);
	});
});

describe('事件映射', () => {
	it('rename 按磁盘现状判定创建或删除，change 恒为变更', () => {
		expect(mapFsEventType('rename', true)).toBe(1);
		expect(mapFsEventType('rename', false)).toBe(3);
		expect(mapFsEventType('change', true)).toBe(2);
	});

	it('按 WatchKind 过滤：只关心创建时不投递变更', () => {
		const patterns = compileWatchPatterns({ watchers: [{ globPattern: '**/*.ts', kind: 1 }] }, [ROOT]);
		const created = buildWatchedFileEvents(patterns, [{ filePath: underWs('a.ts'), type: 1 }]);
		const changed = buildWatchedFileEvents(patterns, [{ filePath: underWs('a.ts'), type: 2 }]);
		expect(created).toEqual([{ uri: pathToFileURL(underWs('a.ts')).toString(), type: 1 }]);
		expect(changed).toEqual([]);
	});

	it('同文件重复事件去重，非匹配文件被过滤', () => {
		const patterns = compileWatchPatterns({ watchers: [{ globPattern: '**/*.ts' }] }, [ROOT]);
		const events = buildWatchedFileEvents(patterns, [
			{ filePath: underWs('a.ts'), type: 2 },
			{ filePath: underWs('a.ts'), type: 2 },
			{ filePath: underWs('a.md'), type: 2 },
		]);
		expect(events).toHaveLength(1);
	});
});
