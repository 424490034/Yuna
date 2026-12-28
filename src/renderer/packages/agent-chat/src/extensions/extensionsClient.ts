/**
 * extensionsClient — 扩展面板的 nodeServer 调用封装（Phase 5）。
 *
 * 与宿主引导共用同一个入口 `/ide/extensions/rpc`（动作分派见主进程 extensionsRpcCore），
 * 面板只负责把动作名与载荷拼好，并统一把 `ok:false` 转成可读错误。
 */
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 市场搜索条目 */
export interface ExtSearchItem {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 扩展名 */
	name: string;
	/** 发布者 */
	publisher: string;
	/** 版本号 */
	version: string;
	/** 展示名 */
	displayName: string;
	/** 描述 */
	description: string;
	/** 下载量 */
	downloadCount: number;
	/** 图标地址（缺省为 null） */
	iconUrl?: string | null;
	/** 评分 0~5（市场 API 有则透传；缺失降级隐藏） */
	rating?: number | null;
	/** 安装量（市场 API 有则透传；缺失降级隐藏） */
	installCount?: number | null;
	/** 发布者认证蓝勾（市场 API 有则透传；缺失降级隐藏） */
	verified?: boolean | null;
	/** 发布时间戳（缺失降级隐藏） */
	publishedDate?: number | null;
	/** 待更新可用版本（本地版本与市场版本比对后由面板补出） */
	updateVersion?: string | null;
}

/** 扩展详情 */
export interface ExtDetail extends ExtSearchItem {
	/** 许可 */
	license: string | null;
	/** README 地址（缺省为 null） */
	readmeUrl: string | null;
	/** 下载地址 */
	downloadUrl: string | null;
	/** README 原文（缺省为 null） */
	readme?: string | null;
}

/** 已安装扩展条目（注册表形态） */
export interface ExtRegistryItem {
	/** 扩展 id */
	id: string;
	/** 版本号 */
	version: string;
	/** 安装来源（`builtin` = 随应用分发的内置扩展） */
	source: 'open-vsx' | 'vsix' | 'vscode-sync' | 'builtin';
	/** 是否启用 */
	enabled: boolean;
	/** 状态 */
	status: 'installed' | 'disabled' | 'crashed';
	/** 版本目录绝对路径 */
	installPath: string;
	/** 安装时间戳 */
	installedAt: number;
	/** 是否为内置扩展（随应用分发、不可卸载；面板据此隐藏卸载入口） */
	isBuiltin?: boolean;
	/** 清单是否声明 `main` 入口（仅在请求 `withEntryPoints` 时由主进程读清单补出） */
	hasMainEntry?: boolean;
	/** 清单是否声明 `browser` 入口（仅在请求 `withEntryPoints` 时由主进程读清单补出） */
	hasBrowserEntry?: boolean;
	/** 兼容状态（列表拉取时合并补出；缺省表示未取到） */
	compat?: ExtCompatStatus | null;
}

/** 宿主设置 */
export interface ExtHostSettings {
	/** 扩展总开关 */
	enabled: boolean;
	/** `*` 启动激活开关 */
	activateOnStartup: boolean;
	/** 生效市场源 */
	marketplaceUrl: string;
	/** proposed API 放行策略（off/all） */
	proposedApi: 'off' | 'all';
}

/** 市场可达性探测结论 */
export interface ExtMarketplaceProbe {
	/** 是否可达 */
	ok: boolean;
	/** 探测地址 */
	url: string;
	/** 失败原因（可达时为 null） */
	error?: string | null;
}

/** 安装进度推送载荷 */
export interface ExtInstallProgress {
	/** 扩展 id */
	id?: string;
	/** 版本号 */
	version?: string;
	/** 已接收字节 */
	received?: number;
	/** 总字节（未知为 0） */
	total?: number;
}

/** RPC 响应基础形态 */
interface RpcResp {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
}

/** 读取本窗口 id（主进程创建窗口时写入 URL query；原生对话框需要窗口句柄） */
function readYunaWinId(): string {
	if (typeof window === 'undefined') {
		return '';
	}
	return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
}

/** 调用扩展 RPC；`ok:false` 时抛出可读错误（面板统一按失败态呈现） */
async function callExtensionsRpc<T extends RpcResp>(body: Record<string, unknown>): Promise<T> {
	const response = await axiosInstance.post(NodeIPCServerUrl.IdeExtensionsRpc, body);
	const data = response.data as T;
	if (data?.ok === false) {
		throw new Error(data.error ?? 'extensions-rpc-failed');
	}
	return data;
}

