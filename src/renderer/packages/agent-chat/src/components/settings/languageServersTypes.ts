/**
 * 语言服务器管理面板的类型契约（与主进程 lspControlCore 响应形状一致）。
 */

/** 单条语言服务器状态 */
export type LanguageServerStatus = {
	/** 标识 */
	id: string;
	/** 展示名 */
	displayName: string;
	/** 锁定版本 */
	version: string;
	/** 许可标识 */
	license: string;
	/** 是否提供自动下载 */
	autoDownload: boolean;
	/** 安装状态 */
	status: 'not-installed' | 'installing' | 'installed' | 'failed';
	/** 已安装版本 */
	installedVersion: string;
	/** 是否启用 */
	enabled: boolean;
	/** 失败原因 */
	error?: string;
	/** 意图信号（仅用于是否主动提示，不作能力门禁） */
	present: boolean;
	/** 命中的可执行文件名 */
	matched?: string;
	/** 安装进度 */
	progress?: { received: number; total: number };
};

/** 状态查询响应 */
export type LanguageServersStatusResp = {
	/** 是否成功 */
	ok?: boolean;
	/** 总开关 */
	enabled?: boolean;
	/** 工作区桥开关（实验性） */
	workspaceBridge?: boolean;
	/** 工作区诊断门（lsp.workspaceDiagnostics，仅操作者层可改） */
	workspaceDiagnostics?: boolean;
	/** 各条目状态 */
	servers?: LanguageServerStatus[];
	/** 失败原因 */
	error?: string;
};

/** 状态徽标文案键 */
export const LANGUAGE_SERVER_STATUS_KEYS: Record<LanguageServerStatus['status'], string> = {
	'not-installed': 'settings.languageServers.status.not-installed',
	installing: 'settings.languageServers.status.installing',
	installed: 'settings.languageServers.status.installed',
	failed: 'settings.languageServers.status.failed',
};
