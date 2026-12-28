/**
 * extHostRuntime — 扩展宿主的生产接线（P2-5）。
 *
 * 把 `extHostEntry` 的依赖注入接口接到真实链路：
 * - 安装列表 / 文件清单 / 清单 → nodeServer `/ide/extensions/rpc`（与 P1 安装链路同一入口）
 * - 扩展文件内容 → **不在注册阶段预读**：只登记指向 nodeServer 按需读取端点（GET）的地址，
 *   宿主加载扩展代码或资源时自行 fetch（懒加载，与 VS Code web 宿主同口径）。
 */
import * as monaco from 'monaco-editor';
import { axiosInstance, getServePort } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import {
	activateExtensionByEvent,
	bootstrapExtHost,
	ensureExtHostInitialized,
	isWorkspaceBridgeActive,
	listRegisteredExtensions,
	pushWorkspaceProjection,
	unregisterExtensionFromHost,
} from './extHostEntry';

import type {
	ExtHostBootstrapDeps,
	ExtHostBootstrapResult,
	ExtInstalledDescriptor,
} from './extHostEntry';
import {
	reportExtensionCrash as reportCrash,
	statExtensionPath,
	type ExtConfigurationValues,
	type ExtHostSettings,
} from './extensionsClient';
import { resolveDesiredHostIds, resolveUnregisterIds } from './extHostRegistrySync';
import type { ExtRegisterProgress } from './extHostEntry';
import { emitExtRegisterProgress } from './extHostNotify';
import { ensureExtWorkbenchContainer, undockExtWorkbench } from './extWorkbenchDockRuntime';
import { getExtActivationRuntime, setExtActivationRuntime } from './extActivationRuntime';
import { createExtActivationEngine, EMPTY_ACTIVATION_INDEX } from './extActivation';
import type { ExtActivationIndex } from './extActivation';
import { applyExtensionConfigurationToHost, readUserConfigurationJson } from './extConfigurationRuntime';
import { projectWorkspaceFolders } from './workspaceFoldersProjection';
import type { WorkspaceProjection } from './workspaceFoldersProjection';
import type { ExtPathInfo } from './extHostFileProvider';

/** 已安装扩展条目（主进程注册表形态） */
interface RegistryItem {
	/** 扩展 id */
	id: string;
	/** 版本号 */
	version: string;
	/** 是否启用 */
	enabled: boolean;
	/** 版本目录绝对路径（Node 进程宿主据此以 file:// 加载扩展代码） */
	installPath?: string;
	/** 是否为内置扩展（随应用分发、不可卸载） */
	isBuiltin?: boolean;
	/** 清单是否声明 `main` 入口（仅在请求 `withEntryPoints` 时由主进程读清单补出） */
	hasMainEntry?: boolean;
	/** 清单是否声明 `browser` 入口（仅在请求 `withEntryPoints` 时由主进程读清单补出） */
	hasBrowserEntry?: boolean;
}

/** 调用扩展管理 RPC（统一 POST） */
async function callExtensionsRpc<T extends Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
	const response = await axiosInstance.post(NodeIPCServerUrl.IdeExtensionsRpc, body);
	return response.data as T;
}

/** 读取本窗口 id（工作区 RPC 需窗口身份做工作区隔离；与 extensionsClient 同口径） */
function readYunaWinId(): string {
	if (typeof window === 'undefined') {
		return '';
	}
	return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
}

/** 调用工作区 RPC（统一 POST，附带窗口身份） */
async function callWorkspaceRpc<T extends Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
	const response = await axiosInstance.post(NodeIPCServerUrl.IdeWorkspaceRpc, {
		...body,
		yunaWinId: readYunaWinId(),
	});
	return response.data as T;
}

/** 构造工作区文件的 nodeServer 端点地址（GET；mode=read 回字节，mode=stat 回元信息） */
export function buildWorkspaceFileUrl(absPath: string, mode: 'read' | 'stat' = 'read'): string {
	const params = new URLSearchParams({ path: absPath, yunaWinId: readYunaWinId(), mode });
	return `http://127.0.0.1:${getServePort()}/api${NodeIPCServerUrl.IdeWorkspaceFile}?${params.toString()}`;
}

