/**
 * lspTypescriptFallback — 别名 TypeScript 安装的 tsserver 兜底路径。
 *
 * typescript-language-server 默认加载工作区的 `node_modules/typescript`；
 * 别名布局（如 `typescript` 指向仅 API 的包，而真实 tsserver 位于
 * `@typescript/*`）会让服务器在 initialize 阶段退出。此处在别名包中
 * 定位可用的 `lib/tsserver.js`，通过 `initializationOptions.tsserver.fallbackPath`
 * 交给服务器兜底使用。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 兜底路径解析入参 */
export interface TypescriptFallbackInput {
	/** 工作区根 */
	workspaceRoot: string;
	/** 服务器标识（缺省按 command/args 判断） */
	serverId?: string;
	/** 启动命令 */
	command?: string;
	/** 启动参数 */
	args?: readonly string[];
}

/** 判定配置是否指向 TypeScript 服务器 */
function isTypescriptServer(input: TypescriptFallbackInput): boolean {
	const text = [input.serverId ?? '', input.command ?? '', ...(input.args ?? [])].join(' ').toLowerCase();
	return text.includes('typescript') || text.includes('tsserver');
}

/** 包目录内是否存在可用的 tsserver.js */
function hasTsserver(packageDir: string): boolean {
	return fs.existsSync(path.join(packageDir, 'lib', 'tsserver.js'));
}

/** 列出目录下的子目录名（读取失败返回空数组） */
function listDirectories(dir: string): string[] {
	try {
		return fs
			.readdirSync(dir, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name)
			.sort();
	} catch {
		return [];
	}
}

/** 在 pnpm 布局中查找 typescript 包 */
function findPnpmTypescript(nodeModules: string): string | null {
	for (const entry of listDirectories(path.join(nodeModules, '.pnpm'))) {
		const candidate = path.join(nodeModules, '.pnpm', entry, 'node_modules', 'typescript');
		if (hasTsserver(candidate)) {
			return candidate;
		}
	}
	return null;
}

/**
 * 解析别名 TypeScript 的 tsserver 兜底路径。
 * 标准布局可用或不涉及 TypeScript 时返回 undefined。
 * @param input 解析入参
 * @returns tsserver.js 绝对路径或 undefined
 */
export function resolveTypescriptFallbackPath(input: TypescriptFallbackInput): string | undefined {
	if (!isTypescriptServer(input)) {
		return undefined;
	}
	const nodeModules = path.join(path.resolve(input.workspaceRoot), 'node_modules');
	if (hasTsserver(path.join(nodeModules, 'typescript'))) {
		return undefined;
	}
	const aliases = listDirectories(path.join(nodeModules, '@typescript'));
	for (const alias of aliases) {
		const candidate = path.join(nodeModules, '@typescript', alias);
		if (hasTsserver(candidate)) {
			return path.join(candidate, 'lib', 'tsserver.js');
		}
	}
	const pnpm = findPnpmTypescript(nodeModules);
	return pnpm ? path.join(pnpm, 'lib', 'tsserver.js') : undefined;
}

/**
 * 构造 TypeScript 服务器的 initializationOptions；无兜底需求时返回 undefined。
 * @param input 解析入参
 * @returns initializationOptions 或 undefined
 */
export function buildTypescriptInitializationOptions(
	input: TypescriptFallbackInput,
): Record<string, unknown> | undefined {
	const fallbackPath = resolveTypescriptFallbackPath(input);
	return fallbackPath ? { tsserver: { fallbackPath } } : undefined;
}
