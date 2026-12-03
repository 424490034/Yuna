/**
 * 主进程原生 Git 提交引擎适配层：按固定根目录动态导入随 IDE worker 分发的原生包，
 * 做能力探测、错误归一化，并暴露最小类型接口。
 *
 * 加载顺序：YUNA_PI_NATIVES_ROOT → resources/ide/node_modules → build/ide/dist/node_modules → build/ide/vendor。
 * 只导入根入口，不导入 /vcs 子路径，也不使用裸包名。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { EXPECTED_ENGINE_VERSION } from '../../../../ai/tools/ide/engineVersion.generated';
/** 进行中的 Git 操作类型 */
export type PiVcsOperation = 'merge' | 'cherry-pick' | 'revert' | 'rebase' | 'am' | 'unmerged-index';
/** 原生提交选项 */
export interface PiCommitOptions { indexPath: string; expectedHead?: string; amend?: boolean; noVerify?: boolean; }
/** 原生对账提交结果 */
export interface PiReconciledCommit { sha: string; indexNotes: string[]; }
/** 已入库 blob 的同路径变更 */
export interface PiBlobChange { path: string; oldId?: string; newId?: string; oldMode?: string; newMode?: string; }
/** 补丁写入选项 */
export interface PiApplyOptions { cached?: boolean; indexPath?: string; }
/** 原生仓库能力面 */
export interface PiVcsRepo {
	commitReconciled(message: string, options: PiCommitOptions, selection: string, signal?: AbortSignal): Promise<PiReconciledCommit>;
	diffBlobs(change: PiBlobChange, binary: boolean, signal?: AbortSignal): Promise<string>;
	operationKind(signal?: AbortSignal): Promise<PiVcsOperation | null>;
	readTreeKeepingSparse(treeish: string, indexPath: string, signal?: AbortSignal): Promise<void>;
	applyPatch(patch: string, options: PiApplyOptions, signal?: AbortSignal): Promise<void>;
}
/** 原生模块最小能力面 */
export interface PiNativesModule {
	vcsGitDiscover(dir: string): PiVcsRepo | null;
	vcsJoinPatches?: (parts: string[]) => string;
}
/** 根目录解析入参 */
export interface PiNativesRootInput { cwd?: string; envRoot?: string; resourcesPath?: string; }
/** 已解析的原生入口 */
export interface PiNativesEntry { root: string; entry: string; }
interface NativeVcsErrorShape { name?: unknown; code?: unknown; message?: unknown; stdout?: unknown; stderr?: unknown; }
type DynamicImporter = (specifier: string) => Promise<unknown>;
const ENTRY_SUFFIX = path.join('@oh-my-pi', 'pi-natives', 'native', 'index.js');
/** 原生引擎能力缺失时统一给出的修复提示（版本派生自单一来源） */
const REPAIR_HINT = `请运行 node scripts/bundle-ide-tool.mjs，并检查 worker 引擎版本是否为 ${EXPECTED_ENGINE_VERSION}`;
/** 动态导入执行器：绕过打包器/测试转译，确保加载真实 ESM */
const dynamicImport = new Function('specifier', 'return import(specifier)') as DynamicImporter;
let cachedModule: Promise<PiNativesModule> | null = null;
let injectedModule: PiNativesModule | null | undefined;

/** 原生引擎错误：保留 code/stdout/stderr，供上层按 code 分流 */
export class PiNativesError extends Error {
	readonly code: string;
	readonly stdout: string;
	readonly stderr: string;

