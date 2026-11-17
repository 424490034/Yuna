/**
 * bundledNativeLsp — 系统已安装的 Rust / C/C++ 语言服务器探测。
 *
 * 仅当可执行文件存在时生成内置配置，不主动下载、不因缺失而报错；
 * 与插件声明的同扩展名服务器并存时，按来源层优先级路由。
 */
import type { ExecutableResolver } from '../lsp/languageIntentProbe';
import { createPathExecutableResolver } from '../lsp/languageIntentProbe';
import type { ScopedLspServerConfig } from './pluginLspTypes';

/** clangd 覆盖的 C/C++/Objective-C 扩展名 */
const CLANG_EXTENSIONS: Record<string, string> = {
	'.c': 'c',
	'.cpp': 'cpp',
	'.cc': 'cpp',
	'.cxx': 'cpp',
	'.h': 'c',
	'.hpp': 'cpp',
	'.hxx': 'cpp',
	'.cu': 'cuda',
	'.cuh': 'cuda',
	'.m': 'objective-c',
	'.mm': 'objective-cpp',
};

/** 探测依赖（测试注入） */
export interface BundledNativeLspSeams {
	/** 可执行文件解析器 */
	resolveExecutable?: ExecutableResolver;
}

/** 生成内置 Rust / C/C++ 配置（可执行文件缺失的条目省略） */
export function getBuiltinNativeScopedServers(
	seams: BundledNativeLspSeams = {}
): Record<string, ScopedLspServerConfig> {
	const resolveExecutable = seams.resolveExecutable ?? createPathExecutableResolver();
	const servers: Record<string, ScopedLspServerConfig> = {};
	const rustAnalyzer = resolveExecutable('rust-analyzer');
	if (rustAnalyzer) {
		servers['plugin:yuna-builtin:rust-analyzer'] = {
			command: rustAnalyzer,
			args: [],
			extensionToLanguage: { '.rs': 'rust' },
			transport: 'stdio',
			scope: 'builtin',
			source: 'yuna-builtin',
		};
	}
	const clangd = resolveExecutable('clangd');
	if (clangd) {
		servers['plugin:yuna-builtin:clangd'] = {
			command: clangd,
			args: ['--background-index', '--clang-tidy', '--header-insertion=iwyu'],
			extensionToLanguage: { ...CLANG_EXTENSIONS },
			transport: 'stdio',
			scope: 'builtin',
			source: 'yuna-builtin',
		};
	}
	return servers;
}