/** 读取工作区文件元信息（越界/不存在返回 exists:false，由 provider 原样上抛） */
export async function statWorkspaceFile(absPath: string): Promise<ExtPathInfo> {
	try {
		const response = await fetch(buildWorkspaceFileUrl(absPath, 'stat'));
		if (!response.ok) {
			return { exists: false, isDirectory: false, size: 0, children: [] };
		}
		const data = (await response.json()) as { ok?: boolean; type?: string; size?: number };
		if (!data?.ok) {
			return { exists: false, isDirectory: false, size: 0, children: [] };
		}
		return {
			exists: true,
			isDirectory: data.type === 'directory',
			size: typeof data.size === 'number' ? data.size : 0,
			children: [],
		};
	} catch {
		return { exists: false, isDirectory: false, size: 0, children: [] };
	}
}

/** 读取扩展内文件内容（缺失时抛错，由引导层按扩展粒度隔离失败） */
async function readFileContent(
	id: string,
	relativePath: string
): Promise<{ content: string; encoding: 'utf8' | 'base64' }> {
	const resp = await callExtensionsRpc<{ ok: boolean; file?: { content: string; encoding: 'utf8' | 'base64' }; error?: string }>(
		{ action: 'extensions:fileContent', payload: { id, path: relativePath } }
	);
	if (!resp.ok || !resp.file) {
		throw new Error(resp.error ?? `读取扩展文件失败：${id}/${relativePath}`);
	}
	return resp.file;
}

/**
 * 构造扩展文件的宿主可加载地址（指向 nodeServer 的按需读取端点 GET /ide/extensions/file）。
 *
 * 官方 `registerFileUrl` 会把该地址登记为静态浏览器地址，宿主在加载扩展代码或资源时
 * 才 fetch 它；自定义 scheme 浏览器无法加载（实测 `Failed to fetch`），故用 http 地址。
 * 地址本身不含内容，故注册阶段的开销与扩展体积无关（懒加载）。
 */
export function buildExtensionFileUrl(id: string, relative: string): string {
	const params = new URLSearchParams({ id, path: relative });
	return `http://127.0.0.1:${getServePort()}/api${NodeIPCServerUrl.IdeExtensionFile}?${params.toString()}`;
}

