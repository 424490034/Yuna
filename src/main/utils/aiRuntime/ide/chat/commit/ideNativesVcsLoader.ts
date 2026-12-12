/**
 * 原生 Git 引擎包加载器：按固定根目录定位 @yuna-platform/ide-natives 根入口，
 * 复制到用户目录并把 import.meta.dir 改写为 dirname 后动态导入真实 ESM。
 *
 * 加载顺序：YUNA_IDE_NATIVES_ROOT → resources/ide/node_modules → build/ide/dist/node_modules → build/ide/vendor。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { mapNativeError, unavailable } from './ideNativesVcsErrors';
import type { IdeNativesEntry, IdeNativesModule, IdeNativesRootInput } from './ideNativesVcsTypes';

/** 原生包根入口后缀 */
const ENTRY_SUFFIX = path.join('@yuna-platform', 'ide-natives', 'native', 'index.js');

/** 动态导入执行器类型 */
type DynamicImporter = (specifier: string) => Promise<unknown>;

/** 动态导入执行器：绕过打包器/测试转译，确保加载真实 ESM */
const dynamicImport = new Function('specifier', 'return import(specifier)') as DynamicImporter;

/** 已加载模块缓存 */
let cachedModule: Promise<IdeNativesModule> | null = null;
/** 测试注入值：undefined 未注入，null 模拟不可用 */
let injectedModule: IdeNativesModule | null | undefined;

/** 读取 Electron resources 目录 */
function readResourcesPath(): string | undefined {
	const value = (process as unknown as { resourcesPath?: unknown }).resourcesPath;
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** 按优先级解析候选根目录 */
export function resolveIdeNativesRoots(input: IdeNativesRootInput = {}): string[] {
	const roots: string[] = [];
	const envRoot = input.envRoot ?? process.env.YUNA_IDE_NATIVES_ROOT;
	if (envRoot) roots.push(envRoot);
	const resourcesPath = input.resourcesPath ?? readResourcesPath();
	if (resourcesPath) roots.push(path.join(resourcesPath, 'ide', 'node_modules'));
	const cwd = input.cwd ?? process.cwd();
	roots.push(path.join(cwd, 'build', 'ide', 'dist', 'node_modules'));
	roots.push(path.join(cwd, 'build', 'ide', 'vendor'));
	return roots;
}

/** 找到第一个存在的原生入口 */
export function resolveIdeNativesEntry(input: IdeNativesRootInput = {}): IdeNativesEntry | null {
	for (const root of resolveIdeNativesRoots(input)) {
		const entry = path.join(root, ENTRY_SUFFIX);
		if (fs.existsSync(entry)) return { root, entry };
	}
	return null;
}

/** 首次加载前把原生缓存目录固定到 userData，避免污染用户主目录 */
export function prepareIdeNativesDir(userDataDir?: string): string {
	const existing = process.env.YUNA_IDE_NATIVES_DIR;
	if (existing) return existing;
	const dir = path.join(userDataDir ?? app.getPath('userData'), 'native-runtime', 'ide-natives');
	fs.mkdirSync(dir, { recursive: true });
	process.env.YUNA_IDE_NATIVES_DIR = dir;
	return dir;
}

/** 递归复制原生 JS 包（跳过二进制插件，插件由平台 leaf 提供） */
function copyNativePackage(sourceDir: string, targetDir: string): void {
	fs.mkdirSync(targetDir, { recursive: true });
	for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
		const from = path.join(sourceDir, entry.name);
		const to = path.join(targetDir, entry.name);
		if (entry.isDirectory()) {
			copyNativePackage(from, to);
			continue;
		}
		if (!entry.isFile()) continue;
		fs.copyFileSync(from, to);
	}
}