	constructor(input: { code: string; message: string; stdout?: string; stderr?: string }) {
		super(input.message);
		this.name = 'PiNativesError';
		this.code = input.code;
		this.stdout = input.stdout ?? '';
		this.stderr = input.stderr ?? '';
	}
}
/** 判断是否为适配层错误 */
export function isPiNativesError(error: unknown, code?: string): error is PiNativesError {
	return error instanceof PiNativesError && (code === undefined || error.code === code);
}
/** 判断原生 VcsError；不依赖 instanceof */
function isNativeVcsError(error: unknown): error is NativeVcsErrorShape {
	return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'VcsError';
}
/** 读取字符串字段 */
function readString(value: unknown): string {
	return typeof value === 'string' ? value : '';
}
/** 判断是否为索引锁冲突 */
function isIndexLockError(message: string, stderr: string): boolean {
	return /index\.lock|could not lock|unable to create .*lock/i.test(`${message}\n${stderr}`);
}
/** 把原生错误映射为适配层错误；索引锁改为可读中文提示 */
export function mapNativeError(error: unknown): PiNativesError {
	if (error instanceof PiNativesError) return error;
	if (isNativeVcsError(error)) {
		const code = readString(error.code) || 'VcsError';
		const message = readString(error.message) || code;
		const stderr = readString(error.stderr);
		if (isIndexLockError(message, stderr)) {
			return new PiNativesError({
				code: 'IndexLocked',
				message: '共享索引被占用（index.lock），请结束占用该索引的 Git 操作后重试。',
				stdout: readString(error.stdout),
				stderr,
			});
		}
		return new PiNativesError({ code, message, stdout: readString(error.stdout), stderr });
	}
	if (error instanceof Error) return new PiNativesError({ code: 'Unknown', message: error.message });
	return new PiNativesError({ code: 'Unknown', message: String(error) });
}

/** 组装可用性错误 */
function unavailable(detail: string): PiNativesError {
	return new PiNativesError({ code: 'Unavailable', message: `本地 Git 提交引擎不可用：${detail}。${REPAIR_HINT}。` });
}