/** 构造生产依赖实现 */
export function createExtHostRpcDeps(): ExtHostBootstrapDeps {
	return {
		async listInstalled(): Promise<ExtInstalledDescriptor[]> {
			// info withEntryPoints 打开：宿主引导须在服务构造前知道「是否存在浏览器扩展」，
			// info 据此按官方 `extensions.webWorker: 'auto'` 口径决定浏览器（Worker）扩展宿主的存亡
			const resp = await callExtensionsRpc<{ ok: boolean; items?: RegistryItem[] }>({
				action: 'extensions:list',
				payload: { withEntryPoints: true },
			});
			// info installPath 供 Node 进程宿主以 file:// 加载扩展代码（Web Worker 宿主用不到）
			return (resp.items ?? []).map((item) => ({
				id: item.id,
				version: item.version,
				enabled: item.enabled,
				installPath: item.installPath,
				isBuiltin: item.isBuiltin === true,
				hasMainEntry: item.hasMainEntry === true,
				hasBrowserEntry: item.hasBrowserEntry === true,
			}));
		},
		// info 宿主文件系统按需解析：只在宿主真正读取某文件时才问一次，注册阶段不遍历扩展目录
		statPath: statExtensionPath,
		
		async readManifest(id: string): Promise<Record<string, unknown>> {
			const file = await readFileContent(id, 'package.json');
			const parsed: unknown = JSON.parse(file.content);
			if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
				throw new Error(`扩展清单格式非法：${id}`);
			}
			return parsed as Record<string, unknown>;
		},
		// info 宿主按 URL 加载扩展代码与语法（官方 registerFileUrl 内部走 fetch / import），
		// info 故提供指向 nodeServer 按需读取端点的浏览器可加载地址（懒加载，不预读内容）
		createFileUrl: buildExtensionFileUrl,
		// info P6-2：把已保存的扩展配置投影为 vscode 用户配置，扩展侧 getConfiguration 才能读到
		readUserConfiguration: readUserConfigurationJson,
		// info P3-4：官方工作台部件（状态栏）挂载在独立容器上，避免与 IDE 自研外壳争用节点；
		// info 容器默认隐藏，由编辑器主面板的停靠占位（ExtWorkbenchDock）决定可见时机
		getWorkbenchContainer: ensureExtWorkbenchContainer,
		/** 工作区桥开关（设置归口「语言服务器」；读取失败按关闭处理，避免默认影响启动） */
		async isWorkspaceBridgeEnabled(): Promise<boolean> {
			const resp = await callWorkspaceRpc<{ ok?: boolean; workspaceBridge?: boolean }>({
				action: 'workspace:lsp:manage',
				args: [{ op: 'status' }],
			});
			return resp.workspaceBridge === true;
		},
		/** proposed API 放行表（策略 off 时为空表）；读取失败按空表（全部拒绝） */
		async getProposedApiGrants(): Promise<Record<string, string[]>> {
			const resp = await callExtensionsRpc<{ ok?: boolean; grants?: Record<string, string[]> }>({
				action: 'extensions:proposedApiGrants',
			});
			return resp.grants ?? {};
		},
		/** IDE 工作区投影（主根 + 参考根；读取失败按空工作区） */
		getWorkspaceProjection: fetchWorkspaceProjection,
		/** 工作区文件元信息 / 读取地址（`file://` 方案回落；越界由主进程端点再次校验） */
		statWorkspaceFile,
		workspaceFileUrl: (absPath: string) => buildWorkspaceFileUrl(absPath, 'read'),
	};
}

/** 拉取 IDE 工作区投影（工作区 RPC `workspace:get` → 纯投影纯函数） */
export async function fetchWorkspaceProjection(): Promise<WorkspaceProjection> {
	const resp = await callWorkspaceRpc<{
		ok?: boolean;
		root?: string | null;
		folders?: Array<{ absPath?: string }>;
		configPath?: string | null;
	}>({
		action: 'workspace:get',
		args: [],
	});
	const root = typeof resp.root === 'string' && resp.root.length > 0 ? resp.root : null;
	const absPaths = (resp.folders ?? [])
		.map((folder) => folder.absPath)
		.filter((value): value is string => typeof value === 'string' && value.length > 0);
	const configPath = typeof resp.configPath === 'string' && resp.configPath.length > 0 ? resp.configPath : null;
	return projectWorkspaceFolders({ root, referenceRoots: absPaths.filter((p) => p !== root), configPath });
}

/**
 * 工作区变更后把最新投影推送到已装配的工作区桥（未启用时为 no-op）。
 * 由 IDE 工作区状态变化（打开/切换/参考根增减）时调用，免重载即生效。
 */
export async function syncWorkspaceBridgeFromRpc(): Promise<void> {
	if (!isWorkspaceBridgeActive()) {
		return;
	}
	try {
		await pushWorkspaceProjection(await fetchWorkspaceProjection());
	} catch (error) {
		console.warn('[ext-host] 工作区桥投影推送失败:', error);
	}
}

/**
 * 上报一次扩展崩溃（注册或激活失败时调用）。
 *
 * 主进程按窗口内阈值判定熔断；熔断后主进程已把该扩展置为 `crashed` 并停用，
 * 此处同步从宿主注销，使已注册的语言特性与命令贡献立即失效（免重载 IDE）。
 */
