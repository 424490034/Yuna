import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	buildTypescriptInitializationOptions,
	resolveTypescriptFallbackPath,
} from './lspTypescriptFallback';

/** 在包目录下创建 tsserver.js */
function writeTsserver(packageDir: string): void {
	mkdirSync(path.join(packageDir, 'lib'), { recursive: true });
	writeFileSync(path.join(packageDir, 'lib', 'tsserver.js'), '// stub', 'utf8');
}

describe('TypeScript tsserver fallbackPath', () => {
	let root: string;

	beforeEach(() => {
		root = mkdtempSync(path.join(tmpdir(), 'lsp-ts-fallback-'));
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
	});

	it('标准布局可用时不注入兜底', () => {
		writeTsserver(path.join(root, 'node_modules', 'typescript'));
		expect(
			resolveTypescriptFallbackPath({ workspaceRoot: root, serverId: 'typescript' }),
		).toBeUndefined();
	});

	it('别名布局缺少标准包时从 @typescript 包取 tsserver', () => {
		const alias = path.join(root, 'node_modules', '@typescript', 'typescript6');
		writeTsserver(alias);
		expect(
			resolveTypescriptFallbackPath({
				workspaceRoot: root,
				serverId: 'typescript',
				command: 'node',
				args: ['lib/cli.mjs'],
			}),
		).toBe(path.join(alias, 'lib', 'tsserver.js'));
	});

	it('pnpm 布局中查找 typescript 包', () => {
		const pnpm = path.join(root, 'node_modules', '.pnpm', 'typescript@7.0.0', 'node_modules', 'typescript');
		writeTsserver(pnpm);
		expect(
			resolveTypescriptFallbackPath({ workspaceRoot: root, serverId: 'typescript' }),
		).toBe(path.join(pnpm, 'lib', 'tsserver.js'));
	});

	it('非 TypeScript 服务器不注入初始化选项', () => {
		expect(
			buildTypescriptInitializationOptions({
				workspaceRoot: root,
				serverId: 'python',
				command: 'node',
				args: ['langserver.index.js'],
			}),
		).toBeUndefined();
	});

	it('别名布局生成 tsserver 初始化选项', () => {
		const alias = path.join(root, 'node_modules', '@typescript', 'typescript6');
		writeTsserver(alias);
		expect(
			buildTypescriptInitializationOptions({ workspaceRoot: root, serverId: 'typescript' }),
		).toEqual({ tsserver: { fallbackPath: path.join(alias, 'lib', 'tsserver.js') } });
	});
});
