/**
 * contentSearchRpc 全文搜索通道测试：多根搜索、分组结构、glob 生效、错误回传。
 *
 * 覆盖「搜索结果不完整」的两个关键面：
 * - 子目录/隐藏文件必须被搜到（glob 展开与 --hidden 生效）
 * - 单根失败时必须回传 errors，而不是静默丢结果
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import iconv from 'iconv-lite';

// info 必须先于依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

import contentSearchRpc from '../contentSearchRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { registerWindowRoot, unregisterWindowRoot } from '../workspaceWindowRoots';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof contentSearchRpc>[0];

/** 主项目临时根 */
let mainRoot = '';
/** 参考项目临时根 */
let refRoot = '';
/** 参考项目规范化 rootKey */
let refRootKey = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
	return { requestBody: { body: { action, args, yunaWinId: 'win-search' } } } as unknown as Props;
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
		truncated?: boolean;
		errors?: Array<{ rootKey: string; message: string }>;
	};
}

/** 取命中的相对路径集合 */
function relsOf(groups: Group[] | undefined): string[] {
	return (groups ?? []).map((g) => `${g.rootKey}:${g.rel}`).sort();
}

beforeAll(() => {
	const base = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'content-search-rpc-'));
	mainRoot = path.join(base, 'main-project');
	refRoot = path.join(base, 'ref-project');
	fs.mkdirSync(path.join(mainRoot, 'src', 'deep'), { recursive: true });
	fs.mkdirSync(path.join(mainRoot, '.github'), { recursive: true });
	fs.mkdirSync(path.join(mainRoot, 'node_modules', 'pkg'), { recursive: true });
	fs.mkdirSync(refRoot, { recursive: true });
	fs.writeFileSync(path.join(mainRoot, 'src', 'deep', 'a.ts'), 'export const needle = 1;\n');
	fs.writeFileSync(path.join(mainRoot, 'index.ts'), 'export const needle = 2;\n');
	fs.writeFileSync(path.join(mainRoot, '.github', 'ci.yml'), 'needle: true\n');
	fs.writeFileSync(path.join(mainRoot, 'node_modules', 'pkg', 'i.js'), 'const needle = 3;\n');
	fs.writeFileSync(path.join(refRoot, 'ref.md'), '# needle\n');
	refRootKey = refRoot.replace(/\\/g, '/').toLowerCase();
	workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
		root: mainRoot,
		recents: [mainRoot],
		refsByProject: {
			[mainRoot.replace(/\\/g, '/').toLowerCase()]: [refRoot],
		},
	});
	registerWindowRoot('win-search', mainRoot);
});