async function reportExtensionCrash(id: string): Promise<void> {
	try {
		const { tripped } = await reportCrash(id);
		if (tripped) {
			console.warn(`[ext-host] 扩展连续崩溃已熔断停用：${id}`);
			await unregisterExtensionFromHost(id);
		}
	} catch (error) {
		console.warn(`[ext-host] 扩展崩溃上报失败：${id}`, error);
	}
}

/**
 * 仅完成宿主服务编排（不注册扩展）。
 *
 * 进入编辑器布局前 await 它：`initialize` 必须早于首个 editor 创建；扩展注册交给
 * 编辑器布局内的停靠组件后台推进，界面无需等待全部扩展加载完成。幂等，重复调用直接复用。
 */
export async function ensureExtHostInitializedFromRpc(options?: { timeoutMs?: number }): Promise<boolean> {
	return ensureExtHostInitialized(createExtHostRpcDeps(), options);
}

/** 从 RPC 引导扩展宿主（IDE 入口在渲染 App 之前 await 调用） */
export async function bootstrapExtHostFromRpc(
	onRegisterProgress?: (progress: ExtRegisterProgress) => void
): Promise<ExtHostBootstrapResult> {
	const result = await bootstrapExtHost({
		...createExtHostRpcDeps(),
		// info 逐条注册进度（UI 据此渲染「正在加载 x/y · 扩展名」，避免大批量注册时界面像死机）；
		// info 除调用方回调外统一发布给订阅者，使「进入编辑器布局的引导」与「注册表比对」两条路径都有进度
		onRegisterProgress: (progress) => {
			onRegisterProgress?.(progress);
			emitExtRegisterProgress(progress);
		},
		/** 扩展总开关（设置归口 `editor.extensions.enabled`，读取失败按开启处理） */
		async isHostEnabled(): Promise<boolean> {
			const resp = await callExtensionsRpc<{ ok: boolean; settings?: { enabled?: boolean } }>({
				action: 'extensions:getHostSettings',
			});
			return resp.settings?.enabled !== false;
		},
	});
	// info 注册失败与激活失败同口径计为崩溃：反复注册失败的扩展达阈值即被熔断停用，
	// info 避免每次引导都重复尝试同一个坏扩展
	for (const failure of result.failures) {
		void reportExtensionCrash(failure.id);
	}
	return result;
}

/** 宿主与注册表比对结果 */
export interface ExtHostSyncResult {
	/** 比对后宿主内已注册的扩展 id */
	registered: string[];
	/** 本次从宿主注销的扩展 id */
	unregistered: string[];
	/** 本次新注册进宿主的扩展 id */
	added: string[];
	/** 注册失败明细（id → 原因），供面板与日志定位 */
	failures: Array<{ id: string; reason: string }>;
	/** 本次比对读到的扩展总开关（false 时不会注册任何扩展） */
	hostEnabled: boolean;
	/** 本次比对读到的已安装条目数 */
	installedCount: number;
}

/** 当前窗口已应用到运行时的宿主设置快照 */
interface AppliedExtHostSettings {
	/** 扩展总开关 */
	enabled: boolean;
	/** 启动激活总开关 */
	activateOnStartup: boolean;
}

/** 已应用到当前宿主窗口的设置；用于忽略仅市场源变化等无关广播 */
let appliedHostSettings: AppliedExtHostSettings | null = null;

/** 设置广播退订句柄（只在编辑器宿主窗口持有） */
let extSettingsUnsubscribe: (() => void) | null = null;

/**
 * 把最新的宿主设置应用到当前编辑器窗口。
 *
 * `enabled` 改变时同步扩展注册集合与会话运行时；`activateOnStartup` 改变时直接更新运行中引擎。
 * `proposedApi` 无法热更新（官方仅初始化前读取放行表），这里不做伪热更。
 */
