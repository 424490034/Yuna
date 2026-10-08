/**
 * extHostRuntime — 扩展宿主的生产接线（P2-5）。
 *
 * 把 `extHostEntry` 的依赖注入接口接到真实链路：
 * - 安装列表 / 文件清单 / 文件内容 / 清单 → nodeServer `/ide/extensions/rpc`（与 P1 安装链路同一入口）
 * - 扩展文件内容 → files-service 的内存文件系统（`RegisteredMemoryFile`），
 *   再以虚拟 URI 注册进宿主（`registerFileUrl`），无需额外的磁盘协议或静态服务。
 */
import * as monaco from 'monaco-editor';
import {
	RegisteredFileSystemProvider,
	RegisteredMemoryFile,
	registerFileSystemOverlay,
} from '@codingame/monaco-vscode-files-service-override';
import { axiosInstance } from '../../../config/setupAxios';
import { NodeIPCServerUrl } from '../../../consts/request';
import {
	activateExtension,
	bootstrapExtHost,
	listRegisteredExtensions,
	unregisterExtensionFromHost,
} from './extHostEntry';
import type {
	ExtFileContent,
	ExtHostBootstrapDeps,
	ExtHostBootstrapResult,
	ExtInstalledDescriptor,
} from './extHostEntry';
import { reportExtensionCrash as reportCrash } from './extensionsClient';
import { resolveDesiredHostIds, resolveUnregisterIds } from './extHostRegistrySync';
import { ensureExtWorkbenchContainer, undockExtWorkbench } from './extWorkbenchDockRuntime';
import { getExtActivationRuntime, setExtActivationRuntime } from './extActivationRuntime';
import type { ExtFileMapping } from './extHostFileMap';
import { createExtActivationEngine, EMPTY_ACTIVATION_INDEX } from './extActivation';
import type { ExtActivationIndex } from './extActivation';
import { readUserConfigurationJson } from './extConfigurationRuntime';

/** 已安装扩展条目（主进程注册表形态） */
interface RegistryItem {
	/** 扩展 id */
	id: string;
	/** 版本号 */
	version: string;
	/** 是否启用 */
	enabled: boolean;
}

/** 共享的内存文件系统提供者（全部扩展共用一个 overlay，避免重复注册） */
let sharedProvider: RegisteredFileSystemProvider | null = null;

/** 取得（首次创建并注册）共享文件系统提供者 */
function ensureFileSystemProvider(): RegisteredFileSystemProvider {
	if (!sharedProvider) {
		sharedProvider = new RegisteredFileSystemProvider(false);
		registerFileSystemOverlay(1, sharedProvider);
	}
	return sharedProvider;
}

/** 调用扩展管理 RPC（统一 POST） */
async function callExtensionsRpc<T extends Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
	const response = await axiosInstance.post(NodeIPCServerUrl.IdeExtensionsRpc, body);
	return response.data as T;
}

/** 把扩展文件内容写入内存文件系统（重复注册同一 URI 时跳过，保证重载幂等） */
function registerFileSystem(_id: string, mappings: ExtFileMapping[], contents: Map<string, string>): void {
	const provider = ensureFileSystemProvider();
	for (const mapping of mappings) {
		const content = contents.get(mapping.relative) ?? '';
		try {
			provider.registerFile(new RegisteredMemoryFile(monaco.Uri.parse(mapping.uri), content));
		} catch (error) {
			// info 已注册过的 URI 会抛错：重载/重复引导时属预期，跳过即可
			console.warn(`[ext-host] 文件已注册，跳过：${mapping.uri}`, error);
		}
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

/** 按扩展内相对路径推断 blob MIME 类型（脚本必须为 JS 类型，否则宿主无法按模块加载） */
function mimeTypeForExtensionFile(relativePath: string): string {
	const lower = relativePath.toLowerCase();
	if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
		return 'text/javascript';
	}
	if (lower.endsWith('.json')) {
		return 'application/json';
	}
	if (lower.endsWith('.css')) {
		return 'text/css';
	}
	if (lower.endsWith('.svg')) {
		return 'image/svg+xml';
	}
	return 'text/plain';
}

/**
 * 由扩展文件内容构造宿主可加载的 blob URL。
 *
 * 官方 `registerFileUrl` 会把该地址登记为静态浏览器地址并据此 fetch / import 扩展代码；
 * 自定义 scheme（`yuna-extension://`）浏览器无法加载（实测 `Failed to fetch`），故必须用 blob。
 * 非浏览器环境（单测）无 Blob / URL.createObjectURL 时返回 undefined，由调用方回落逻辑 URI。
 */
export function createExtensionFileBlobUrl(relativePath: string, file: ExtFileContent): string | undefined {
	if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
		return undefined;
	}
	if (file.encoding === 'base64') {
		const binary = atob(file.content);
		const bytes = new Uint8Array(binary.length);
		for (let index = 0; index < binary.length; index++) {
			bytes[index] = binary.charCodeAt(index);
		}
		return URL.createObjectURL(new Blob([bytes]));
	}
	return URL.createObjectURL(new Blob([file.content], { type: mimeTypeForExtensionFile(relativePath) }));
}

/** 释放 blob URL（缺省静默；重复释放不报错） */
export function revokeExtensionFileBlobUrl(url: string): void {
	if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
		URL.revokeObjectURL(url);
	}
}

