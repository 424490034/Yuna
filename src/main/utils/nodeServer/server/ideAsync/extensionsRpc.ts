/**
 * extensionsRpc — /ide/extensions/rpc 入口：VS Code 扩展的市场检索、本地安装与市场源配置。
 *
 * 动作分派与错误映射在 extensionsRpcCore（纯逻辑，已单测）；本文件只做三件事：
 * 注入真实依赖、提供原生 .vsix 文件选择、把安装进度与变更事件广播给全部 IDE 窗口。
 *
 * 依赖注册表（列表/启停/卸载）与宿主（Phase 2）的动作在对应阶段接入本入口。
 */
import os from 'node:os';
import { app, dialog } from 'electron';
import type { LogicFuncProps } from '../../router';
import { broadcastToYunaWindows, getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import {
	getExtensionDetail,
	probeMarketplace,
	searchExtensions,
} from '../../../aiRuntime/ide/extensions/extMarketClient';
import { getMarketplaceUrl, setMarketplaceUrl } from '../../../aiRuntime/ide/extensions/extMarketSettings';
import {
	getExtensionConfiguration,
	getProposedApiPolicy,
	readHostSettings,
	setExtensionConfigurationValue,
	setExtensionConfigurationValues,
	writeHostSettings,
} from '../../../aiRuntime/ide/extensions/extHostSettings';
import {
	buildActivationIndex,
	listConfigurationContributions,
	listDeclaredCommands,
	installFromMarket,
	installFromVsix,
	listExtensionFiles,
	listInstalledExtensions,
	markExtensionCrashed,
	readExtensionFile,
	statExtensionPath,
	restartExtension,
	setExtensionEnabled,
	uninstallExtension,
} from '../../../aiRuntime/ide/extensions/extInstallService';
import {
	HOST_VSCODE_ENGINE_VERSION,
	defaultVscodeExtensionsDir,
	syncExtensionsFromVscode,
} from '../../../aiRuntime/ide/extensions/extVscodeSync';
import { createExtCrashGuard } from '../../../aiRuntime/ide/extensions/extCrashGuard';
import { buildProposedApiGrants, collectProposedApiRequests } from '../../../aiRuntime/ide/extensions/extProposedApi';
import { computeCompatStatuses } from '../../../aiRuntime/ide/extensions/extCompatStatus';
import { readRegistry } from '../../../aiRuntime/ide/extensions/extRegistry';
import { registryFileUnder } from '../../../aiRuntime/ide/extensions/extInstallPaths';
import { resolveWorkspaceExtensionEnablement } from '../../../aiRuntime/ide/extensions/extEnableLayersService';
import { readIdeWorkspaceRoot } from './workspaceSnapshotStore';
import { runExtensionsAction } from './extensionsRpcCore';
import type { ExtensionsRpcDeps, ExtensionsRpcReq, ExtensionsRpcResp } from './extensionsRpcCore';
import type { DownloadProgress } from '../../../aiRuntime/ide/lsp/lspDownload';
import { buildThreadContextBreakdown } from '../../../aiRuntime/ide/chat/contextAttributionStore';
import { EXT_RUNTIME_CAPABILITIES } from '../../../aiRuntime/ide/extensions/extRuntimeApprovalCore';

/** 扩展列表/状态变更推送通道（渲染层订阅后刷新面板） */
export const EXTENSIONS_CHANGED_CHANNEL = 'yuna-shell:extensions:changed';

/** 扩展安装进度推送通道（渲染层订阅后更新进度条） */
export const EXTENSIONS_INSTALL_PROGRESS_CHANNEL = 'yuna-shell:extensions:installProgress';

/** 扩展设置变更推送通道（宿主开关与扩展配置写入后通知所有窗口） */
export const EXTENSIONS_SETTINGS_CHANGED_CHANNEL = 'yuna-shell:extensions:settingsChanged';

type Props = LogicFuncProps<ExtensionsRpcReq, ExtensionsRpcResp>;

/**
 * 崩溃熔断守卫（进程内单例，按扩展独立计数）。
 *
 * 计数不落盘：design 口径是「窗口内崩溃达阈值」，「窗口」指宿主运行期，
 * 重启 IDE 后重新计数属预期行为；持久化的只有熔断结果（注册表 `status: 'crashed'`）。
 */
const extCrashGuard = createExtCrashGuard();

/** 真实依赖集合 */
function createDeps(): ExtensionsRpcDeps {
	return {
		searchExtensions,
		getExtensionDetail,
		probeMarketplace,
		getMarketplaceUrl,
		setMarketplaceUrl,
		installFromMarket,
		installFromVsix,
		listInstalledExtensions,
		listExtensionFiles,
		readExtensionFile,
		statExtensionPath,
		uninstallExtension,
		setExtensionEnabled,
		markExtensionCrashed,
		restartExtension,
		buildActivationIndex,
		listDeclaredCommands,
		listConfigurationContributions,
		getHostSettings: readHostSettings,
		setHostSettings: writeHostSettings,
		getExtensionConfiguration,
		setExtensionConfigurationValue,
		setExtensionConfigurationValues,
		getSupportedVscodeEngine: () => HOST_VSCODE_ENGINE_VERSION,
		// info proposed API 放行表：按当前策略 + 各已启用扩展清单声明的提案构建（宿主 initialize 前拉取）
		getProposedApiGrants: async (options) => {
			const state = await readRegistry(registryFileUnder(options.userDataDir));
			const requests = await collectProposedApiRequests(Object.values(state.extensions));
			return buildProposedApiGrants(requests, getProposedApiPolicy());
		},
		// info 兼容状态：引擎/proposed API/宿主类型/失败原因，供面板如实呈现扩展为何不可用
		getCompatStatuses: (options) => computeCompatStatuses(options.userDataDir, getProposedApiPolicy()),
		getDefaultVscodeExtensionsDir: () => defaultVscodeExtensionsDir(os.homedir()),
		// info 逐条把复制进度广播给全部窗口：设置页触发同步时可见「正在复制 x/y」（复制阶段）
		syncExtensionsFromVscode: (options) =>
			syncExtensionsFromVscode({
				...options,
				onProgress: (progress) =>
					broadcastToYunaWindows(EXTENSIONS_INSTALL_PROGRESS_CHANNEL, {
						kind: 'vscode-sync',
						phase: 'import',
						...progress,
					}),
			}),
		// info 扩展启停分层：项目/路径层列表优先于注册表全局开关；缺省取当前工作区
		resolveExtensionEnablement: (options) =>
			resolveWorkspaceExtensionEnablement({
				workspaceRoot: options.workspaceRoot ?? readIdeWorkspaceRoot() ?? undefined,
			}),
	};
}

/** 把下载进度广播到全部 IDE 窗口（含 id/version 便于面板区分任务） */
function createProgressReporter(task: { id?: string; version?: string }) {
	return (progress: DownloadProgress): void => {
		broadcastToYunaWindows(EXTENSIONS_INSTALL_PROGRESS_CHANNEL, { ...task, ...progress });
	};
}

/** 原生 .vsix 文件选择（渲染层无窗口句柄，无法自行调起主进程对话框） */
async function pickVsixFile(yunaWinId: string): Promise<ExtensionsRpcResp> {
	const win = yunaWinId ? getYunaWindowById(yunaWinId) : null;
	if (!win) {
		return { ok: false, error: 'window-not-found' };
	}
	const result = await dialog.showOpenDialog(win, {
		title: '选择扩展安装包',
		properties: ['openFile'],
		filters: [{ name: 'VS Code Extension', extensions: ['vsix'] }],
	});
	if (result.canceled || result.filePaths.length === 0) {
		return { ok: true, canceled: true };
	}
	return { ok: true, path: result.filePaths[0] };
}

/** 原生扩展目录选择（用于同步 Cursor / VSCodium 等非默认目录的扩展） */
async function pickVscodeExtensionsDir(yunaWinId: string): Promise<ExtensionsRpcResp> {
	const win = yunaWinId ? getYunaWindowById(yunaWinId) : null;
	if (!win) {
		return { ok: false, error: 'window-not-found' };
	}
	const result = await dialog.showOpenDialog(win, {
		title: '选择 VS Code 扩展目录',
		properties: ['openDirectory'],
	});
	if (result.canceled || result.filePaths.length === 0) {
		return { ok: true, canceled: true };
	}
	return { ok: true, path: result.filePaths[0] };
}

/** 从请求体载荷中取去空白后的扩展 id（缺失或非法返回 null） */
function readPayloadId(body: ExtensionsRpcReq): string | null {
	const payload = typeof body.payload === 'object' && body.payload !== null ? body.payload : {};
	const id = (payload as Record<string, unknown>).id;
	return typeof id === 'string' && id.trim().length > 0 ? id.trim() : null;
}

/**
 * 上报一次扩展崩溃（渲染层注册/激活失败时调用）。
 *
 * 达阈值即熔断：置注册表 `crashed` 并停用该扩展（design 第七节第 4 条）；
 * 未达阈值只累计计数，不改变扩展状态，返回 `tripped: false`。
 */
async function reportExtensionCrash(id: string): Promise<ExtensionsRpcResp> {
	const tripped = extCrashGuard.reportCrash(id);
	if (!tripped) {
		return { ok: true, tripped: false };
	}
	const entry = await markExtensionCrashed(id, { userDataDir: app.getPath('userData') });
	return { ok: true, tripped: true, entry };
}

/** 从请求体中取安装任务标识（用于进度推送） */
function readInstallTask(body: ExtensionsRpcReq): { id?: string; version?: string } {
	const payload = typeof body.payload === 'object' && body.payload !== null ? body.payload : {};
	const record = payload as Record<string, unknown>;
	return {
		id: typeof record.id === 'string' ? record.id : undefined,
		version: typeof record.version === 'string' ? record.version : undefined,
	};
}

/** 从请求载荷读取运行时所需线程 id */
function readRuntimeThreadId(body: ExtensionsRpcReq): string | null {
	const record = body as unknown as Record<string, unknown>;
	const payload =
		typeof record.payload === 'object' && record.payload !== null
			? (record.payload as Record<string, unknown>)
			: {};
	const raw = payload.threadId ?? record.threadId;
	return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
}

/** /ide/extensions/rpc 入口 */
export default async function (props: Props): Promise<ExtensionsRpcResp> {
	const body = (props?.requestBody?.body ?? {}) as ExtensionsRpcReq;
	// info 扩展运行时能力清单（声明面），供扩展宿主探测可用 API
	if (body.action === 'extensions:runtimeCapabilities') {
		return { ok: true, capabilities: [...EXT_RUNTIME_CAPABILITIES] };
	}
	// info 无闭包的 context breakdown 子集：扩展宿主可跨进程读取当前会话上下文占用
	if (body.action === 'extensions:runtimeContextBreakdown') {
		const threadId = readRuntimeThreadId(body);
		if (!threadId) {
			return { ok: false, error: 'threadId-required' };
		}
		return { ok: true, breakdown: buildThreadContextBreakdown(threadId) };
	}
	if (body.action === 'extensions:pickVsixFile') {
		return pickVsixFile(typeof body.yunaWinId === 'string' ? body.yunaWinId : '');
	}
	if (body.action === 'extensions:pickVscodeDir') {
		return pickVscodeExtensionsDir(typeof body.yunaWinId === 'string' ? body.yunaWinId : '');
	}
	if (body.action === 'extensions:reportCrash') {
		const id = readPayloadId(body);
		if (!id) {
			return { ok: false, error: 'invalid-id' };
		}
		try {
			return await reportExtensionCrash(id);
		} catch (error) {
			return { ok: false, error: error instanceof Error ? error.message : String(error) };
		}
	}
	// info 手动重启：先清熔断计数再清注册表崩溃态，使该扩展重新回到可激活状态
	if (body.action === 'extensions:restart') {
		const id = readPayloadId(body);
		if (!id) {
			return { ok: false, error: 'invalid-id' };
		}
		extCrashGuard.reset(id);
	}
	const resp = await runExtensionsAction(body, createDeps(), {
		userDataDir: app.getPath('userData'),
		onProgress: createProgressReporter(readInstallTask(body)),
	});
	// info 安装/卸载/启停成功后广播变更：面板据此刷新已安装列表
	if (resp.ok && body.action === 'extensions:uninstall') {
		broadcastToYunaWindows(EXTENSIONS_CHANGED_CHANNEL, { uninstalled: resp.id });
	} else if (resp.ok && body.action === 'extensions:setEnabled') {
		broadcastToYunaWindows(EXTENSIONS_CHANGED_CHANNEL, { entry: resp.entry });
	} else if (resp.ok && (body.action === 'extensions:markCrashed' || body.action === 'extensions:restart')) {
		broadcastToYunaWindows(EXTENSIONS_CHANGED_CHANNEL, { entry: resp.entry });
	} else if (resp.ok && (body.action === 'extensions:install' || body.action === 'extensions:installFromVsix')) {
		broadcastToYunaWindows(EXTENSIONS_CHANGED_CHANNEL, { installed: resp.installed });
	} else if (resp.ok && body.action === 'extensions:importFromVscode') {
		broadcastToYunaWindows(EXTENSIONS_CHANGED_CHANNEL, { imported: resp.result });
	}
	if (resp.ok && body.action === 'extensions:setHostSettings') {
		broadcastToYunaWindows(EXTENSIONS_SETTINGS_CHANGED_CHANNEL, {
			scope: 'host',
			settings: resp.settings,
		});
	}
	if (resp.ok && body.action === 'extensions:setConfigurationValues') {
		broadcastToYunaWindows(EXTENSIONS_SETTINGS_CHANGED_CHANNEL, {
			scope: 'configuration',
			values: resp.values,
		});
	} else if (resp.ok && body.action === 'extensions:setConfiguration') {
		broadcastToYunaWindows(EXTENSIONS_SETTINGS_CHANGED_CHANNEL, {
			scope: 'configuration',
			values: getExtensionConfiguration(),
		});
	}
	return resp;
}