export async function applyExtHostSettingsChange(settings: ExtHostSettings): Promise<void> {
	const next: AppliedExtHostSettings = {
		enabled: settings.enabled !== false,
		activateOnStartup: settings.activateOnStartup === true,
	};
	const previous = appliedHostSettings;
	appliedHostSettings = next;
	if (!previous) {
		if (!next.enabled) {
			getExtActivationRuntime()?.dispose();
			setExtActivationRuntime(null);
		} else {
			getExtActivationRuntime()?.setActivateOnStartup(next.activateOnStartup);
		}
		return;
	}
	if (previous.enabled !== next.enabled) {
		if (!next.enabled) {
			getExtActivationRuntime()?.dispose();
			setExtActivationRuntime(null);
			await syncExtHostWithRegistry();
			return;
		}
		await syncExtHostWithRegistry();
		if (getExtActivationRuntime()) {
			getExtActivationRuntime()?.setActivateOnStartup(next.activateOnStartup);
		} else {
			setExtActivationRuntime(await startExtActivationRuntime());
		}
		return;
	}
	if (previous.activateOnStartup !== next.activateOnStartup) {
		getExtActivationRuntime()?.setActivateOnStartup(next.activateOnStartup);
	}
}

/**
 * 处理主进程广播的扩展设置变更：宿主窗口热更新运行态，非宿主窗口不初始化宿主服务。
 */
function handleExtSettingsChanged(payload: unknown): void {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
		return;
	}
	const message = payload as { scope?: unknown; settings?: unknown; values?: unknown };
	if (message.scope === 'host' && message.settings && typeof message.settings === 'object') {
		void applyExtHostSettingsChange(message.settings as ExtHostSettings).catch((error: unknown) => {
			console.warn('[ext-host] 宿主设置热更新失败:', error);
		});
		return;
	}
	if (message.scope === 'configuration' && message.values && typeof message.values === 'object') {
		void applyExtensionConfigurationToHost(message.values as ExtConfigurationValues).catch((error: unknown) => {
			console.warn('[ext-host] 扩展配置投影失败:', error);
		});
	}
}

/** 在当前编辑器窗口建立扩展设置广播订阅（重复调用复用同一订阅） */
function ensureExtSettingsSubscription(): void {
	if (extSettingsUnsubscribe || typeof window === 'undefined') {
		return;
	}
	const subscribe = window.yunaShell?.subscribeExtensionsSettingsChanged;
	if (!subscribe) {
		return;
	}
	extSettingsUnsubscribe = subscribe(handleExtSettingsChanged);
}

/**
 * 使宿主内的扩展集合与主进程注册表保持一致（面板安装 / 启停 / 卸载后调用，免去重载 IDE）。
 *
 * 注册方向复用引导（幂等：已注册的跳过、总开关关闭时不注册），注销方向按目标集合求差集。
 * 比对失败仅降级为告警，不阻断面板操作；失败明细与判定依据随结果回传，便于面板与日志定位。
 */
export async function syncExtHostWithRegistry(
	onRegisterProgress?: (progress: ExtRegisterProgress) => void
): Promise<ExtHostSyncResult> {
	const before = listRegisteredExtensions();
	const deps = createExtHostRpcDeps();
	const [installed, hostEnabled] = await Promise.all([
		deps.listInstalled(),
		(async (): Promise<boolean> => {
			const resp = await callExtensionsRpc<{ ok: boolean; settings?: { enabled?: boolean } }>({
				action: 'extensions:getHostSettings',
			});
			return resp.settings?.enabled !== false;
		})(),
	]);
	const bootstrap = await bootstrapExtHostFromRpc(onRegisterProgress);
	if (bootstrap.failures.length > 0) {
		console.warn('[ext-host] 注册表比对存在注册失败:', bootstrap.failures);
	}
	if (!bootstrap.available) {
		console.warn('[ext-host] 宿主未就绪，跳过注册表比对');
		return {
			registered: before,
			unregistered: [],
			added: [],
			failures: bootstrap.failures,
			hostEnabled,
			installedCount: installed.length,
		};
	}
	const desired = resolveDesiredHostIds(installed, hostEnabled);
	const unregistered: string[] = [];
	for (const id of resolveUnregisterIds(listRegisteredExtensions(), desired)) {
		if (await unregisterExtensionFromHost(id)) {
			unregistered.push(id);
		}
	}
	const registered = listRegisteredExtensions();
	const beforeSet = new Set(before);
	return {
		registered,
		unregistered,
		added: registered.filter((id) => !beforeSet.has(id)),
		failures: bootstrap.failures,
		hostEnabled,
		installedCount: installed.length,
	};
}