afterAll(() => {
	unregisterWindowRoot('win-search');
	workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
	fs.rmSync(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('contentSearch 全文搜索通道', () => {
	it('跨主根与参考根搜索，结果按根分组', async () => {
		const r = await search({ query: 'needle' });
		expect(r.ok).toBe(true);
		expect(r.errors).toEqual([]);
		expect(relsOf(r.groups)).toEqual([
			`${refRootKey}:ref.md`,
			`main:.github/ci.yml`,
			`main:index.ts`,
			`main:src/deep/a.ts`,
		]);
	});

	it('默认排除 node_modules', async () => {
		const r = await search({ query: 'needle' });
		expect(relsOf(r.groups)).not.toContain('main:node_modules/pkg/i.js');
	});

	it('关闭遵循忽略文件时默认排除仍生效（排除设置与忽略文件解耦）', async () => {
		const r = await search({ query: 'needle', respectGitIgnore: false });
		expect(relsOf(r.groups)).not.toContain('main:node_modules/pkg/i.js');
	});

	it('显式 respectExcludeSettings=false 时兜底排除仍生效（不涌入 node_modules）', async () => {
		const r = await search({ query: 'needle', respectExcludeSettings: false });
		expect(relsOf(r.groups)).not.toContain('main:node_modules/pkg/i.js');
	});

	it('search.exclude 设置项生效（叠加在默认排除之上）', async () => {
		const r = await search({ query: 'needle', searchExclude: ['**/*.yml'] });
		const rels = relsOf(r.groups);
		expect(rels).not.toContain('main:.github/ci.yml');
		// info 默认排除仍生效
		expect(rels).not.toContain('main:node_modules/pkg/i.js');
	});

	it('files.exclude 设置项对搜索同样生效', async () => {
		fs.writeFileSync(path.join(mainRoot, '.DS_Store'), 'needle inside\n');
		try {
			const r = await search({ query: 'needle', filesExclude: ['**/.DS_Store'] });
			expect(relsOf(r.groups)).not.toContain('main:.DS_Store');
		} finally {
			fs.rmSync(path.join(mainRoot, '.DS_Store'), { force: true });
		}
	});

	it('total 按行内命中区间计数（同一行多次命中算多次）', async () => {
		fs.writeFileSync(path.join(mainRoot, 'multi.txt'), 'needle and needle again\n');
		try {
			const r = await search({ query: 'needle', include: ['multi.txt'] });
			expect(r.total).toBe(2);
		} finally {
			fs.rmSync(path.join(mainRoot, 'multi.txt'), { force: true });
		}
	});

	it('encoding 透传：GBK 文件指定编码后可搜到', async () => {
		fs.writeFileSync(path.join(mainRoot, 'gbk.txt'), iconv.encode('关键词行\n', 'gbk'));
		try {
			const asUtf8 = await search({ query: '关键词行' });
			expect(relsOf(asUtf8.groups)).not.toContain('main:gbk.txt');
			const asGbk = await search({ query: '关键词行', encoding: 'gbk' });
			expect(relsOf(asGbk.groups)).toContain('main:gbk.txt');
		} finally {
			fs.rmSync(path.join(mainRoot, 'gbk.txt'), { force: true });
		}
	});

	it('include 传 *.ts 时命中子目录文件（跨目录 glob 生效）', async () => {
		const r = await search({ query: 'needle', include: ['*.ts'] });
		expect(relsOf(r.groups)).toEqual(['main:index.ts', 'main:src/deep/a.ts']);
	});

	it('exclude 传 *.ts 时排除所有层级 ts', async () => {
		const r = await search({ query: 'needle', exclude: ['*.ts'] });
		const rels = relsOf(r.groups);
		expect(rels).not.toContain('main:index.ts');
		expect(rels).not.toContain('main:src/deep/a.ts');
		expect(rels).toContain('main:.github/ci.yml');
	});

	it('rootKeys 可限定单根搜索（参考根 rootKey 为归一化路径）', async () => {
		const r = await search({ query: 'needle', rootKeys: [refRootKey] });
		expect(relsOf(r.groups)).toEqual([`${refRootKey}:ref.md`]);
	});

	it('空查询直接返回空结果且不报错', async () => {
		const r = await search({ query: '' });
		expect(r.ok).toBe(true);
		expect(r.groups).toEqual([]);
		expect(r.total).toBe(0);
	});

	it('结果携带行号与命中区间', async () => {
		const r = await search({ query: 'needle', include: ['index.ts'] });
		const g = r.groups?.[0];
		expect(g?.rel).toBe('index.ts');
		expect(g?.matches[0].line).toBe(1);
	});

	it('上下文行不计入 total', async () => {
		const r = await search({ query: 'needle', include: ['index.ts'], contextLines: 2 });
		expect(r.total).toBe(1);
	});

	it('目录范围指向不存在的根时回传 no-searchable-root（不静默显示为无匹配）', async () => {
		const r = await search({ query: 'needle', dirScope: { rootKey: '不存在的根键', dirRel: '' } });
		expect(r.ok).toBe(true);
		expect(r.groups).toEqual([]);
		expect(r.total).toBe(0);
		expect(r.errors).toEqual([{ rootKey: '', message: 'no-searchable-root' }]);
	});

	it('rootKeys 全部失配时同样回传 no-searchable-root', async () => {
		const r = await search({ query: 'needle', rootKeys: ['不存在的根键'] });
		expect(r.ok).toBe(true);
		expect(r.errors).toEqual([{ rootKey: '', message: 'no-searchable-root' }]);
	});

	it('真实无匹配时 errors 为空（与上述失败态可区分）', async () => {
		const r = await search({ query: 'zzz-绝对不存在的字符串-zzz' });
		expect(r.ok).toBe(true);
		expect(r.groups).toEqual([]);
		expect(r.errors).toEqual([]);
	});
});

describe('contentSearch 未打开工作区', () => {
	// info 未注册窗口会回退全局快照根，故 no-workspace 的真实触发条件是全局也无根
	let saved: unknown = null;

	beforeEach(() => {
		saved = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore);
	});

	afterEach(() => {
		if (saved) {
			workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, saved as never);
		}
	});

	it('全局快照无根时返回 ok:false 与 no-workspace（渲染层据此提示而非显示无匹配）', async () => {
		workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
		const props = {
			requestBody: { body: { action: 'contentSearch', args: [{ query: 'needle' }], yunaWinId: 'win-not-registered' } },
		} as unknown as Props;
		const r = (await contentSearchRpc(props)) as { ok?: boolean; error?: string };
		expect(r.ok).toBe(false);
		expect(r.error).toBe('no-workspace');
	});
});
