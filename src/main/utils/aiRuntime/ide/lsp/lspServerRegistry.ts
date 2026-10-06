/**
 * lspServerRegistry — 可按需下载的语言服务器注册表。
 *
 * 字段口径：
 * - `autoDownload=false` 表示无官方通用预编译分发（如 gopls），仅声明探测与扩展名映射，
 *   能力由用户通过 settings / 插件自行提供，设置面板不提供下载按钮（不置灰、不禁用）。
 * - `intentProbe` 只声明可执行文件名，仅用于「是否主动提示下载」，绝不作为能力门禁。
 * - 下载地址为标准分发形态；部分条目需在运行态从官方目录解析（见 `resolveDownloadUrl`）。
 */
import type { LspServerId } from './lspServerTypes';

/** 单语言服务器注册项 */
export interface LspRegistryEntry {
	/** 唯一标识（与配置合并表的 serverId 一致） */
	id: LspServerId;
	/** 展示名 */
	displayName: string;
	/** 锁定版本 */
	version: string;
	/** 许可标识（设置面板展示，便于用户知悉） */
	license: string;
	/** 是否提供自动下载 */
	autoDownload: boolean;
	/** 下载地址（键为平台标识，`default` 表示平台通用） */
	downloads: Record<string, string>;
	/** 校验文件地址（可选；官方随包校验值时使用） */
	checksumUrl?: string;
	/** 归档形态 */
	archive: 'tar.gz' | 'zip';
	/** 解包后是否剥离唯一顶层目录 */
	stripRoot: boolean;
	/** 启动命令（相对安装根；npm tarball 形态为 `node <cli 相对路径>`） */
	command: string;
	/** 启动参数 */
	args: string[];
	/** 扩展名 → 语言 id */
	extensionToLanguage: Record<string, string>;
	/** 意图探测的可执行文件名（仅存在性） */
	intentProbe: string[];
	/** 是否需要产品托管 JRE（Java） */
	managedRuntime?: 'jre';
	/** 需动态定位的启动器 glob（如 equinox launcher jar） */
	launcherGlob?: string;
	/** 最低 Node 版本（仅校验应用自身 Node） */
	minNodeVersion?: string;
	/** 预估占用字节（用于下载前磁盘空间预检；含解压膨胀余量） */
	estimatedBytes: number;
}

/** 平台标识（`process.platform-process.arch`） */
export function platformKey(): string {
	return `${process.platform}-${process.arch}`;
}

/** 首批语言服务器注册表 */
export const LSP_SERVER_REGISTRY: readonly LspRegistryEntry[] = [
	{
		id: 'python',
		displayName: 'Python (basedpyright)',
		version: '1.40.2',
		license: 'MIT',
		autoDownload: true,
		downloads: {
			default: 'https://registry.npmjs.org/basedpyright/-/basedpyright-1.40.2.tgz',
		},
		archive: 'tar.gz',
		stripRoot: true,
		command: 'node',
		// info 路径相对「安装根」书写：npm tarball 解包时已剥离唯一顶层目录 `package/`
		args: ['langserver.index.js', '--stdio'],
		extensionToLanguage: { '.py': 'python', '.pyi': 'python' },
		intentProbe: ['python', 'python3'],
		minNodeVersion: '14.0.0',
		estimatedBytes: 60 * 1024 * 1024,
	},
	{
		id: 'typescript',
		displayName: 'TypeScript / JavaScript (typescript-language-server)',
		version: '5.1.3',
		license: 'Apache-2.0',
		autoDownload: true,
		downloads: {
			default: 'https://registry.npmjs.org/typescript-language-server/-/typescript-language-server-5.1.3.tgz',
		},
		archive: 'tar.gz',
		stripRoot: true,
		command: 'node',
		// info 同 python：npm tarball 剥离顶层目录后，入口相对安装根
		args: ['lib/cli.mjs', '--stdio'],
		extensionToLanguage: {
			'.ts': 'typescript',
			'.tsx': 'typescriptreact',
			'.js': 'javascript',
			'.jsx': 'javascriptreact',
			'.mjs': 'javascript',
			'.cjs': 'javascript',
		},
		intentProbe: ['node'],
		minNodeVersion: '14.0.0',
		estimatedBytes: 20 * 1024 * 1024,
	},
	{
		id: 'go',
		displayName: 'Go (gopls)',
		version: '0.20.0',
		license: 'BSD-3-Clause',
		autoDownload: false,
		downloads: {},
		archive: 'tar.gz',
		stripRoot: false,
		command: 'gopls',
		args: [],
		extensionToLanguage: { '.go': 'go' },
		intentProbe: ['go'],
		estimatedBytes: 0,
	},
	{
		id: 'java',
		displayName: 'Java (Eclipse JDT LS)',
		version: '1.61.0',
		license: 'EPL-2.0',
		autoDownload: true,
		downloads: {
			default:
				'https://download.eclipse.org/jdtls/milestones/1.61.0/jdt-language-server-1.61.0-202609031315.tar.gz',
		},
		// info 官方随包提供 .sha256（内容为 64 位十六进制摘要）
		checksumUrl:
			'https://download.eclipse.org/jdtls/milestones/1.61.0/jdt-language-server-1.61.0-202609031315.tar.gz.sha256',
		archive: 'tar.gz',
		stripRoot: false,
		command: 'jdtls',
		args: [],
		extensionToLanguage: { '.java': 'java' },
		intentProbe: ['java', 'javac'],
		managedRuntime: 'jre',
		launcherGlob: 'plugins/org.eclipse.equinox.launcher_*.jar',
		estimatedBytes: 220 * 1024 * 1024,
	},
];

/** 按标识取注册项 */
export function getRegistryEntry(id: LspServerId): LspRegistryEntry | undefined {
	return LSP_SERVER_REGISTRY.find((entry) => entry.id === id);
}

/** 解析下载地址（平台键优先，回落 default；无可用地址返回 null） */
export function resolveDownloadUrl(entry: LspRegistryEntry, platform = platformKey()): string | null {
	return entry.downloads[platform] ?? entry.downloads.default ?? null;
}

/** 注册表声明的全部扩展名（供 UI 与配置聚合使用） */
export function registryExtensions(entry: LspRegistryEntry): string[] {
	return Object.keys(entry.extensionToLanguage);
}
