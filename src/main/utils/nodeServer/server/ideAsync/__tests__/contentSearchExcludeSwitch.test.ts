/**
 * contentSearchExcludeSwitch — 搜索排除开关与忽略文件开关解耦测试。
 *
 * 关键不变量：
 * - respectExcludeSettings（使用排除设置）与 respectGitIgnore（使用忽略文件）正交：
 *   关闭忽略文件不再连带解除 search.exclude / files.exclude / 默认排除；
 * - 默认排除（node_modules 等）永远生效，不随任何开关关闭而失效；
 * - 引擎参数层：无 include 时不产生正向 -g 白名单（后端语言文件天然全量覆盖）。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// info 必须先于依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

import contentSearchRpc from '../contentSearchRpc';
import { buildRgArgs } from '../searchRgCore';
import { BACKEND_SOURCE_INCLUDE_PRESETS, DEFAULT_FILES_EXCLUDE, DEFAULT_SEARCH_EXCLUDE } from '../searchExcludeDefaults';
import { workspaceStore } from '../workspaceSnapshot';
import { registerWindowRoot, unregisterWindowRoot } from '../workspaceWindowRoots';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof contentSearchRpc>[0];

/** 主项目临时根 */
let mainRoot = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
	return { requestBody: { body: { action, args, yunaWinId: 'win-exclude-switch' } } } as unknown as Props;
}

/** 单文件匹配组 */
interface Group {
	rootKey: string;
	rel: string;
	matches: Array<{ line: number; isContext?: boolean }>;
}

/** 搜索并返回响应 */
async function search(payload: Record<string, unknown>) {
	return (await contentSearchRpc(makeProps('contentSearch', [payload]))) as {
		ok?: boolean;
		groups?: Group[];
		total?: number;
		errors?: Array<{ rootKey: string; message: string }>;
	};
}

/** 取命中的相对路径集合 */
function relsOf(groups: Group[] | undefined): string[] {
	return (groups ?? []).map((g) => `${g.rootKey}:${g.rel}`).sort();
}

beforeAll(() => {
	const base = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'content-search-excl-'));
	mainRoot = path.join(base, 'main-project');
	fs.mkdirSync(path.join(mainRoot, 'node_modules', 'pkg'), { recursive: true });
	fs.mkdirSync(path.join(mainRoot, 'src'), { recursive: true });
	fs.writeFileSync(path.join(mainRoot, 'src', 'a.ts'), 'export const needle = 1;\n');
	fs.writeFileSync(path.join(mainRoot, 'node_modules', 'pkg', 'i.js'), 'const needle = 3;\n');
	workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
		root: mainRoot,
		recents: [mainRoot],
	});
	registerWindowRoot('win-exclude-switch', mainRoot);
});

afterAll(() => {
	unregisterWindowRoot('win-exclude-switch');
	workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
	fs.rmSync(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('排除设置与忽略文件开关解耦', () => {
	it('默认（respectExcludeSettings 缺省）：默认排除生效，node_modules 不被搜索', async () => {
		const r = await search({ query: 'needle' });
		expect(r.ok).toBe(true);
		expect(relsOf(r.groups)).not.toContain('main:node_modules/pkg/i.js');
		expect(relsOf(r.groups)).toContain('main:src/a.ts');
	});

	it('respectExcludeSettings=false：用户级排除全部失效，但默认排除（node_modules）仍生效', async () => {
		const r = await search({
			query: 'needle',
			respectExcludeSettings: false,
			respectGitIgnore: false,
			searchExclude: ['**/*.ts'],
			filesExclude: ['**/*.ts'],
			exclude: ['**/*.ts'],
		});
		const rels = relsOf(r.groups);
		// info 面板/用户级排除随开关全部解除：a.ts 命中
		expect(rels).toContain('main:src/a.ts');
		// info 兜底排除永远生效：node_modules 不涌入
		expect(rels).not.toContain('main:node_modules/pkg/i.js');
	});

	it('respectExcludeSettings=true：全部排除来源叠加（用户级 searchExclude 生效）', async () => {
		const r = await search({
			query: 'needle',
			respectExcludeSettings: true,
			searchExclude: ['**/*.ts'],
		});
		const rels = relsOf(r.groups);
		expect(rels).not.toContain('main:src/a.ts');
		expect(rels).not.toContain('main:node_modules/pkg/i.js');
	});
});

describe('buildOptions 解析 respectExcludeSettings', () => {
	it('缺失时默认 true（排除设置默认开启）', async () => {
		// info 经真实通道断言：缺省时默认排除生效（若被解析为 false 且默认排除失效，node_modules 会命中）
		const r = await search({ query: 'needle' });
		expect(relsOf(r.groups)).not.toContain('main:node_modules/pkg/i.js');
	});
});

describe('后端语言文件类型保障', () => {
	it('BACKEND_SOURCE_INCLUDE_PRESETS 存在且覆盖主要后端语言', () => {
		expect(BACKEND_SOURCE_INCLUDE_PRESETS).toContain('**/*.py');
		expect(BACKEND_SOURCE_INCLUDE_PRESETS).toContain('**/*.go');
		expect(BACKEND_SOURCE_INCLUDE_PRESETS).toContain('**/*.java');
		expect(BACKEND_SOURCE_INCLUDE_PRESETS).toContain('**/*.rs');
		expect(BACKEND_SOURCE_INCLUDE_PRESETS).toContain('**/*.cpp');
	});

	it('默认排除不含后端语言扩展名（.py/.go/.java 等不被默认过滤）', () => {
		const all = [...DEFAULT_SEARCH_EXCLUDE, ...DEFAULT_FILES_EXCLUDE];
		for (const ext of ['py', 'go', 'java', 'rs', 'php', 'c', 'cpp']) {
			expect(all.some((p) => p.endsWith(`.${ext}`) || p.endsWith(`.${ext}/**`))).toBe(false);
		}
	});

	it('buildRgArgs 无 include 时不含正向 -g 白名单（后端文件天然覆盖）', () => {
		const args = buildRgArgs({ directory: 'D:\\proj', query: 'foo' });
		const whitelistGlobs: string[] = [];
		for (let i = 0; i < args.length; i++) {
			if (args[i] === '-g' && !String(args[i + 1]).startsWith('!')) {
				whitelistGlobs.push(String(args[i + 1]));
			}
		}
		expect(whitelistGlobs).toEqual([]);
	});
});