/** 市场搜索 */
export async function searchExtensions(query: string): Promise<ExtSearchItem[]> {
	const resp = await callExtensionsRpc<{ ok?: boolean; items?: ExtSearchItem[] }>({
		action: 'extensions:search',
		payload: { query },
	});
	return resp.items ?? [];
}

/** 扩展详情 */
export async function getExtensionDetail(id: string, version?: string): Promise<ExtDetail> {
	const resp = await callExtensionsRpc<{ ok?: boolean; detail?: ExtDetail }>({
		action: 'extensions:detail',
		payload: version ? { id, version } : { id },
	});
	if (!resp.detail) {
		throw new Error('extension-detail-missing');
	}
	return resp.detail;
}

/** 市场可达性探测 */
export async function probeMarketplace(): Promise<ExtMarketplaceProbe> {
	const resp = await callExtensionsRpc<{ ok?: boolean; probe?: ExtMarketplaceProbe }>({
		action: 'extensions:probeMarketplace',
	});
	return resp.probe ?? { ok: false, url: '' };
}

/** 列出已安装扩展 */
export async function listInstalledExtensions(): Promise<ExtRegistryItem[]> {
	const resp = await callExtensionsRpc<{ ok?: boolean; items?: ExtRegistryItem[] }>({ action: 'extensions:list' });
	return resp.items ?? [];
}

/** 从市场安装指定版本 */
export async function installExtension(id: string, version: string): Promise<void> {
	await callExtensionsRpc({ action: 'extensions:install', payload: { id, version } });
}

/** 从本地 .vsix 安装 */
export async function installExtensionFromVsix(path: string): Promise<void> {
	await callExtensionsRpc({ action: 'extensions:installFromVsix', payload: { path } });
}

/** 调起原生 .vsix 文件选择（取消时返回 null） */
export async function pickVsixFile(): Promise<string | null> {
	const resp = await callExtensionsRpc<{ ok?: boolean; canceled?: boolean; path?: string }>({
		action: 'extensions:pickVsixFile',
		yunaWinId: readYunaWinId(),
	});
	return resp.canceled || !resp.path ? null : resp.path;
}

/** 卸载扩展 */
export async function uninstallExtension(id: string): Promise<void> {
	await callExtensionsRpc({ action: 'extensions:uninstall', payload: { id } });
}

/** 启用/禁用扩展 */
export async function setExtensionEnabled(id: string, enabled: boolean): Promise<void> {
	await callExtensionsRpc({ action: 'extensions:setEnabled', payload: { id, enabled } });
}

/** 手动重启崩溃停用的扩展（清熔断计数与注册表崩溃态并重新启用） */
export async function restartExtension(id: string): Promise<void> {
	await callExtensionsRpc({ action: 'extensions:restart', payload: { id } });
}

/**
 * 上报一次扩展崩溃（注册或激活失败时调用）。
 *
 * 主进程按窗口内阈值判定熔断（design 第七节第 4 条）；返回 `tripped` 表示该扩展
 * 已达阈值并被停用 —— 调用方（宿主运行时）据此把它从宿主注销。
 */
export async function reportExtensionCrash(id: string): Promise<{ tripped: boolean }> {
	const resp = await callExtensionsRpc<{ ok?: boolean; tripped?: boolean }>({
		action: 'extensions:reportCrash',
		payload: { id },
	});
	return { tripped: resp.tripped === true };
}

/** 扩展配置值标量类型（JSON 值：承载 VS Code 复杂配置项的对象/数组/null） */
export type ExtConfigurationScalar = boolean | string | number | null | ExtConfigurationScalar[] | { [key: string]: ExtConfigurationScalar };

/** 扩展配置声明条目（contributes.configuration） */
export interface ExtConfigurationContribution {
	/** 归属扩展 id */
	extensionId: string;
	/** 展示名（%NLS% 占位符已由主进程解析） */
	title: string;
	/** 属性声明（key → JSON Schema 子集，%NLS% 已解析） */
	properties: Record<string, unknown>;
	/** 扩展展示名（清单 displayName，未声明为 null） */
	displayName: string | null;
	/** 扩展 logo 相对路径（清单 icon，未声明/越界为 null） */
	icon: string | null;
	/** 扩展版本号 */
	version: string;
}

