/**
 * lspServerCommands — 已安装语言服务器 → 生效配置（ScopedLspServerConfig）。
 *
 * 运行时保证：
 * - JS 形态（basedpyright / typescript-language-server）以 Electron 自带 Node 运行
 *   （`ELECTRON_RUN_AS_NODE=1`），不依赖用户安装 Node；
 * - Java 形态以产品托管的 JRE 运行，不读系统 PATH；
 * - 无官方分发的条目（gopls）不出配置，能力由用户自行提供。
 */
import path from 'node:path';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { buildJdtLaunchSpec, jdtConfigDirName } from './lspJavaCommand';
import { resolveJavaExecutable } from './managedJre';
import type { LspRegistryEntry } from './lspServerRegistry';

/** 构造生效配置的入参 */
export interface BuildScopedConfigInput {
	/** 注册项 */
	entry: LspRegistryEntry;
	/** 安装目录绝对路径 */
	installDir: string;
	/** 托管 JRE 目录（Java 形态必填） */
	jreDir?: string;
	/** JDT LS 工作区缓存目录（缺省取安装目录下 workspace） */
	dataDir?: string;
	/** 已定位的 launcher jar（Java 形态必填） */
	launcherJar?: string | null;
	/** 平台标识（缺省取当前平台） */
	platform?: string;
	/** Node 可执行文件（缺省取当前进程可执行文件，即以 Electron 内置 Node 运行） */
	execPath?: string;
}

/** 由安装目录构造生效配置；无法构造时返回 null（该条目跳过，不影响其他语言） */
export function buildScopedConfig(input: BuildScopedConfigInput): ScopedLspServerConfig | null {
	const { entry, installDir } = input;
	const base = {
		extensionToLanguage: entry.extensionToLanguage,
		transport: 'stdio' as const,
		scope: 'downloaded' as const,
		source: 'downloaded',
	};
	if (!entry.autoDownload) {
		return null;
	}
	if (entry.managedRuntime === 'jre') {
		const javaExecutable = input.jreDir ? resolveJavaExecutable(input.jreDir, input.platform) : null;
		if (!javaExecutable || !input.launcherJar) {
			return null;
		}
		const spec = buildJdtLaunchSpec({
			javaExecutable,
			launcherJar: input.launcherJar,
			configurationDir: path.join(installDir, jdtConfigDirName(input.platform)),
			dataDir: input.dataDir ?? path.join(installDir, 'workspace'),
		});
		return { ...base, command: spec.command, args: spec.args };
	}
	if (entry.command === 'node') {
		const script = path.join(installDir, entry.args[0] ?? '');
		return {
			...base,
			command: input.execPath ?? process.execPath,
			args: [script, ...entry.args.slice(1)],
			// info 以 Electron 内置 Node 运行语言服务器，用户无需安装 Node
			env: { ELECTRON_RUN_AS_NODE: '1' },
		};
	}
	return null;
}