/** 构造生产依赖实现 */
export function createExtHostRpcDeps(): ExtHostBootstrapDeps {
	return {
		async listInstalled(): Promise<ExtInstalledDescriptor[]> {
			const resp = await callExtensionsRpc<{ ok: boolean; items?: RegistryItem[] }>({ action: 'extensions:list' });
			return (resp.items ?? []).map((item) => ({ id: item.id, version: item.version, enabled: item.enabled }));
		},
		async listFiles(id: string): Promise<string[]> {
			const resp = await callExtensionsRpc<{ ok: boolean; files?: string[]; error?: string }>({
				action: 'extensions:files',
				payload: { id },
			});
			if (!resp.ok) {
				throw new Error(resp.error ?? `读取扩展文件清单失败：${id}`);
			}
			return resp.files ?? [];
		},
		readFile: readFileContent,
		async readManifest(id: string): Promise<Record<string, unknown>> {
			const file = await readFileContent(id, 'package.json');
			const parsed: unknown = JSON.parse(file.content);
			if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
				throw new Error(`扩展清单格式非法：${id}`);
			}
			return parsed as Record<string, unknown>;
		},
		registerFileSystem,
		// info 宿主按 URL 加载扩展代码与语法（官方 registerFileUrl 内部走 fetch / import），
		// info 故必须提供浏览器可加载的 blob URL，而非自定义 scheme
		createFileUrl: createExtensionFileBlobUrl,
		revokeFileUrl: revokeExtensionFileBlobUrl,
		// info P6-2：把已保存的扩展配置投影为 vscode 用户配置，扩展侧 getConfiguration 才能读到
		readUserConfiguration: readUserConfigurationJson,
		// info P3-4：官方工作台部件（状态栏）挂载在独立容器上，避免与 IDE 自研外壳争用节点；
		// info 容器默认隐藏，由编辑器主面板的停靠占位（ExtWorkbenchDock）决定可见时机
		getWorkbenchContainer: ensureExtWorkbenchContainer,
	};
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
			await unregisterExtensionFromHost(id, createExtHostRpcDeps());
		}
	} catch (error) {
		console.warn(`[ext-host] 扩展崩溃上报失败：${id}`, error);
	}
}

/** 从 RPC 引导扩展宿主（IDE 入口在渲染 App 之前 await 调用） */
export async function bootstrapExtHostFromRpc(): Promise<ExtHostBootstrapResult> {
	const result = await bootstrapExtHost({
		...createExtHostRpcDeps(),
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

/**
 * 使宿主内的扩展集合与主进程注册表保持一致（面板安装 / 启停 / 卸载后调用，免去重载 IDE）。
 *
 * 注册方向复用引导（幂等：已注册的跳过、总开关关闭时不注册），注销方向按目标集合求差集。
 * 比对失败仅降级为告警，不阻断面板操作；失败明细与判定依据随结果回传，便于面板与日志定位。
 */
export async function syncExtHostWithRegistry(): Promise<ExtHostSyncResult> {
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
	const bootstrap = await bootstrapExtHostFromRpc();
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
		// info 传 deps 以便一并释放该扩展的 blob URL（不传则仅释放文件登记句柄）
		if (await unregisterExtensionFromHost(id, deps)) {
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
			callExtensionsRpc<{ ok: boolean; settings?: { activateOnStartup?: boolean } }>({
				action: 'extensions:getHostSettings',
			}),
		]);
		if (indexResp.ok && indexResp.index) {
			index = indexResp.index;
		}
		activateOnStartup = settingsResp.settings?.activateOnStartup === true;
	} catch (error) {
		console.warn('[ext-host] 激活索引拉取失败，自动激活能力降级:', error);
	}

	const engine = createExtActivationEngine({ index, activateOnStartup });
	/** 逐个激活并隔离单扩展失败（激活失败不影响其余扩展与 IDE；连续失败上报熔断） */
	const activateAll = (ids: string[]): void => {
		for (const id of ids) {
			void activateExtension(id).catch((error: unknown) => {
				console.warn(`[ext-host] 扩展激活失败：${id}`, error);
				void reportExtensionCrash(id);
			});
		}
	};

	const disposables: Array<() => void> = [];
	/** 按语言触发激活（含已存在模型，避免引导晚于编辑器创建时漏触发） */
	const triggerLanguage = (languageId: string): void => {
		if (!languageId) {
			return;
		}
		activateAll(engine.onLanguage(languageId));
	};
	for (const model of monaco.editor.getModels()) {
		triggerLanguage(model.getLanguageId());
	}
	const createdSub = monaco.editor.onDidCreateModel((model) => {
		triggerLanguage(model.getLanguageId());
		disposables.push(model.onDidChangeLanguage((event) => triggerLanguage(event.newLanguage)).dispose);
	});
	disposables.push(() => createdSub.dispose());

	activateAll(engine.onStartup());

	return {
		notifyCommand(commandId: string): string[] {
			const ids = engine.onCommand(commandId);
			activateAll(ids);
			return ids;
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
		const deps = createExtHostRpcDeps();
		for (const id of listRegisteredExtensions()) {
			// info 传 deps 以便一并释放 blob URL 与文件登记（与面板卸载同链路）；单扩展失败不阻断其余
			await unregisterExtensionFromHost(id, deps).catch(() => undefined);
		}
		// info 先 dispose 再清进程内单例句柄：顺序反了会让句柄取到 null、dispose 永不执行
		getExtActivationRuntime()?.dispose();
		setExtActivationRuntime(null);
		undockExtWorkbench();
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
		const result = await bootstrapExtHostFromRpc();
		setExtActivationRuntime(await startExtActivationRuntime());
		sessionStarted = true;
		return result;
	})().finally(() => {
		sessionStartPromise = null;
	});
	return sessionStartPromise;
}