/** 将复制的原生 JS 中的 import.meta.dir 改写为 Node 支持的 dirname */
function patchNativeJs(dir: string): void {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const target = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			patchNativeJs(target);
			continue;
		}
		if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
		const text = fs.readFileSync(target, 'utf8');
		if (!text.includes('import.meta.dir')) continue;
		fs.writeFileSync(target, text.replace(/\bimport\.meta\.dir\b/g, 'import.meta.dirname'), 'utf8');
	}
}

/** 计算运行时副本根目录（不污染用户项目与安装目录） */
function resolveRuntimeNativeBase(): string {
	const override = process.env.YUNA_IDE_NATIVES_RUNTIME;
	if (override && override.trim()) return override;
	try {
		return path.join(app.getPath('userData'), 'native-runtime', 'ide-natives-module');
	} catch {
		return path.join(os.tmpdir(), 'yuna-ide-natives-runtime');
	}
}

/** 复制并改写原生包，返回可被 Node 加载的入口；平台 leaf 以目录联接复用 */
function prepareRuntimeEntry(sourceEntry: string): string {
	const sourcePackageDir = path.dirname(path.dirname(sourceEntry));
	const sourceScopeDir = path.dirname(sourcePackageDir);
	const runtimeScopeDir = path.join(resolveRuntimeNativeBase(), '@yuna-platform');
	fs.rmSync(runtimeScopeDir, { recursive: true, force: true });
	fs.mkdirSync(runtimeScopeDir, { recursive: true });
	const targetPackageDir = path.join(runtimeScopeDir, path.basename(sourcePackageDir));
	copyNativePackage(sourcePackageDir, targetPackageDir);
	patchNativeJs(targetPackageDir);
	for (const entry of fs.readdirSync(sourceScopeDir, { withFileTypes: true })) {
		if (!entry.isDirectory() || !entry.name.startsWith('ide-natives-')) continue;
		const sourceLeaf = path.join(sourceScopeDir, entry.name);
		const targetLeaf = path.join(runtimeScopeDir, entry.name);
		try {
			fs.symlinkSync(sourceLeaf, targetLeaf, 'junction');
		} catch (error) {
			throw unavailable(`无法建立平台原生包目录联接：${entry.name}（${error instanceof Error ? error.message : String(error)}）`);
		}
	}
	return path.join(targetPackageDir, 'native', 'index.js');
}

/** 校验模块导出 */
function assertModule(value: unknown): IdeNativesModule {
	if (typeof value !== 'object' || value === null) throw unavailable('原生模块未返回模块对象');
	if (typeof (value as { vcsGitDiscover?: unknown }).vcsGitDiscover !== 'function') {
		throw unavailable('原生模块缺少 vcsGitDiscover');
	}
	return value as IdeNativesModule;
}

/** 加载原生模块 */
async function importIdeNatives(): Promise<IdeNativesModule> {
	const resolved = resolveIdeNativesEntry();
	if (!resolved) throw unavailable('未找到 @yuna-platform/ide-natives 原生包');
	prepareIdeNativesDir();
	const runtimeEntry = prepareRuntimeEntry(resolved.entry);
	return assertModule(await dynamicImport(pathToFileURL(runtimeEntry).href));
}

/** 获取原生模块；失败时清空缓存以便重试 */
export function loadIdeNatives(): Promise<IdeNativesModule> {
	if (injectedModule !== undefined) {
		return injectedModule === null
			? Promise.reject(unavailable('原生模块已被测试置为空'))
			: Promise.resolve(injectedModule);
	}
	if (!cachedModule) {
		cachedModule = importIdeNatives().catch((error: unknown) => {
			cachedModule = null;
			throw mapNativeError(error);
		});
	}
	return cachedModule;
}

/** 测试注入原生模块；传 null 模拟不可用 */
export function setIdeNativesModuleForTests(module: IdeNativesModule | null): void {
	injectedModule = module;
	cachedModule = null;
}

/** 清除测试注入与模块缓存 */
export function resetIdeNativesForTests(): void {
	injectedModule = undefined;
	cachedModule = null;
}