/** 扩展配置值（extId → 配置键 → 值） */
export type ExtConfigurationValues = Record<string, Record<string, ExtConfigurationScalar>>;

/** 列出已启用扩展的配置声明 */
export async function listConfigurationContributions(): Promise<ExtConfigurationContribution[]> {
	const resp = await callExtensionsRpc<{ ok?: boolean; items?: ExtConfigurationContribution[] }>({
		action: 'extensions:configurations',
	});
	return resp.items ?? [];
}

/** 读取已保存的扩展配置值 */
export async function getExtensionConfiguration(): Promise<ExtConfigurationValues> {
	const resp = await callExtensionsRpc<{ ok?: boolean; values?: ExtConfigurationValues }>({
		action: 'extensions:getConfiguration',
	});
	return resp.values ?? {};
}

/** 写入单条扩展配置值，返回该扩展写入后的配置表 */
export async function setExtensionConfigurationValue(
	extensionId: string,
	key: string,
	value: ExtConfigurationScalar
): Promise<Record<string, ExtConfigurationScalar>> {
	const resp = await callExtensionsRpc<{ ok?: boolean; values?: Record<string, ExtConfigurationScalar> }>({
		action: 'extensions:setConfiguration',
		payload: { extensionId, key, value },
	});
	return resp.values ?? {};
}

/** 批量写入某扩展的配置修改，返回写入后的完整配置快照（extId → 配置键 → 值） */
export async function setExtensionConfigurationValues(
	extensionId: string,
	values: Record<string, ExtConfigurationScalar>
): Promise<ExtConfigurationValues> {
	const resp = await callExtensionsRpc<{ ok?: boolean; values?: ExtConfigurationValues }>({
		action: 'extensions:setConfigurationValues',
		payload: { extensionId, values },
	});
	return resp.values ?? {};
}

/** 读取宿主设置 */
export async function getHostSettings(): Promise<ExtHostSettings> {
	const resp = await callExtensionsRpc<{ ok?: boolean; settings?: ExtHostSettings }>({
		action: 'extensions:getHostSettings',
	});
	if (!resp.settings) {
		throw new Error('host-settings-missing');
	}
	return resp.settings;
}

/** 写入宿主设置（仅覆盖传入字段） */
export async function setHostSettings(patch: Partial<ExtHostSettings>): Promise<ExtHostSettings> {
	const resp = await callExtensionsRpc<{ ok?: boolean; settings?: ExtHostSettings }>({
		action: 'extensions:setHostSettings',
		payload: patch,
	});
	if (!resp.settings) {
		throw new Error('host-settings-missing');
	}
	return resp.settings;
}

/** 扩展内路径信息（宿主文件系统按需解析：stat 与 readdir 合一） */
export interface ExtPathInfo {
	/** 路径是否存在 */
	exists: boolean;
	/** 是否为目录 */
	isDirectory: boolean;
	/** 字节大小（目录为 0） */
	size: number;
	/** 目录下的子项（文件为空数组） */
	children: Array<{ name: string; isDirectory: boolean }>;
}

/** 扩展兼容状态（引擎/proposed API/宿主类型/失败原因） */
export interface ExtCompatStatus {
	/** 扩展 id */
	id: string;
	/** 引擎范围是否被宿主支持 */
	engineCompatible: boolean;
	/** 清单声明的 engines.vscode（未声明为 null） */
	engine: string | null;
	/** 清单申请但未放行的提案 */
	proposedApisRequired: string[];
	/** 实际放行的提案 */
	proposedApisGranted: string[];
	/** 由入口点推断的宿主类型 */
	hostKind: 'local-process' | 'web-worker' | 'unavailable';
	/** 最近失败原因（熔断等） */
	lastError: string | null;
	/** 注册表状态 */
	status: string;
}

/** 读取各已装扩展的兼容状态（面板如实呈现扩展为何不可用） */
export async function getCompatStatuses(): Promise<ExtCompatStatus[]> {
	const resp = await callExtensionsRpc<{ ok?: boolean; statuses?: ExtCompatStatus[] }>({
		action: 'extensions:compatStatus',
	});
	return resp.statuses ?? [];
}

/** 读取扩展内某路径的信息（宿主文件系统按需解析；扩展未安装或路径越界时抛错） */
export async function statExtensionPath(id: string, relative: string): Promise<ExtPathInfo> {
	const resp = await callExtensionsRpc<{ ok?: boolean; info?: ExtPathInfo }>({
		action: 'extensions:pathInfo',
		payload: { id, path: relative },
	});
	if (!resp.info) {
		throw new Error(`extension-path-info-missing:${id}`);
	}
	return resp.info;
}