/** 激活触发运行时句柄 */
export interface ExtActivationRuntime {
	/** 通知执行了某命令（命令面板执行扩展命令前调用，返回新激活的扩展 id） */
	notifyCommand(commandId: string): string[];
	/** 运行期更新启动激活总开关，并在由关转开时补发声明 `*` 的扩展激活 */
	setActivateOnStartup(enabled: boolean): void;
	/** 释放模型事件订阅 */
	dispose(): void;
}

/**
 * 启动激活触发运行时（P2-3）。
 *
 * 宿主引导完成后调用：拉取激活索引与启动激活开关，按 IDE 侧事件显式激活扩展。
 * 索引或开关拉取失败时回落空索引（仅丧失自动激活能力，不阻断 IDE）。
 */
export async function startExtActivationRuntime(): Promise<ExtActivationRuntime> {
	let index: ExtActivationIndex = EMPTY_ACTIVATION_INDEX;
	let activateOnStartup = false;
	try {
		const [indexResp, settingsResp] = await Promise.all([
			callExtensionsRpc<{ ok: boolean; index?: ExtActivationIndex }>({ action: 'extensions:activationIndex' }),
			callExtensionsRpc<{ ok: boolean; settings?: { enabled?: boolean; activateOnStartup?: boolean } }>({
				action: 'extensions:getHostSettings',
			}),
		]);
		if (indexResp.ok && indexResp.index) {
			index = indexResp.index;
		}
		activateOnStartup = settingsResp.settings?.activateOnStartup === true;
		appliedHostSettings = {
			enabled: settingsResp.settings?.enabled !== false,
			activateOnStartup,
		};
	} catch (error) {
		console.warn('[ext-host] 激活索引拉取失败，自动激活能力降级:', error);
	}

	const engine = createExtActivationEngine({ index, activateOnStartup });
	let startupActivationEnabled = activateOnStartup;
	/**
	 * 按激活事件激活（Worker 宿主口径）。
	 *
	 * 事件名交官方扩展服务，由它按各扩展的 activationEvents 匹配并启动；
	 * 候选 id 仅用于失败时按扩展粒度上报熔断（激活失败不阻断其余事件与 IDE）。
	 */
	const activateEvent = (event: string, candidateIds: string[]): void => {
		void activateExtensionByEvent(event).catch((error: unknown) => {
			console.warn(`[ext-host] 激活事件处理失败：${event}`, error);
			for (const id of candidateIds) {
				void reportExtensionCrash(id);
			}
		});
	};

	const disposables: Array<() => void> = [];
	/** 按语言触发激活（含已存在模型，避免引导晚于编辑器创建时漏触发） */
	const triggerLanguage = (languageId: string): void => {
		if (!languageId) {
			return;
		}
		// info 索引预判：无扩展监听该语言时不发起激活事件（两侧 languageId 口径按 Monaco 归一）。
		// info 发射按「扩展声明的原始 languageId」逐组进行：官方 activateByEvent 按事件串原文
		// info 精确匹配，归一化事件（onLanguage:typescript）触发不了声明 typescriptreact 的扩展
		for (const group of engine.onLanguageGrouped(languageId)) {
			activateEvent(group.event, group.ids);
		}
	};
	for (const model of monaco.editor.getModels()) {
		triggerLanguage(model.getLanguageId());
	}
	const createdSub = monaco.editor.onDidCreateModel((model) => {
		triggerLanguage(model.getLanguageId());
		disposables.push(model.onDidChangeLanguage((event) => triggerLanguage(event.newLanguage)).dispose);
	});
	disposables.push(() => createdSub.dispose());

	// info 启动激活（仅总开关开启时索引才有候选）：官方以 `*` 事件表示「启动即激活」
	const activateStartupExtensions = (): void => {
		if (!startupActivationEnabled) {
			return;
		}
		const startupCandidates = engine.onStartup();
		if (startupCandidates.length > 0) {
			activateEvent('*', startupCandidates);
		}
	};
	activateStartupExtensions();
	// info 启动完成事件：宿主引导发生在编辑器就绪之后，此处即启动完成时机（部分扩展据此做延迟初始化）
	const startupFinishedCandidates = engine.onEvent('onStartupFinished');
	if (startupFinishedCandidates.length > 0) {
		activateEvent('onStartupFinished', startupFinishedCandidates);
	}

	return {
		notifyCommand(commandId: string): string[] {
			const ids = engine.onCommand(commandId);
			if (ids.length > 0) {
				activateEvent(`onCommand:${commandId}`, ids);
			}
			return ids;
		},
		setActivateOnStartup(enabled: boolean): void {
			const next = enabled === true;
			if (startupActivationEnabled === next) {
				return;
			}
			startupActivationEnabled = next;
			engine.setActivateOnStartup(next);
			activateStartupExtensions();
		},
		dispose(): void {
			for (const dispose of disposables) {
				dispose();
			}
			disposables.length = 0;
		},
	};
}

