/**
 * MCP 市场共享类型：包条目、安装失败反馈与搜索/安装 Hook 契约。
 */
import type { MarketEmptyReason, McpInstallPhase } from './mcpMarketInstallStages';

/** npm MCP 包搜索结果条目（与宿主 McpNpmSearch 返回形状一致） */
export interface McpMarketPackage {
	/** 包名（展示用） */
	name: string;
	/** 描述 */
	description: string;
	/** 最新版本 */
	version: string;
	/** npm 链接 */
	npmLink: string;
	/** 完整包名（安装用，如 @scope/pkg） */
	fullName: string;
	/** 命中的 scope */
	scope: string;
	/** 来源图标 URL（可选） */
	iconUrl?: string;
	/** 兼容后端 icon 字段 */
	icon?: string;
	/** 来源类型（宿主下发时优先使用；缺省按 npmLink 识别） */
	source?: string;
	/** 来源分类（宿主下发时优先使用） */
	sourceKind?: string;
}

/** 安装失败反馈（保留重试所需的包信息） */
export interface McpMarketInstallFailure {
	/** 安装失败的包 */
	pkg: McpMarketPackage;
	/** 失败原因 */
	message: string;
}

/** Hook 入参 */
export interface UseMcpMarketOptions {
	/** 平台 shell（市场通道仅在平台环境可用） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 已安装 server 的 name 集合（命中则禁用重复安装） */
	installedNames: string[];
	/** 安装成功回调（父级刷新 MCP 列表） */
	onInstalled: () => void;
	/** 受控搜索关键词（市场页页头搜索框唯一入口） */
	keyword: string;
}

/** Hook 返回值 */
export interface UseMcpMarketResult {
	/** 搜索中 */
	searching: boolean;
	/** 页内操作错误（如无 shell 时点击安装） */
	error: string | null;
	/** 当前筛选值（'' 表示全部） */
	filter: string;
	/** 更新筛选值 */
	setFilter: (next: string) => void;
	/** 安装中的包 */
	installing: McpMarketPackage | null;
	/** 待确认安装的包 */
	pendingInstall: McpMarketPackage | null;
	/** 安装阶段 */
	installPhase: McpInstallPhase;
	/** 已安装 name 集合 */
	installedSet: Set<string>;
	/** 筛选后的结果 */
	filtered: McpMarketPackage[];
	/** 空态真实原因（null 表示不展示空态） */
	emptyReason: MarketEmptyReason | null;
	/** 点击安装（先打开确认框） */
	requestInstall: (pkg: McpMarketPackage) => void;
	/** 确认安装 */
	confirmInstall: () => Promise<void>;
	/** 取消安装 */
	cancelInstall: () => void;
	/** 失败后重试（重新走确认） */
	retryInstall: () => void;
	/** 搜索失败后重试 */
	retrySearch: () => void;
}
