/**
 * extensionsRpcCore — 扩展管理 RPC 的动作分派核心。
 *
 * 与 nodeServer 宿主解耦：依赖集合与 userData 目录均由调用方注入，
 * 因此可在纯 node 环境单测全部分派与错误映射（含市场源透传）。
 *
 * 市场源统一取自 IDE 设置（`editor.extensions.marketplaceUrl`），
 * 搜索 / 详情 / 安装三条链路共用同一个源，避免出现「搜索一个源、下载另一个源」。
 */
import type {
	ExtDetail,
	ExtMarketOptions,
	ExtSearchItem,
	MarketplaceProbeResult,
} from '../../../aiRuntime/ide/extensions/extMarketClient';
import type {
	ExtInstallOptions,
	ExtInstalledExtension,
	ExtRegistryOptions,
} from '../../../aiRuntime/ide/extensions/extInstallService';
import type { ExtFileContent, ExtPathInfo } from '../../../aiRuntime/ide/extensions/extInstallService';
import type { ExtConfigurationValue, ExtHostSettings } from '../../../aiRuntime/ide/extensions/extHostSettings';
import type { ExtConfigurationContribution, ExtDeclaredCommand } from '../../../aiRuntime/ide/extensions/extInstallService';
import type { ExtActivationIndex } from '../../../aiRuntime/ide/extensions/extManifest';
import type { ExtRegistryEntry } from '../../../aiRuntime/ide/extensions/extRegistry';
import type { DownloadProgress } from '../../../aiRuntime/ide/lsp/lspDownload';
import type { ExtVscodeSyncOptions, ExtVscodeSyncResult } from '../../../aiRuntime/ide/extensions/extVscodeSync';
import type { ExtCompatStatus } from '../../../aiRuntime/ide/extensions/extCompatStatus';
import type { ExtensionEnablement } from '../../../aiRuntime/ide/extensions/extEnableListCore';
import {
	extensionEnableOwnerOf,
	isExtensionDisabledByLayers,
} from '../../../aiRuntime/ide/extensions/extEnableListCore';

/** 扩展 RPC 请求体（与渲染层契约一致） */
export interface ExtensionsRpcReq {
	/** 动作名 */
	action?: unknown;
	/** 触发窗口 id（文件选择等需要窗口句柄的动作使用） */
	yunaWinId?: unknown;
	/** 动作载荷 */
	payload?: unknown;
}

/** 扩展 RPC 响应体 */
export interface ExtensionsRpcResp {
	/** 是否成功 */
	ok: boolean;
	/** 失败原因（成功时不返回） */
	error?: string;
	/** 其他载荷 */
	[key: string]: unknown;
}