/** 当前会话是否已启动（引导 + 激活运行时均已就位） */
let sessionStarted = false;

/** 本窗口是否已启动扩展宿主会话（供调用方判断是否需要触发宿主比对） */
export function isExtHostSessionStarted(): boolean {
	return sessionStarted;
}
/** 进行中的启动会话（并发调用合并为一次） */
let sessionStartPromise: Promise<ExtHostBootstrapResult> | null = null;
/** 进行中的停止会话（并发调用合并为一次） */
let sessionStopPromise: Promise<void> | null = null;

/** 停止扩展宿主会话（退出 editor 布局时调用）：注销全部扩展、停激活订阅、收回停靠容器 */
export async function stopExtHostSession(): Promise<void> {
	if (sessionStopPromise) {
		return sessionStopPromise;
	}
	sessionStopPromise = (async () => {
		for (const id of listRegisteredExtensions()) {
			// info 与面板卸载同链路（释放文件登记）；单扩展失败不阻断其余
			await unregisterExtensionFromHost(id).catch(() => undefined);
		}
		// info 先 dispose 再清进程内单例句柄：顺序反了会让句柄取到 null、dispose 永不执行
		getExtActivationRuntime()?.dispose();
		setExtActivationRuntime(null);
		undockExtWorkbench();
		extSettingsUnsubscribe?.();
		extSettingsUnsubscribe = null;
		appliedHostSettings = null;
		sessionStarted = false;
		sessionStopPromise = null;
	})();
	return sessionStopPromise;
}

/**
 * 启动扩展宿主会话（进入 editor 布局时调用）：引导宿主 + 启动激活触发链路。
 * 幂等：已启动时直接返回；与停止会话并发时等待停止完成再启动（宿主 initialize 只允许一次）。
 */
export async function startExtHostSession(): Promise<ExtHostBootstrapResult> {
	if (sessionStarted) {
		return { available: true, registered: listRegisteredExtensions(), failures: [] };
	}
	if (sessionStopPromise) {
		await sessionStopPromise.catch(() => undefined);
	}
	if (sessionStartPromise) {
		return sessionStartPromise;
	}
	sessionStartPromise = (async () => {
		ensureExtSettingsSubscription();
		const result = await bootstrapExtHostFromRpc();
		setExtActivationRuntime(await startExtActivationRuntime());
		sessionStarted = true;
		return result;
	})().finally(() => {
		sessionStartPromise = null;
	});
	return sessionStartPromise;
}
