/**
 * MCP 市场安装阶段与空态判定纯逻辑，供视图与测试复用。
 * 阶段状态只由真实可观测状态推导，不使用计时器伪造进度。
 */

/** 安装阶段标识（数组顺序即展示顺序） */
export type McpInstallStageId = 'confirm' | 'download' | 'register' | 'connect' | 'done';

/** 单个阶段状态 */
export type McpInstallStageStatus = 'pending' | 'active' | 'done';

/** 展示用阶段条目 */
export interface McpInstallStageItem {
	/** 阶段标识 */
	id: McpInstallStageId;
	/** 阶段状态 */
	status: McpInstallStageStatus;
}

/** 安装流程可观测阶段：空闲 / 确认 / 安装中 / 完成 / 失败 */
export type McpInstallPhase =
	| { kind: 'idle' }
	| { kind: 'confirm'; name: string }
	| { kind: 'installing'; name: string }
	| { kind: 'done'; name: string }
	| { kind: 'failed'; name: string; message: string };

/** 市场空态的真实原因分层 */
export type MarketEmptyReason =
	| 'initial'
	| 'channel'
	| 'network'
	| 'noResults'
	| 'filtered'
	| 'installed';

/** 空态判定入参 */
export interface MarketEmptyInput {
	/** 平台 shell 是否可用（市场通道） */
	hasShell: boolean;
	/** 当前搜索关键词 */
	keyword: string;
	/** 是否正在搜索 */
	searching: boolean;
	/** 最近一次搜索是否失败 */
	hasSearchError: boolean;
	/** 当前筛选值 */
	filter: string;
	/** 搜索返回的原始结果数 */
	totalCount: number;
	/** 筛选后的结果数 */
	filteredCount: number;
}

/** 安装阶段展示顺序 */
export const MCP_INSTALL_STAGE_ORDER: readonly McpInstallStageId[] = [
	'confirm',
	'download',
	'register',
	'connect',
	'done',
];

/** 计算各阶段状态：安装中下载与注册并行进行，成功后全部完成 */
export function resolveInstallStages(phase: McpInstallPhase): McpInstallStageItem[] {
	switch (phase.kind) {
		case 'confirm':
			return MCP_INSTALL_STAGE_ORDER.map((id): McpInstallStageItem => ({
				id,
				status: id === 'confirm' ? 'active' : 'pending',
			}));
		case 'installing':
			return MCP_INSTALL_STAGE_ORDER.map((id): McpInstallStageItem => {
				if (id === 'confirm') {
					return { id, status: 'done' };
				}
				if (id === 'download' || id === 'register') {
					return { id, status: 'active' };
				}
				return { id, status: 'pending' };
			});
		case 'done':
			return MCP_INSTALL_STAGE_ORDER.map((id): McpInstallStageItem => ({ id, status: 'done' }));
		default:
			return [];
	}
}

/** 按真实原因判定空态：通道不可用 / 网络失败 / 无关键词 / 无结果 / 筛选为空 / 已安装为空 */
export function resolveMarketEmptyReason(input: MarketEmptyInput): MarketEmptyReason | null {
	if (input.searching || input.filteredCount > 0) {
		return null;
	}
	if (!input.hasShell) {
		return 'channel';
	}
	if (input.hasSearchError) {
		return 'network';
	}
	if (!input.keyword.trim()) {
		return 'initial';
	}
	if (input.totalCount === 0) {
		return 'noResults';
	}
	if (input.filter === 'installed') {
		return 'installed';
	}
	return 'filtered';
}

/** 可筛选包的最小字段 */
export interface MarketFilterablePackage {
	/** 包名 */
	name: string;
	/** npm scope */
	scope: string;
	/** 完整包名 */
	fullName: string;
}

/** 市场筛选入参 */
export interface FilterMarketInput<T extends MarketFilterablePackage> {
	/** 搜索原始结果 */
	results: T[];
	/** 当前筛选值 */
	filter: string;
	/** 已安装 name 集合（小写） */
	installedSet: ReadonlySet<string>;
}

/** 按 chip 筛选：全部 / 已安装 / scope；仅筛选时返回新数组 */
export function filterMarketPackages<T extends MarketFilterablePackage>(input: FilterMarketInput<T>): T[] {
	if (!input.filter || input.filter === 'all') {
		return input.results;
	}
	if (input.filter === 'installed') {
		return input.results.filter((pkg) => input.installedSet.has(pkg.name.toLowerCase()));
	}
	return input.results.filter((pkg) => pkg.scope === input.filter || pkg.fullName.startsWith(input.filter));
}

/** 安装阶段推导入参（各字段为对应状态下的包名，null 表示未处于该状态） */
export interface InstallPhaseInput {
	/** 失败包名 */
	failureName: string | null;
	/** 失败原因 */
	failureMessage: string | null;
	/** 安装中包名 */
	installingName: string | null;
	/** 最近成功包名 */
	installedName: string | null;
	/** 待确认包名 */
	pendingName: string | null;
}

/** 推导安装阶段：失败 > 安装中 > 成功 > 待确认 > 空闲 */
export function resolveInstallPhase(input: InstallPhaseInput): McpInstallPhase {
	if (input.failureName) {
		return {
			kind: 'failed',
			name: input.failureName,
			message: input.failureMessage ?? '',
		};
	}
	if (input.installingName) {
		return { kind: 'installing', name: input.installingName };
	}
	if (input.installedName) {
		return { kind: 'done', name: input.installedName };
	}
	if (input.pendingName) {
		return { kind: 'confirm', name: input.pendingName };
	}
	return { kind: 'idle' };
}

/** 安全化安装错误文案：折叠空白并限长，空值回退通用文案 */
export function sanitizeInstallErrorMessage(raw: string | undefined, fallback: string): string {
	const text = (raw ?? '').replace(/\s+/g, ' ').trim();
	return text ? text.slice(0, 300) : fallback;
}
