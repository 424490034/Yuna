/**
 * lspNestedRoot — 嵌套项目根解析与路由过滤的单测。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { routeLspServers } from './lspDocumentRouting';
import {
	describeMissingRootMarkers,
	discoverNestedRoots,
	hasRootMarkers,
	isPathWithinRoot,
	nestedRootMarkerDir,
	resolveNestedServers,
} from './lspNestedRoot';

/** 临时工作区 */
let tempDir: string | undefined;

/** 创建临时目录并写入空标记文件 */
async function makeWorkspace(files: string[]): Promise<string> {
	tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-nested-'));
	for (const rel of files) {
		const filePath = path.join(tempDir, rel);
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, '', 'utf8');
	}
	return tempDir;
}

/** 构造带根标记的 server */
function mkServer(rootMarkers: string[]): ScopedLspServerConfig {
	return {
		command: 'xyz-ls',
		extensionToLanguage: { '.xyz': 'xyz' },
		rootMarkers,
		scope: 'dynamic',
		source: 'plugin',
	};
}

afterEach(async () => {
	if (tempDir) {
		await fs.rm(tempDir, { recursive: true, force: true });
		tempDir = undefined;
	}
});

describe('hasRootMarkers', () => {
	it('识别字面标记与通配标记', async () => {
		const root = await makeWorkspace(['xyz.project', 'pkg/demo.cabal']);
		expect(hasRootMarkers(root, ['xyz.project'])).toBe(true);
		expect(hasRootMarkers(root, ['*.cabal'])).toBe(false);
		expect(hasRootMarkers(path.join(root, 'pkg'), ['*.cabal'])).toBe(true);
		expect(hasRootMarkers(root, [])).toBe(false);
	});
});

describe('nestedRootMarkerDir', () => {
	it('返回文件与工作区根之间最近的项目根', async () => {
		const root = await makeWorkspace(['apps/web/xyz.project', 'apps/web/src/main.xyz']);
		const dir = nestedRootMarkerDir(path.join(root, 'apps/web/src/main.xyz'), root, ['xyz.project']);
		expect(dir).toBe(path.join(root, 'apps', 'web'));
	});

	it('工作区根自身命中时不视为嵌套根', async () => {
		const root = await makeWorkspace(['xyz.project', 'src/main.xyz']);
		expect(nestedRootMarkerDir(path.join(root, 'src/main.xyz'), root, ['xyz.project'])).toBeNull();
	});

	it('无标记时返回 null', async () => {
		const root = await makeWorkspace(['scripts/loose.xyz']);
		expect(nestedRootMarkerDir(path.join(root, 'scripts/loose.xyz'), root, ['xyz.project'])).toBeNull();
	});
});

describe('discoverNestedRoots', () => {
	it('命中标记后不再深入该子树（最近项目根优先）', async () => {
		const root = await makeWorkspace([
			'apps/web/xyz.project',
			'apps/web/modules/inner/xyz.project',
			'libs/shared/xyz.project',
		]);
		const roots = discoverNestedRoots(root, ['xyz.project']);
		expect(roots).toEqual([path.join(root, 'apps', 'web'), path.join(root, 'libs', 'shared')]);
	});
});

describe('resolveNestedServers', () => {
	it('标记位于工作区根时保留原 server', async () => {
		const root = await makeWorkspace(['xyz.project', 'main.xyz']);
		const resolution = resolveNestedServers({ 'xyz-ls': mkServer(['xyz.project']) }, root);
		expect(Object.keys(resolution.servers)).toEqual(['xyz-ls']);
		expect(resolution.unresolved).toEqual({});
	});

	it('无根标记但有嵌套标记时展开为嵌套 server', async () => {
		const root = await makeWorkspace(['apps/web/xyz.project', 'apps/web/src/main.xyz']);
		const resolution = resolveNestedServers({ 'xyz-ls': mkServer(['xyz.project']) }, root);
		const nestedRoot = path.join(root, 'apps', 'web');
		expect(Object.keys(resolution.servers)).toEqual(['xyz-ls#apps/web']);
		expect(resolution.servers['xyz-ls#apps/web']?.projectRoot).toBe(nestedRoot);
		expect(resolution.servers['xyz-ls#apps/web']?.workspaceFolder).toBe(nestedRoot);
		expect(resolution.unresolved).toEqual({});
	});

	it('无任何标记时记入 unresolved 并可说明原因', async () => {
		const root = await makeWorkspace(['scripts/loose.xyz']);
		const resolution = resolveNestedServers({ 'xyz-ls': mkServer(['xyz.project']) }, root);
		expect(resolution.servers).toEqual({});
		expect(Object.keys(resolution.unresolved)).toEqual(['xyz-ls']);
		const hint = describeMissingRootMarkers(resolution.unresolved, path.join(root, 'scripts/loose.xyz'));
		expect(hint).toContain('xyz-ls: no xyz.project');
	});
});

describe('isPathWithinRoot', () => {
	it('接受根内绝对路径与 file uri，拒绝根外路径', async () => {
		const root = await makeWorkspace(['apps/web/xyz.project']);
		const nestedRoot = path.join(root, 'apps', 'web');
		expect(isPathWithinRoot(path.join(nestedRoot, 'src/main.xyz'), nestedRoot)).toBe(true);
		expect(isPathWithinRoot(`file:///${path.join(nestedRoot, 'src/main.xyz').replace(/\\/g, '/')}`, nestedRoot)).toBe(
			true
		);
		expect(isPathWithinRoot(path.join(root, 'scripts/loose.xyz'), nestedRoot)).toBe(false);
	});

	it('无法判定的相对路径不阻断', () => {
		expect(isPathWithinRoot('src/main.xyz', '/ws/apps/web')).toBe(true);
	});
});

describe('routeLspServers 嵌套根过滤', () => {
	it('只在 projectRoot 下的文件路由到嵌套 server', async () => {
		const root = await makeWorkspace(['apps/web/xyz.project', 'apps/web/src/main.xyz', 'scripts/loose.xyz']);
		const nestedRoot = path.join(root, 'apps', 'web');
		const resolution = resolveNestedServers({ 'xyz-ls': mkServer(['xyz.project']) }, root);
		const servers = resolution.servers;
		expect(routeLspServers(servers, path.join(nestedRoot, 'src/main.xyz'))).toHaveLength(1);
		expect(routeLspServers(servers, path.join(root, 'scripts/loose.xyz'))).toHaveLength(0);
	});
});
