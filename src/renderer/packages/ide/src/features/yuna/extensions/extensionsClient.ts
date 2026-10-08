/**
 * extensionsClient — 扩展面板的 nodeServer 调用封装（Phase 5）。
 *
 * 与宿主引导共用同一个入口 `/ide/extensions/rpc`（动作分派见主进程 extensionsRpcCore），
 * 面板只负责把动作名与载荷拼好，并统一把 `ok:false` 转成可读错误。
 */
import { axiosInstance } from '../../../config/setupAxios';
import { NodeIPCServerUrl } from '../../../consts/request';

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
	/** 安装来源 */
	source: 'open-vsx' | 'vsix' | 'vscode-sync';
	/** 是否启用 */
	enabled: boolean;
	/** 状态 */
	status: 'installed' | 'disabled' | 'crashed';
	/** 版本目录绝对路径 */
	installPath: string;
	/** 安装时间戳 */
	installedAt: number;
}

/** 宿主设置 */
export interface ExtHostSettings {
	/** 扩展总开关 */
	enabled: boolean;
	/** `*` 启动激活开关 */
	activateOnStartup: boolean;
	/** 生效市场源 */
	marketplaceUrl: string;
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

/** 扩展配置声明条目（contributes.configuration） */
export interface ExtConfigurationContribution {
	/** 归属扩展 id */
	extensionId: string;
	/** 展示名 */
	title: string;
	/** 属性声明（key → JSON Schema 子集） */
	properties: Record<string, unknown>;
}

/** 扩展配置值（extId → 配置键 → 值） */
export type ExtConfigurationValues = Record<string, Record<string, boolean | string | number>>;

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
	value: boolean | string | number
): Promise<Record<string, boolean | string | number>> {
	const resp = await callExtensionsRpc<{ ok?: boolean; values?: Record<string, boolean | string | number> }>({
		action: 'extensions:setConfiguration',
		payload: { extensionId, key, value },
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