/** VS Code 同步的跳过原因 */
export type ExtVscodeSkipReason =
	/** 目录内没有 package.json，不是扩展目录 */
	| 'not-extension-dir'
	/** 清单字段非法 / id 与版本不能安全落盘 */
	| 'invalid-manifest'
	/** 非语言类扩展（主题、组件等功能性扩展） */
	| 'not-language-extension'
	/** 引擎要求高于宿主支持版本 */
	| 'engine-incompatible'
	/** 已安装同 id 扩展 */
	| 'already-installed';

/** VS Code 同步的明细条目（跳过或失败） */
export interface ExtVscodeSyncItem {
	/** 候选目录名 */
	directoryName: string;
	/** 候选目录绝对路径 */
	dir: string;
	/** 扩展 id（清单不可用时为 null） */
	id: string | null;
	/** 跳过原因（失败明细中不返回） */
	reason?: ExtVscodeSkipReason;
	/** 失败原因（跳过明细中不返回） */
	error?: string;
}

/** VS Code 同步结论 */
export interface ExtVscodeSyncResult {
	/** 实际扫描目录 */
	sourceDir: string;
	/** 引擎判定基准 */
	supportedEngine: string;
	/** 候选总数 */
	scanned: number;
	/** 已导入 */
	imported: { id: string; version: string; dir: string }[];
	/** 已跳过 */
	skipped: ExtVscodeSyncItem[];
	/** 导入失败 */
	failed: ExtVscodeSyncItem[];
}

/** VS Code 同步信息（默认目录与宿主引擎版本） */
export interface ExtVscodeSyncInfo {
	/** 默认 VS Code 扩展目录 */
	defaultDir: string;
	/** 宿主支持的 VS Code 引擎版本 */
	supportedEngine: string;
}

/** 读取 VS Code 同步信息（默认目录 + 宿主引擎版本） */
export async function getVscodeSyncInfo(): Promise<ExtVscodeSyncInfo> {
	const resp = await callExtensionsRpc<{ ok?: boolean; info?: ExtVscodeSyncInfo }>({
		action: 'extensions:vscodeSyncInfo',
	});
	if (!resp.info) {
		throw new Error('vscode-sync-info-missing');
	}
	return resp.info;
}

/** 从 VS Code 扩展目录同步（dir 缺省时用主进程的默认目录） */
export async function syncExtensionsFromVscode(dir?: string): Promise<ExtVscodeSyncResult> {
	const resp = await callExtensionsRpc<{ ok?: boolean; result?: ExtVscodeSyncResult }>({
		action: 'extensions:importFromVscode',
		payload: dir ? { dir } : {},
	});
	if (!resp.result) {
		throw new Error('vscode-sync-result-missing');
	}
	return resp.result;
}

/** 调起原生扩展目录选择（取消时返回 null） */
export async function pickVscodeExtensionsDir(): Promise<string | null> {
	const resp = await callExtensionsRpc<{ ok?: boolean; canceled?: boolean; path?: string }>({
		action: 'extensions:pickVscodeDir',
		yunaWinId: readYunaWinId(),
	});
	return resp.canceled || !resp.path ? null : resp.path;
}

/** VS Code 同步进度（复制阶段由主进程广播；加载阶段由宿主运行时本地发布） */
export interface ExtVscodeSyncProgress {
	/** 阶段：复制落盘 / 注册进宿主 */
	phase: 'import' | 'register';
	/** 已处理条数 */
	done: number;
	/** 总数 */
	total: number;
	/** 当前扩展标识 */
	id: string;
}

/**
 * 从安装进度通道的载荷中解析「VS Code 同步（复制阶段）」进度。
 *
 * 该通道同时承载市场下载进度（带 id/version 与字节数），故须按 `kind` 判别后再取用。
 */
export function parseVscodeSyncImportProgress(payload: unknown): ExtVscodeSyncProgress | null {
	if (typeof payload !== 'object' || payload === null) {
		return null;
	}
	const record = payload as Record<string, unknown>;
	if (record.kind !== 'vscode-sync' || record.phase !== 'import') {
		return null;
	}
	if (typeof record.done !== 'number' || typeof record.total !== 'number' || typeof record.id !== 'string') {
		return null;
	}
	return { phase: 'import', done: record.done, total: record.total, id: record.id };
}