/** 扩展 RPC 依赖集合（便于单测注入替身） */
export interface ExtensionsRpcDeps {
	/** 市场搜索 */
	searchExtensions: (query: string, options?: ExtMarketOptions) => Promise<ExtSearchItem[]>;
	/** 扩展详情 */
	getExtensionDetail: (id: string, options?: ExtMarketOptions & { version?: string }) => Promise<ExtDetail>;
	/** 市场可达性探测 */
	probeMarketplace: (options?: ExtMarketOptions) => Promise<MarketplaceProbeResult>;
	/** 读取生效市场源 */
	getMarketplaceUrl: () => string;
	/** 写入市场源（返回归一后的生效值） */
	setMarketplaceUrl: (raw: string) => string;
	/** 从市场安装 */
	installFromMarket: (id: string, version: string, options: ExtInstallOptions) => Promise<ExtInstalledExtension>;
	/** 从本地 .vsix 安装 */
	installFromVsix: (vsixPath: string, options: ExtInstallOptions) => Promise<ExtInstalledExtension>;
	/** 列出已安装扩展 */
	listInstalledExtensions: (options: ExtRegistryOptions) => Promise<ExtRegistryEntry[]>;
	/** 列出已安装扩展的全部文件（相对版本目录的 POSIX 路径） */
	listExtensionFiles: (id: string, options: ExtRegistryOptions) => Promise<string[]>;
	/** 读取已安装扩展内单个文件的内容 */
	readExtensionFile: (id: string, relativePath: string, options: ExtRegistryOptions) => Promise<ExtFileContent>;
	/** 读取扩展内某路径的信息（宿主文件系统按需解析：stat + readdir） */
	statExtensionPath: (id: string, relativePath: string, options: ExtRegistryOptions) => Promise<ExtPathInfo>;
	/** 卸载扩展 */
	uninstallExtension: (id: string, options: ExtRegistryOptions) => Promise<void>;
	/** 启用/禁用扩展（返回更新后的条目） */
	setExtensionEnabled: (id: string, enabled: boolean, options: ExtRegistryOptions) => Promise<ExtRegistryEntry>;
	/** 熔断停用扩展（置 crashed 且停用，返回更新后的条目） */
	markExtensionCrashed: (id: string, options: ExtRegistryOptions) => Promise<ExtRegistryEntry>;
	/** 手动重启扩展（清崩溃态并重新启用，返回更新后的条目） */
	restartExtension: (id: string, options: ExtRegistryOptions) => Promise<ExtRegistryEntry>;
	/** 构建已启用扩展的激活事件索引（渲染层据此显式激活扩展） */
	buildActivationIndex: (options: ExtRegistryOptions) => Promise<ExtActivationIndex>;
	/** 列出已启用扩展声明的命令（命令面板发现与执行） */
	listDeclaredCommands: (options: ExtRegistryOptions) => Promise<ExtDeclaredCommand[]>;
	/** 列出已启用扩展的配置声明（设置面板归口展示） */
	listConfigurationContributions: (options: ExtRegistryOptions) => Promise<ExtConfigurationContribution[]>;
	/** 读取宿主设置（总开关 / 启动激活 / 市场源） */
	getHostSettings: () => ExtHostSettings;
	/** 写入宿主设置（仅覆盖显式传入字段），返回写入后的聚合视图 */
	setHostSettings: (patch: Partial<ExtHostSettings>) => ExtHostSettings;
	/** 读取全部扩展配置值（extId → 配置键 → 值） */
	getExtensionConfiguration: () => Record<string, Record<string, ExtConfigurationValue>>;
	/** 写入单条扩展配置值，返回该扩展写入后的配置表（值非法时抛错） */
	setExtensionConfigurationValue: (
		extensionId: string,
		key: string,
		value: unknown
	) => Record<string, ExtConfigurationValue>;
	/** 原子写入某扩展的一组配置修改，返回完整配置快照（extId → 配置键 → 值） */
	setExtensionConfigurationValues: (
		extensionId: string,
		values: Record<string, unknown>
	) => Record<string, Record<string, ExtConfigurationValue>>;
	/** 宿主支持的 VS Code 引擎版本（`engines.vscode` 判定基准） */
	getSupportedVscodeEngine: () => string;
	/** proposed API 放行表（extensionEnabledApiProposals 形态；按当前策略构建） */
	getProposedApiGrants: (options: ExtRegistryOptions) => Promise<Record<string, string[]>>;
	/** 各已装扩展的兼容状态（引擎/proposed API/宿主类型/失败原因） */
	getCompatStatuses: (options: ExtRegistryOptions) => Promise<ExtCompatStatus[]>;
	/** 默认 VS Code 扩展目录（未指定目录时的扫描来源） */
	getDefaultVscodeExtensionsDir: () => string;
	/** 从 VS Code 扩展目录同步已装扩展（返回含跳过原因的同步结论） */
	syncExtensionsFromVscode: (options: ExtVscodeSyncOptions) => Promise<ExtVscodeSyncResult>;
	/** 解析扩展启停分层列表（可选；缺省表示不做分层应用） */
	resolveExtensionEnablement?: (options: {
		workspaceRoot?: string;
	}) => Promise<ExtensionEnablement>;
}

