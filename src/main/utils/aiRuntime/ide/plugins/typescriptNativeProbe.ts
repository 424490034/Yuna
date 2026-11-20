/**
 * typescriptNativeProbe — 原生 tsc 语言服务器探测与选择。
 *
 * TypeScript 7 起 `tsc --lsp --stdio` 自带语言服务，旧的 typescript-language-server
 * 依赖的 `lib/tsserver.js` 已不存在。二者对同一扩展名只能保留一个：
 * 原生 tsc 能讲 LSP 时启用原生服务器，否则继续使用 typescript-language-server。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ScopedLspServerConfig } from './pluginLspTypes';

/** 原生 tsc 支持的扩展名映射 */
const TYPESCRIPT_EXTENSIONS: Record<string, string> = {
	'.ts': 'typescript',
	'.tsx': 'typescriptreact',
	'.mts': 'typescript',
	'.cts': 'typescript',
	'.js': 'javascript',
	'.jsx': 'javascriptreact',
	'.mjs': 'javascript',
	'.cjs': 'javascript',
};

/** 探测依赖（测试注入，避免真实执行外部命令） */
export interface TypescriptProbeSeams {
	/** 路径是否存在 */
	exists?: (target: string) => boolean;
	/** 解析真实路径 */
	realpath?: (target: string) => string;
	/** 在 PATH 中解析命令 */
	resolveExecutable?: (name: string, cwd: string) => string | null;
	/** 读取 tsc 版本输出 */
	runVersion?: (tscPath: string, cwd: string) => string | null;
}

/** 默认存在性判断 */
function defaultExists(target: string): boolean {
	try {
		return fs.existsSync(target);
	} catch {
		return false;
	}
}

/** 默认真实路径解析 */
function defaultRealpath(target: string): string {
	try {
		return fs.realpathSync(target);
	} catch {
		return target;
	}
}

/** 默认版本探测（限时 3 秒，失败按无版本处理） */
function defaultRunVersion(tscPath: string, cwd: string): string | null {
	try {
		const stdout = execFileSync(tscPath, ['--version'], {
			cwd,
			encoding: 'utf8',
			timeout: 3_000,
			stdio: ['ignore', 'pipe', 'ignore'],
		});
		return String(stdout).trim();
	} catch {
		return null;
	}
}

/** 工作区是否声明为 TypeScript 项目（避免对无关目录执行外部命令） */
function isTypescriptProject(workspaceRoot: string, exists: (target: string) => boolean): boolean {
	return ['package.json', 'tsconfig.json', 'jsconfig.json'].some((name) =>
		exists(path.join(workspaceRoot, name))
	);
}

/** 取 tsc 所属包目录（非 npm 布局返回 null） */
export function typescriptPackageDir(
	tscPath: string,
	seams: TypescriptProbeSeams = {}
): string | null {
	const exists = seams.exists ?? defaultExists;
	const realpath = seams.realpath ?? defaultRealpath;
	const realPath = realpath(tscPath);
	const binDir = path.dirname(tscPath);
	const candidates = [
		// info <pkg>/bin/tsc：符号链接与全局安装
		...(path.basename(path.dirname(realPath)) === 'bin' ? [path.dirname(path.dirname(realPath))] : []),
		// info Windows 的 node_modules/.bin/tsc.cmd
		path.join(binDir, '..', 'typescript'),
		// info Windows 全局安装布局
		path.join(binDir, 'node_modules', 'typescript'),
	];
	for (const dir of candidates) {
		if (exists(path.join(dir, 'package.json'))) {
			return dir;
		}
	}
	return null;
}

/** 判断 tsc 是否原生支持 LSP */
export function typescriptSpeaksLsp(
	tscPath: string,
	cwd: string,
	seams: TypescriptProbeSeams = {}
): boolean {
	const exists = seams.exists ?? defaultExists;
	const packageDir = typescriptPackageDir(tscPath, seams);
	if (packageDir !== null) {
		// info 仍带 lib/tsserver.js 的是旧版 JavaScript 实现，需由 typescript-language-server 包装
		return !exists(path.join(packageDir, 'lib', 'tsserver.js'));
	}
	const runVersion = seams.runVersion ?? defaultRunVersion;
	const version = runVersion(tscPath, cwd);
	const major = version ? /^Version (\d+)\./.exec(version)?.[1] : undefined;
	return major !== undefined && Number(major) >= 7;
}

/** 解析工作区 tsc 可执行文件（非 TypeScript 项目返回 null） */
export function resolveWorkspaceTsc(
	workspaceRoot: string,
	seams: TypescriptProbeSeams = {}
): string | null {
	const exists = seams.exists ?? defaultExists;
	if (!workspaceRoot || !isTypescriptProject(workspaceRoot, exists)) {
		return null;
	}
	const suffixes = process.platform === 'win32' ? ['', '.cmd', '.exe'] : [''];
	const candidates = [
		...suffixes.map((suffix) => path.join(workspaceRoot, 'node_modules', '.bin', `tsc${suffix}`)),
		path.join(workspaceRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
	];
	for (const candidate of candidates) {
		if (exists(candidate)) {
			return candidate;
		}
	}
	return seams.resolveExecutable?.('tsc', workspaceRoot) ?? null;
}

/**
 * 原生 tsc 能讲 LSP 时替换内置 typescript-language-server。
 * 只替换内置条目；用户插件/设置声明的服务器保持原样。
 */
export function applyNativeTypescriptSelection(
	servers: Record<string, ScopedLspServerConfig>,
	workspaceRoot: string,
	seams: TypescriptProbeSeams = {}
): void {
	const builtinId = 'plugin:yuna-builtin:typescript';
	if (!servers[builtinId]) {
		return;
	}
	const tscPath = resolveWorkspaceTsc(workspaceRoot, seams);
	if (!tscPath || !typescriptSpeaksLsp(tscPath, workspaceRoot, seams)) {
		return;
	}
	delete servers[builtinId];
	servers['plugin:yuna-builtin:typescript-native'] = {
		command: tscPath,
		args: ['--lsp', '--stdio'],
		extensionToLanguage: TYPESCRIPT_EXTENSIONS,
		transport: 'stdio',
		scope: 'builtin',
		source: 'yuna-builtin',
	};
}
