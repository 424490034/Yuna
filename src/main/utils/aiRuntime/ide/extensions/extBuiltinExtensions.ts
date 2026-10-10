/**
 * extBuiltinExtensions — 随应用分发的内置扩展。
 *
 * 语义与 VS Code 的 `extensions/` 目录一致：内置扩展随应用产物分发、默认启用、不可卸载；
 * 用户仍可禁用（禁用结果作为「用户覆盖」写入注册表，重新分发或升级时不被清除）。
 *
 * 与「已装扩展」的差别只有两点：安装路径来自应用产物目录（而非 userData 托管根），
 * 以及卸载被拒绝。列表、清单解析、激活索引、宿主注册等一律共用同一条链路。
 *
 * 产物由 `scripts/ext-host-node/build-tslf.mjs` 产出到宿主 bundle 同目录
 * （`dist-electron/ext-host-node/builtin-extensions/`，随 dist-electron 一并打包）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { ExtInstallSource, ExtRegistryEntry } from './extRegistry';

/** 内置扩展来源标记 */
export const BUILTIN_SOURCE: ExtInstallSource = 'builtin';

/** 内置扩展定义（id / 版本 / 产物目录名） */
export interface ExtBuiltinExtensionDef {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 扩展版本（与官方清单一致） */
	version: string;
	/** 内置扩展根下的目录名 */
	dirName: string;
}

/**
 * 随应用分发的内置扩展清单。
 *
 * `vscode.typescript-language-features` 的 `main` 入口是 Node 版：在 Node 扩展宿主中运行时，
 * tsserver 以 Node 方式加载 TS 插件，扩展声明的 `contributes.typescriptServerPlugins`
 * （styled-components 的 CSS 属性补全即依赖 `@styled/typescript-styled-plugin`）才生效。
 * 浏览器版（`browser` 入口）走 web tsserver，其插件加载器要求插件自带 `browser` 字段，
 * 仅声明 `main` 的 TS 插件会被拒绝——这是「扩展逻辑必须在 Node 里跑」的落点。
 */
export const BUILTIN_EXTENSIONS: readonly ExtBuiltinExtensionDef[] = [
	{
		id: 'vscode.typescript-language-features',
		version: '10.0.0',
		dirName: 'typescript-language-features',
	},
];

/**
 * 内置扩展根目录（由应用路径推导）。
 *
 * 打包后 `app.getAppPath()` 指向 `app.asar`：asar 内文件无法被子进程 `require`，
 * 而宿主在 `asarUnpack` 后位于 `app.asar.unpacked`，故显式换到解包目录。
 */
export function builtinExtensionsRootUnder(appPath: string): string {
	const base =
		typeof appPath === 'string' && appPath.includes('app.asar')
			? appPath.replace('app.asar', 'app.asar.unpacked')
			: typeof appPath === 'string'
				? appPath
				: '';
	return path.join(base, 'dist-electron', 'ext-host-node', 'builtin-extensions');
}

/**
 * 内置扩展根目录（真实运行时）。
 *
 * 取不到应用路径时返回 null（例如非 Electron 环境下的单元测试）：此时一律按「内置扩展未分发」
 * 处理，读取路径因此不会因工作区里恰好存在构建产物而耦合到测试环境。
 */
export function builtinExtensionsRoot(): string | null {
	try {
		const appPath = app?.getAppPath?.();
		return typeof appPath === 'string' && appPath ? builtinExtensionsRootUnder(appPath) : null;
	} catch {
		return null;
	}
}

/** 是否为内置扩展 id */
export function isBuiltinExtensionId(id: string): boolean {
	return BUILTIN_EXTENSIONS.some((def) => def.id === id);
}

/** 内置扩展产物是否已就绪（缺产物视为未分发，跳过以免宿主注册报错） */
export function isBuiltinExtensionAvailable(def: ExtBuiltinExtensionDef, root: string | null): boolean {
	if (!root) {
		return false;
	}
	try {
		return fs.existsSync(path.join(root, def.dirName, 'package.json'));
	} catch {
		return false;
	}
}

/**
 * 内置扩展的注册表条目。
 *
 * 安装路径与版本由应用产物决定（注册表不可篡改），`enabled` / `status` 沿用用户覆盖
 * （注册表中同 id 的条目即用户覆盖，见 `mergeBuiltinEntries`）。
 * 产物缺失的内置扩展不产出条目（未分发时不改变既有行为）。
 */
export function builtinRegistryEntries(
	persisted: readonly ExtRegistryEntry[],
	root: string | null
): ExtRegistryEntry[] {
	if (!root) {
		return [];
	}
	const overrides = new Map(persisted.map((entry) => [entry.id, entry]));
	const entries: ExtRegistryEntry[] = [];
	for (const def of BUILTIN_EXTENSIONS) {
		if (!isBuiltinExtensionAvailable(def, root)) {
			continue;
		}
		const override = overrides.get(def.id);
		entries.push({
			id: def.id,
			version: def.version,
			source: BUILTIN_SOURCE,
			enabled: override ? override.enabled : true,
			status: override ? override.status : 'installed',
			installPath: path.join(root, def.dirName),
			installedAt: 0,
			isBuiltin: true,
		});
	}
	return entries;
}

/**
 * 取单条内置扩展的注册表条目（未分发返回 null）。
 *
 * 供启停 / 熔断 / 重启等写入路径使用：内置扩展未必有持久化条目，
 * 需按定义合成基线后再叠加用户变更。
 */
export function builtinEntryById(id: string, root: string | null): ExtRegistryEntry | null {
	return builtinRegistryEntries([], root).find((entry) => entry.id === id) ?? null;
}

/**
 * 合并注册表条目与内置扩展。
 *
 * 同 id 时以内置定义为准（安装路径与版本不可被注册表篡改），仅沿用用户覆盖的启用位与状态；
 * 非内置 id 原样保留。返回按 id 升序，便于面板稳定排序。
 */
export function mergeBuiltinEntries(
	persisted: readonly ExtRegistryEntry[],
	root: string | null
): ExtRegistryEntry[] {
	const builtin = builtinRegistryEntries(persisted, root);
	const builtinIds = new Set(builtin.map((entry) => entry.id));
	return [...builtin, ...persisted.filter((entry) => !builtinIds.has(entry.id))].sort((left, right) =>
		left.id.localeCompare(right.id)
	);
}