/** 动作上下文 */
export interface ExtensionsRpcContext {
	/** userData 目录（安装产物落点） */
	userDataDir: string;
	/** 安装进度回调（由宿主转发到渲染层） */
	onProgress?: (progress: DownloadProgress) => void;
}

/** 取载荷对象（缺失或非对象时返回空对象） */
function payloadOf(body: ExtensionsRpcReq): Record<string, unknown> {
	const payload = body?.payload;
	return typeof payload === 'object' && payload !== null && !Array.isArray(payload)
		? (payload as Record<string, unknown>)
		: {};
}

/** 取去空白后的非空字符串字段（缺失、空白或类型不符返回 null） */
function requiredString(payload: Record<string, unknown>, key: string): string | null {
	const value = payload[key];
	return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** 取载荷中的工作区根目录（可选；缺失或非法返回 undefined） */
function workspaceRootOf(payload: Record<string, unknown>): string | undefined {
	const value = payload.workspaceRoot;
	return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/** 错误转可读消息 */
function toErrorMessage(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

/** 执行扩展 RPC 动作（未知动作与依赖异常一律转为 ok:false，不抛到宿主层） */
export async function runExtensionsAction(
	body: ExtensionsRpcReq,
	deps: ExtensionsRpcDeps,
	context: ExtensionsRpcContext
): Promise<ExtensionsRpcResp> {
	const action = typeof body?.action === 'string' ? body.action : '';
	const payload = payloadOf(body);
	const installOptions: ExtInstallOptions = {
		userDataDir: context.userDataDir,
		onProgress: context.onProgress,
	};
	try {
		switch (action) {
			case 'extensions:search': {
				const query = requiredString(payload, 'query');
				if (!query) {
					return { ok: false, error: 'invalid-query' };
				}
				const items = await deps.searchExtensions(query, { marketplaceUrl: deps.getMarketplaceUrl() });
				return { ok: true, items };
			}
			case 'extensions:detail': {
				const id = requiredString(payload, 'id');
				if (!id) {
					return { ok: false, error: 'invalid-id' };
				}
				const version = requiredString(payload, 'version') ?? undefined;
				const detail = await deps.getExtensionDetail(id, {
					marketplaceUrl: deps.getMarketplaceUrl(),
					version,
				});
				return { ok: true, detail };
			}
			case 'extensions:probeMarketplace': {
				const probe = await deps.probeMarketplace({ marketplaceUrl: deps.getMarketplaceUrl() });
				return { ok: true, probe };
			}
			case 'extensions:getMarketplaceUrl':
				return { ok: true, url: deps.getMarketplaceUrl() };
			case 'extensions:setMarketplaceUrl': {
				const url = requiredString(payload, 'url');
				if (!url) {
					return { ok: false, error: 'invalid-url' };
				}
				return { ok: true, url: deps.setMarketplaceUrl(url) };
			}
			case 'extensions:install': {
				const id = requiredString(payload, 'id');
				const version = requiredString(payload, 'version');
				if (!id || !version) {
					return { ok: false, error: 'invalid-id-or-version' };
				}
				const installed = await deps.installFromMarket(id, version, {
					...installOptions,
					marketplaceUrl: deps.getMarketplaceUrl(),
				});
				return { ok: true, installed };
			}
			case 'extensions:installFromVsix': {
				const vsixPath = requiredString(payload, 'path');
				if (!vsixPath) {
					return { ok: false, error: 'invalid-path' };
				}
				const installed = await deps.installFromVsix(vsixPath, installOptions);
				return { ok: true, installed };
			}
			case 'extensions:list': {
				// info withEntryPoints 由扩展宿主引导按需开启：读清单补出入口点标记，
				// info 宿主据此按官方 `extensions.webWorker: 'auto'` 口径决定浏览器扩展宿主的存亡
				const items = await deps.listInstalledExtensions({
					userDataDir: context.userDataDir,
					withEntryPoints: payload.withEntryPoints === true,
				});
				const workspaceRoot = workspaceRootOf(payload);
				const enablement = await deps.resolveExtensionEnablement?.({
					...(workspaceRoot ? { workspaceRoot } : {}),
				});
				if (!enablement) {
					return { ok: true, items };
				}
				// info 分层列表生效：禁用项标为未启用，被项目/路径层接管的条目附带 owner
				const merged = items.map((item) => {
					const disabled = isExtensionDisabledByLayers(enablement, item.id);
					const owner = extensionEnableOwnerOf(enablement, item.id);
					if (!disabled && !owner) {
						return item;
					}
					return {
						...item,
						...(disabled ? { enabled: false, status: 'disabled' as const } : {}),
						...(owner ? { overriddenBy: owner } : {}),
					};
				});
				return { ok: true, items: merged };
			}
			case 'extensions:activationIndex': {
				const index = await deps.buildActivationIndex({ userDataDir: context.userDataDir });
				return { ok: true, index };
			}
			case 'extensions:commands': {
				const items = await deps.listDeclaredCommands({ userDataDir: context.userDataDir });
				return { ok: true, items };
			}
			case 'extensions:configurations': {
				const items = await deps.listConfigurationContributions({ userDataDir: context.userDataDir });
				return { ok: true, items };
			}
			case 'extensions:getConfiguration':
				return { ok: true, values: deps.getExtensionConfiguration() };
			case 'extensions:setConfiguration': {
				const extensionId = typeof payload.extensionId === 'string' ? payload.extensionId : '';
				const key = typeof payload.key === 'string' ? payload.key : '';
				try {
					return { ok: true, values: deps.setExtensionConfigurationValue(extensionId, key, payload.value) };
				} catch (error) {
					return { ok: false, error: error instanceof Error ? error.message : 'invalid-configuration-value' };
				}
			}
			case 'extensions:setConfigurationValues': {
				const extensionId = typeof payload.extensionId === 'string' ? payload.extensionId : '';
				const values = payload.values;
				if (!extensionId || !values || typeof values !== 'object' || Array.isArray(values)) {
					return { ok: false, error: 'invalid-configuration-patch' };
				}
				try {
					return {
						ok: true,
						values: deps.setExtensionConfigurationValues(
							extensionId,
							values as Record<string, unknown>
						),
					};
				} catch (error) {
					return { ok: false, error: error instanceof Error ? error.message : 'invalid-configuration-value' };
				}
			}
			case 'extensions:getHostSettings':
				return { ok: true, settings: deps.getHostSettings() };
			case 'extensions:setHostSettings': {
				const patch: Partial<ExtHostSettings> = {};
				if (typeof payload.enabled === 'boolean') {
					patch.enabled = payload.enabled;
				}
				if (typeof payload.activateOnStartup === 'boolean') {
					patch.activateOnStartup = payload.activateOnStartup;
				}
				if (typeof payload.marketplaceUrl === 'string') {
					patch.marketplaceUrl = payload.marketplaceUrl;
				}
				if (payload.proposedApi === 'off' || payload.proposedApi === 'all') {
					patch.proposedApi = payload.proposedApi;
				}
				if (Object.keys(patch).length === 0) {
					return { ok: false, error: 'invalid-patch' };
				}
				return { ok: true, settings: deps.setHostSettings(patch) };
			}
			case 'extensions:vscodeSyncInfo':
				return {
					ok: true,
					info: {
						defaultDir: deps.getDefaultVscodeExtensionsDir(),
						supportedEngine: deps.getSupportedVscodeEngine(),
					},
				};
			case 'extensions:proposedApiGrants':
				// info 宿主引导在 initialize 之前拉取：按当前策略产出 extensionEnabledApiProposals 放行表
				return { ok: true, grants: await deps.getProposedApiGrants({ userDataDir: context.userDataDir }) };
			case 'extensions:compatStatus':
				// info 兼容状态如实呈现：引擎不兼容 / proposed API 未放行 / 无可用宿主 / 熔断
				return { ok: true, statuses: await deps.getCompatStatuses({ userDataDir: context.userDataDir }) };
			case 'extensions:importFromVscode': {
				// info 目录缺省/非法时回落默认目录：同步来源由用户选择，非法值不视为错误
				const sourceDir = requiredString(payload, 'dir') ?? deps.getDefaultVscodeExtensionsDir();
				const result = await deps.syncExtensionsFromVscode({
					sourceDir,
					userDataDir: context.userDataDir,
					supportedEngine: deps.getSupportedVscodeEngine(),
				});
				return { ok: true, result };
			}
			case 'extensions:files': {
				const id = requiredString(payload, 'id');
				if (!id) {
					return { ok: false, error: 'invalid-id' };
				}
				const files = await deps.listExtensionFiles(id, { userDataDir: context.userDataDir });
				return { ok: true, files };
			}
			case 'extensions:pathInfo': {
				// info 宿主文件系统按需解析：宿主只在真正读取某个文件时才问一次，
				// info 注册阶段因此不必遍历扩展目录（与 VS Code web 宿主同口径）
				const id = requiredString(payload, 'id');
				if (!id) {
					return { ok: false, error: 'invalid-id' };
				}
				const relativePath = requiredString(payload, 'path') ?? '';
				const info = await deps.statExtensionPath(id, relativePath, { userDataDir: context.userDataDir });
				return { ok: true, info };
			}
			case 'extensions:fileContent': {
				const id = requiredString(payload, 'id');
				if (!id) {
					return { ok: false, error: 'invalid-id' };
				}
				const relativePath = requiredString(payload, 'path');
				if (!relativePath) {
					return { ok: false, error: 'invalid-path' };
				}
				const file = await deps.readExtensionFile(id, relativePath, { userDataDir: context.userDataDir });
				return { ok: true, file };
			}
			case 'extensions:uninstall': {
				const id = requiredString(payload, 'id');
				if (!id) {
					return { ok: false, error: 'invalid-id' };
				}
				await deps.uninstallExtension(id, { userDataDir: context.userDataDir });
				return { ok: true, id };
			}
			case 'extensions:setEnabled': {
				const id = requiredString(payload, 'id');
				if (!id) {
					return { ok: false, error: 'invalid-id' };
				}
				if (typeof payload.enabled !== 'boolean') {
					return { ok: false, error: 'invalid-enabled' };
				}
				// info 项目/路径层已接管该 id：面板全局写入不生效，直接拒绝并说明原因
				const workspaceRoot = workspaceRootOf(payload);
				const enablement = await deps.resolveExtensionEnablement?.({
					...(workspaceRoot ? { workspaceRoot } : {}),
				});
				const owner = extensionEnableOwnerOf(enablement, id);
				if (owner) {
					return {
						ok: false,
						error: `扩展 ${id} 的启停由${owner === 'project' ? '项目' : '路径作用域'}配置接管，请在对应配置中修改`,
					};
				}
				const entry = await deps.setExtensionEnabled(id, payload.enabled, {
					userDataDir: context.userDataDir,
				});
				return { ok: true, entry };
			}
			case 'extensions:markCrashed': {
				const id = requiredString(payload, 'id');
				if (!id) {
					return { ok: false, error: 'invalid-id' };
				}
				const entry = await deps.markExtensionCrashed(id, { userDataDir: context.userDataDir });
				return { ok: true, entry };
			}
			case 'extensions:restart': {
				const id = requiredString(payload, 'id');
				if (!id) {
					return { ok: false, error: 'invalid-id' };
				}
				const entry = await deps.restartExtension(id, { userDataDir: context.userDataDir });
				return { ok: true, entry };
			}
			default:
				return { ok: false, error: 'invalid-action' };
		}
	} catch (error) {
		return { ok: false, error: toErrorMessage(error) };
	}
}
