/**
 * lspServerTypes — 语言服务器标识与安装状态类型。
 */

/** 首批支持的语言服务器标识 */
export type LspServerId = 'python' | 'typescript' | 'go' | 'java';

/** 安装状态 */
export type LspInstallStatus = 'not-installed' | 'installing' | 'installed' | 'failed';

/** 单个语言服务器的持久化状态（`userData/language-servers/state.json` 条目） */
export interface LspServerInstallState {
	/** 语言服务器标识 */
	id: LspServerId;
	/** 已安装版本（未安装为空串） */
	version: string;
	/** 安装状态 */
	status: LspInstallStatus;
	/** 是否启用（用户开关） */
	enabled: boolean;
	/** 安装完成时间戳（ms） */
	installedAt?: number;
	/** 安装目录指纹（mtime:size），用于判断重复安装能否跳过下载 */
	installStamp?: string;
	/** 最近一次失败原因 */
	error?: string;
}

/** 安装状态文件结构 */
export interface LspInstallStateFile {
	/** 状态版本（便于未来迁移） */
	version: 1;
	/** 各语言服务器状态 */
	servers: Partial<Record<LspServerId, LspServerInstallState>>;
	/** 语言支持总开关（与 settings 同口径冗余，便于主进程快速判定） */
	enabled: boolean;
	/** 工作区桥开关：把 IDE 工作区投射到扩展宿主的语言服务（实验性；默认关闭） */
	workspaceBridge: boolean;
}

/** 新建空白状态文件 */
export function createEmptyStateFile(): LspInstallStateFile {
	return { version: 1, servers: {}, enabled: false, workspaceBridge: false };
}