/** 读取 Electron resources 目录 */
function readResourcesPath(): string | undefined {
	const value = (process as unknown as { resourcesPath?: unknown }).resourcesPath;
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** 按优先级解析候选根目录 */
export function resolvePiNativesRoots(input: PiNativesRootInput = {}): string[] {
	const roots: string[] = [];
	const envRoot = input.envRoot ?? process.env.YUNA_PI_NATIVES_ROOT;
	if (envRoot) roots.push(envRoot);
	const resourcesPath = input.resourcesPath ?? readResourcesPath();
	if (resourcesPath) roots.push(path.join(resourcesPath, 'ide', 'node_modules'));
	const cwd = input.cwd ?? process.cwd();
	roots.push(path.join(cwd, 'build', 'ide', 'dist', 'node_modules'));
	roots.push(path.join(cwd, 'build', 'ide', 'vendor'));
	return roots;
}

/** 找到第一个存在的原生入口 */
export function resolvePiNativesEntry(input: PiNativesRootInput = {}): PiNativesEntry | null {
	for (const root of resolvePiNativesRoots(input)) {
		const entry = path.join(root, ENTRY_SUFFIX);
		if (fs.existsSync(entry)) return { root, entry };
	}
	return null;
}

/** 首次加载前把原生缓存目录固定到 userData，避免污染用户主目录 */
export function preparePiNativesDir(userDataDir?: string): string {
	const existing = process.env.PI_NATIVES_DIR;
	if (existing) return existing;
	const dir = path.join(userDataDir ?? app.getPath('userData'), 'native-runtime', 'pi-natives');
	fs.mkdirSync(dir, { recursive: true });
	process.env.PI_NATIVES_DIR = dir;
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
	const override = process.env.YUNA_PI_NATIVES_RUNTIME;
	if (override && override.trim()) return override;
	try {
		return path.join(app.getPath('userData'), 'native-runtime', 'pi-natives-module');
	} catch {
		return path.join(os.tmpdir(), 'yuna-pi-natives-runtime');
	}
}

/** 复制并改写原生包，返回可被 Node 加载的入口；平台 leaf 以目录联接复用 */
function prepareRuntimeEntry(sourceEntry: string): string {
	const sourcePackageDir = path.dirname(path.dirname(sourceEntry));
	const sourceScopeDir = path.dirname(sourcePackageDir);
	const runtimeScopeDir = path.join(resolveRuntimeNativeBase(), '@oh-my-pi');
	fs.rmSync(runtimeScopeDir, { recursive: true, force: true });
	fs.mkdirSync(runtimeScopeDir, { recursive: true });
	const targetPackageDir = path.join(runtimeScopeDir, path.basename(sourcePackageDir));
	copyNativePackage(sourcePackageDir, targetPackageDir);
	patchNativeJs(targetPackageDir);
	for (const entry of fs.readdirSync(sourceScopeDir, { withFileTypes: true })) {
		if (!entry.isDirectory() || !entry.name.startsWith('pi-natives-')) continue;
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
function assertModule(value: unknown): PiNativesModule {
	if (typeof value !== 'object' || value === null) throw unavailable('原生模块未返回模块对象');
	if (typeof (value as { vcsGitDiscover?: unknown }).vcsGitDiscover !== 'function') {
		throw unavailable('原生模块缺少 vcsGitDiscover');
	}
	return value as PiNativesModule;
}

/** 校验仓库能力与版本缺口，缺失时硬失败 */
export function assertRepoCapabilities(repo: PiVcsRepo): void {
	const candidate = repo as unknown as Record<string, unknown>;
	for (const name of ['commitReconciled', 'diffBlobs', 'operationKind', 'readTreeKeepingSparse', 'applyPatch']) {
		if (typeof candidate[name] !== 'function') throw unavailable(`原生 Git 能力缺失（${name}）`);
	}
}

/** 包装仓库方法并统一映射原生错误 */
function wrapRepo(repo: PiVcsRepo): PiVcsRepo {
	const wrap = <T>(run: () => Promise<T>): Promise<T> => run().catch((error: unknown) => { throw mapNativeError(error); });
	return {
		commitReconciled: (message, options, selection, signal) =>
			wrap(() => repo.commitReconciled(message, options, selection, signal)),
		diffBlobs: (change, binary, signal) => wrap(() => repo.diffBlobs(change, binary, signal)),
		operationKind: (signal) => wrap(() => repo.operationKind(signal)),
		readTreeKeepingSparse: (treeish, indexPath, signal) =>
			wrap(() => repo.readTreeKeepingSparse(treeish, indexPath, signal)),
		applyPatch: (patch, options, signal) => wrap(() => repo.applyPatch(patch, options, signal)),
	};
}
/** 加载原生模块 */
async function importPiNatives(): Promise<PiNativesModule> {
	const resolved = resolvePiNativesEntry();
	if (!resolved) throw unavailable('未找到 @oh-my-pi/pi-natives 原生包');
	preparePiNativesDir();
	const runtimeEntry = prepareRuntimeEntry(resolved.entry);
	return assertModule(await dynamicImport(pathToFileURL(runtimeEntry).href));
}
export function loadPiNatives(): Promise<PiNativesModule> {
	if (injectedModule !== undefined) {
		return injectedModule === null
			? Promise.reject(unavailable('原生模块已被测试置为空'))
			: Promise.resolve(injectedModule);
	}
	if (!cachedModule) {
		cachedModule = importPiNatives().catch((error: unknown) => {
			cachedModule = null;
			throw mapNativeError(error);
		});
	}
	return cachedModule;
}

/** 发现并包装仓库；不在仓库内返回 null */
export async function openPiVcsRepo(dir: string): Promise<PiVcsRepo | null> {
	const natives = await loadPiNatives();
	const repo = natives.vcsGitDiscover(dir);
	if (!repo) return null;
	assertRepoCapabilities(repo);
	return wrapRepo(repo);
}

/** 测试注入原生模块；传 null 模拟不可用 */
export function setPiNativesModuleForTests(module: PiNativesModule | null): void {
	injectedModule = module;
	cachedModule = null;
}

/** 清除测试注入与模块缓存 */
export function resetPiNativesForTests(): void {
	injectedModule = undefined;
	cachedModule = null;
}
