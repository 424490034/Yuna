/**
 * extHostEntry — 扩展宿主引导（P2-5）。
 *
 * 宿主运行在独立 Web Worker（`ExtensionHostKind.LocalWebWorker`，官方 `enableWorkerExtensionHost` 开关），
 * 由官方 WebWorkerExtensionHost 在承载 iframe 内启动 worker 并接管扩展代码执行；
 * 渲染主线程只保留 workbench 侧（mainThread）服务，扩展代码不再占用渲染线程。
 *
 * 时序约束（Spike 结论 ①）：`initialize()` 必须在**首个 editor 创建之前**且**只调用一次**，
 * 故由 IDE 入口在渲染 App 之前 await 本模块；重复调用被幂等守卫拦下。
 *
 * 依赖注入：安装列表 / 清单读取 / 文件地址构造 / 路径信息全部由调用方传入（生产走 nodeServer），
 * 便于单测与后续替换传输层。扩展文件**不在注册阶段枚举或读取**：只登记入口点地址，
 * 其余文件由 `extension-file` 方案的按需 provider 在宿主真正读取时经 nodeServer 取用。
 */
// info 宿主激活走官方扩展服务的「激活事件」通道（Worker 宿主不提供按 id 取 API 的能力）
import { getService, IExtensionService, initialize } from '@codingame/monaco-vscode-api';
import { ExtensionHostKind, registerExtension } from '@codingame/monaco-vscode-api/extensions';
import type { IDisposable } from '@codingame/monaco-vscode-api/vscode/vs/base/common/lifecycle';
import type { IExtension } from '@codingame/monaco-vscode-api/vscode/vs/platform/extensions/common/extensions';
import getConfigurationServiceOverride, {
	updateUserConfiguration,
} from '@codingame/monaco-vscode-configuration-service-override';
import getFilesServiceOverride from '@codingame/monaco-vscode-files-service-override';
import getLanguagesServiceOverride from '@codingame/monaco-vscode-languages-service-override';
import getExtensionsServiceOverride from '@codingame/monaco-vscode-extensions-service-override';
import getModelServiceOverride from '@codingame/monaco-vscode-model-service-override';
import getEditorServiceOverride from '@codingame/monaco-vscode-editor-service-override';
// info P3-4：状态栏部件与工作台布局。官方 api 包不含状态栏部件（IStatusbarService 为桩），
// info 部件本体在 view-status-bar-service-override；其构造依赖 IWorkbenchLayoutService，故一并挂载 layout override。
import getLayoutServiceOverride from '@codingame/monaco-vscode-layout-service-override';
import getStatusBarServiceOverride from '@codingame/monaco-vscode-view-status-bar-service-override';
import { mountExtensionStatusBar } from './extStatusBarRuntime';
// info P4-1/P4-2：TextMate 引擎（官方 override）。按扩展清单 contributes.grammars 的 language 注册
// info tokenization 工厂；无 grammar 的语言由官方实现返回 null，自动回落 Monaco 内置 Monarch。
import getTextmateServiceOverride from '@codingame/monaco-vscode-textmate-service-override';
// info P4-1 配套：官方 theme-service-override 会顶掉 monaco 的 standalone 主题通道
// info （`IThemeService` / `IStandaloneThemeService` / `IWorkbenchThemeService` 在官方实现中共用
// info `themeService` 标识），使应用自研主题的 `defineTheme` 失效；
// info 故改用自研适配层：以 standalone 主题服务为基类补齐引擎所需的 tokenColors / tokenColorMap。
import { getExtThemeServiceOverride } from './extThemeRuntime';
// info P4-0：alias 到 editor-api 后 Monaco 不再自带 TS/JSON/CSS/HTML 语言服务，
// info 语言声明 / 语法 / 语言配置 / 片段由官方默认扩展（system 扩展）提供。
// info 导入即向扩展服务的 builtin 列表登记，whenReady() 在 initialize 之后等待其装载完成。
import { whenReady as cssDefaultsReady } from '@codingame/monaco-vscode-css-default-extension';
import { whenReady as htmlDefaultsReady } from '@codingame/monaco-vscode-html-default-extension';
import { whenReady as javascriptDefaultsReady } from '@codingame/monaco-vscode-javascript-default-extension';
import { whenReady as jsonDefaultsReady } from '@codingame/monaco-vscode-json-default-extension';
import { whenReady as typescriptDefaultsReady } from '@codingame/monaco-vscode-typescript-basics-default-extension';
import { extensionFileUri, normalizeExtensionRelativePath } from './extHostFileMap';
import { registerExtFileProvider } from './extHostFileProvider';
import type { ExtPathInfo } from './extHostFileProvider';

/** 已安装扩展的登记信息（由主进程注册表提供） */
export interface ExtInstalledDescriptor {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 版本号 */
	version: string;
	/** 是否启用（禁用时不注册到宿主） */
	enabled: boolean;
	/** 版本目录的绝对路径（Node 进程宿主据此以 file:// 加载扩展代码；Web Worker 宿主不需要） */
	installPath?: string;
}

/** 扩展在宿主上的登记句柄（统一「Web Worker 宿主」与「Node 进程宿主」两种注册方式） */
interface ExtHostRegistration {
	/** 释放宿主侧登记 */
	dispose(): Promise<void>;
	/** 登记扩展内某文件的加载地址（仅 Web Worker 宿主需要；Node 宿主直接从磁盘读取） */
	registerFileUrl?(path: string, url: string): IDisposable;
}

/**
 * 官方扩展服务的增量接口。
 *
 * `deltaExtensions` 是服务实现上的方法（官方以它做增量注册，见官方 registerExtension 实现），
 * 未出现在公开的 IExtensionService 接口上，故此处显式扩展类型而非使用 any。
 */
interface ExtensionServiceWithDelta extends IExtensionService {
	deltaExtensions(toAdd: IExtension[], toRemove: IExtension[]): Promise<void>;
}

/** 引导依赖（生产实现走 nodeServer RPC） */
export interface ExtHostBootstrapDeps {
	/** 列出已安装扩展 */
	listInstalled(): Promise<ExtInstalledDescriptor[]>;
	/** 读取扩展内某路径的信息（宿主文件系统按需解析：stat + readdir） */
	statPath(id: string, relative: string): Promise<ExtPathInfo>;
	/** 读取某扩展清单（package.json 解析结果） */
	readManifest(id: string): Promise<Record<string, unknown>>;
	/**
	 * 构造扩展文件的宿主可加载 URL（缺省不提供，回落逻辑 URI）。
	 *
	 * 只产出地址指针、**不读取文件内容**：官方 `registerFileUrl` 登记的是懒加载条目，
	 * 宿主在真正加载扩展代码或资源时才 fetch 该地址（与 VS Code web 宿主同口径）。
	 */
	createFileUrl?(id: string, relative: string): string | undefined;
	/** 扩展总开关（缺省视为开启；返回 false 时不注册任何扩展） */
	isHostEnabled?(): Promise<boolean>;
	/** 已保存的扩展配置（vscode 用户配置 JSON 文本，服务就绪前写入；缺省不初始化） */
	readUserConfiguration?(): Promise<string>;
	/** 扩展宿主的 workbench 容器（官方状态栏等部件的挂载点；缺省用 document.body） */
	getWorkbenchContainer?(): HTMLElement | undefined;
	/** 日志（缺省 console） */
	log?(message: string): void;
	/** 注册进度回调（逐条上报，UI 据此渲染加载进度条） */
	onRegisterProgress?(progress: ExtRegisterProgress): void;
}

/** 引导结果 */
export interface ExtHostBootstrapResult {
	/** 宿主是否可用 */
	available: boolean;
	/** 已注册扩展 id */
	registered: string[];
	/** 失败明细（id → 原因） */
	failures: Array<{ id: string; reason: string }>;
}

/** 注册进度（每条扩展注册完上报一次，供 UI 渲染「正在加载 x/y · 扩展名」） */
export interface ExtRegisterProgress {
	/** 已处理条数 */
	done: number;
	/** 待注册总条数 */
	total: number;
	/** 当前扩展 id */
	id: string;
}

/**
 * 让出主线程一个宏任务。
 *
 * 批量注册时每条扩展都要读清单并调宿主 API，连续执行会长时间独占渲染线程
 * （实测连续注册数十个真实扩展后 UI 完全无响应）。逐条注册后让出，UI 才能刷新进度、保持可交互。
 */
function yieldToMainThread(): Promise<void> {
	return new Promise((resolve) => {
		// info 原生调度器可用时优先（让出更彻底），否则回落宏任务
		const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
		if (scheduler && typeof scheduler.yield === 'function') {
			void scheduler.yield().then(
				() => resolve(),
				() => resolve()
			);
			return;
		}
		setTimeout(resolve, 0);
	});
}

/**
 * info Node 进程宿主开关（正式能力，验证期默认关闭）。
 *
 * info 仅当 URL 带 `extHostNode=1` 时启用：把扩展宿主从 Worker 换成独立的 Node 子进程，
 * info 使 Node 依赖型扩展（有 main 入口、用 fs/child_process/原生 require）能真正运行。
 * info 未启用时行为不变（仍用 Worker 宿主）。
 */
function isNodeProcessHostEnabled(): boolean {
	if (typeof window === 'undefined') {
		return false;
	}
	try {
		return new URLSearchParams(window.location.search).get('extHostNode') === '1';
	} catch {
		return false;
	}
}

/** 本次会话是否使用 Node 进程宿主（启动时确定，贯穿整个会话） */
const useNodeProcessHost = isNodeProcessHostEnabled();

/** 幂等守卫：initialize 只允许一次 */
let initializePromise: Promise<boolean> | null = null;

/** 已注册扩展（避免重复注册触发宿主重复装载） */
const registeredIds = new Set<string>();

/**
 * 已注册扩展的宿主句柄（注销 / 文件登记释放用）。
 *
 * Worker 宿主返回的句柄不含 `getApi()`：激活改由官方扩展服务按「激活事件」驱动
 * （见 `activateExtensionByEvent`），句柄只用于生命周期管理。
 */
const registeredApis = new Map<string, ExtHostRegistration>();

/**
 * 已注册扩展的文件 URL 句柄（按扩展 id 归档）。
 *
 * `registerFileUrl` 会往文件服务里登记「扩展文件路径 → 内容来源」条目，重复登记同一路径会抛
 * `file '...' already exists`；这些句柄必须随注销一并释放，否则禁用后再启用（或卸载后重装）
 * 会因残留登记而注册失败。
 */
const registeredFileDisposables = new Map<string, IDisposable[]>();

/**
 * 初始化宿主服务（幂等；失败返回 false 而不抛出，避免拖垮 IDE 启动）。
 *
 * 传入 deps 时会把已保存的扩展配置投影进 vscode 用户配置（P6-2）。
 * 用 `updateUserConfiguration` 而非 `initUserConfiguration`：后者按官方约定只能在服务就绪前调用，
 * 而它的内部实现依赖服务定位，在 `initialize` 之前 await 会与服务就绪互等（实测导致 IDE 入口挂起、首屏空白）。
 */
export async function ensureExtHostInitialized(deps?: ExtHostBootstrapDeps): Promise<boolean> {
	if (initializePromise) {
		return initializePromise;
	}
	initializePromise = (async () => {
		// info 容器在服务构造时读取（LayoutService 构造默认取 workbench 容器），故须在 initialize 时传入
		const container =
			deps?.getWorkbenchContainer?.() ?? (typeof document === 'undefined' ? undefined : document.body);
		// info 为 `extension-file` 方案注册按需只读 provider（必须在 initialize 之前：
		// info 文件服务在服务创建时定型 provider）。扩展文件不再逐个登记地址，改由文件服务
		// info 在宿主真正读取时经 nodeServer 按需解析（与 VS Code web 宿主同口径）
		if (deps?.statPath) {
			registerExtFileProvider({
				statPath: (id, relative) => deps.statPath(id, relative),
				fileUrl: (id, relative) => deps.createFileUrl?.(id, relative) ?? extensionFileUri(id, relative),
			});
		}
		// info 注入 Node 进程宿主（须在 initialize 之前：宿主工厂在服务创建时即定型）
		if (isNodeProcessHostEnabled()) {
			const { installNodeProcessExtHost } = await import('./extNodeProcessHost');
			installNodeProcessExtHost();
		}
		await initialize(
			{
				...getConfigurationServiceOverride(),
				...getFilesServiceOverride(),
				...getLanguagesServiceOverride(),
				// info Node 进程宿主模式下不启用 Worker 宿主：扩展改由注入的 LocalProcess 宿主执行，
			// info 该宿主已被替换为独立的 Node 子进程（见 extNodeProcessHost）；其余情况仍用官方 Worker 宿主
			...getExtensionsServiceOverride(
				useNodeProcessHost ? {} : { enableWorkerExtensionHost: true }
			),
				...getModelServiceOverride(),
				...getEditorServiceOverride(() => Promise.resolve(undefined)),
				...getTextmateServiceOverride(),
				...getExtThemeServiceOverride(),
				...getLayoutServiceOverride(),
				...getStatusBarServiceOverride(),
			},
			container
		);
		// info P6-2：把已保存的扩展配置投影进 vscode 用户配置（服务就绪后调用）
		if (deps?.readUserConfiguration && typeof updateUserConfiguration === 'function') {
			try {
				await updateUserConfiguration(await deps.readUserConfiguration());
			} catch (error) {
				// info 用户配置投影失败仅降级为「扩展读默认值」，不影响宿主可用性
				console.warn('[ext-host] 用户配置投影失败:', error);
			}
		}
		// info 默认扩展在 initialize 后由扩展服务装载；等待就绪以确认语言声明与语法已登记
		// info （必须在 initialize 之后 await：whenReady 内部等待服务就绪，提前 await 会互等）
		await Promise.all([
			jsonDefaultsReady(),
			cssDefaultsReady(),
			htmlDefaultsReady(),
			javascriptDefaultsReady(),
			typescriptDefaultsReady(),
		]);
		// info P3-4：官方包无 workbench 创建流程，主状态栏部件需在此显式补一次 create 才可见
		if (container) {
			await mountExtensionStatusBar(container);
			// info 主题重放：宿主 initialize 早于应用 monacoSetup（defineTheme），
			// info 状态栏部件以官方默认主题 applyStyles 后无人触发刷新 → 残留注册表默认紫 #68217A；
			// info 官方 setTheme 对未注册主题名会静默回落 vs 亮色，直 setTheme('void-dark') 必被回落
			// info （monacoSetup 随 App 依赖图加载，晚于本引导）→ 状态栏内联紫条滞留。
			// info 故经 monacoSetup 的重放函数执行「先 defineTheme 后 setTheme」：
			// info 重放按窗口当前亮暗态选主题，且 setTheme 的主题名保证已定义
			try {
				const { replayEditorTheme } = await import('../utils/monacoSetup');
				replayEditorTheme();
			} catch (error) {
				console.warn('[ext-host] 主题重放失败（状态栏可能保持默认色）:', error);
			}
		}
		return true;
	})().catch((error: unknown) => {
		// info 宿主不可用时保留 IDE 可用性：编辑器与既有 LSP 不依赖扩展宿主
		initializePromise = null;
		console.error('[ext-host] 宿主初始化失败:', error);
		return false;
	});
	return initializePromise;
}

/**
 * 补齐宿主可加载的入口点字段。
 *
 * 扩展宿主为 web 宿主，入口点只认 `browser`（`extHostExtensionService._getEntryPoint` 直接取该字段）；
 * 而 npm / Open VSX 上的桌面扩展通常只声明 `main`，若不补齐，扩展代码**永不加载**、
 * `activate()` 空转（实测：注册与激活均"成功"，但 provider / 命令贡献全部为 0）。
 * 故未声明 `browser` 时以 `main` 兜底。返回新对象，不修改入参。
 */
export function withBrowserEntryPoint(manifest: Record<string, unknown>): Record<string, unknown> {
	if (typeof manifest.browser === 'string' && manifest.browser) {
		return manifest;
	}
	const main = manifest.main;
	if (typeof main !== 'string' || !main) {
		return manifest;
	}
	return { ...manifest, browser: main };
}

/** 宿主注册所需的清单最小结构字段 */
const REQUIRED_MANIFEST_FIELDS = ['name', 'publisher', 'version', 'engines'] as const;

/** 校验清单具备宿主注册所需的最小结构（缺失时抛错，由引导层按扩展粒度隔离） */
function assertHostManifest(id: string, manifest: Record<string, unknown>): void {
	for (const field of REQUIRED_MANIFEST_FIELDS) {
		if (manifest[field] === undefined || manifest[field] === null) {
			throw new Error(`扩展清单缺少 ${field}：${id}`);
		}
	}
}

/** 注册单个扩展（清单 + 入口点），返回是否成功 */
async function registerSingleExtension(
	descriptor: ExtInstalledDescriptor,
	deps: ExtHostBootstrapDeps
): Promise<void> {
	const { id, version } = descriptor;
	const manifest = await deps.readManifest(id);
	assertHostManifest(id, manifest);
	// info Node 进程宿主：扩展以真实磁盘路径注册（location 为 file://），宿主才能 require 扩展入口
	if (useNodeProcessHost) {
		await registerDiskExtension(descriptor, manifest);
		return;
	}
	// info 清单来自扩展 package.json（主进程已校验身份），此处按宿主契约断言最小结构，其余字段由宿主自行消费；
	// info 另需补齐 web 宿主认的入口点字段（browser），否则扩展代码不会被加载
	const hostManifest = withBrowserEntryPoint(manifest);
	// info 显式传 `/<version>` 作为扩展位置路径：官方据 authority（扩展 id）+ path 组出
	// info `extension-file://<id>/<version>/<relative>`，宿主文件系统据此按需解析（见 extHostFileProvider）
	const api = registerExtension(
		hostManifest as unknown as Parameters<typeof registerExtension>[0],
		// info 扩展代码在独立 worker 内加载与执行（宿主运行位置搬运：渲染主线程只跑 mainThread 侧）
		ExtensionHostKind.LocalWebWorker,
		{ path: `/${normalizeExtensionRelativePath(version)}` }
	);
	const handle: ExtHostRegistration = {
		dispose: () => api.dispose(),
		registerFileUrl: (path, url) => api.registerFileUrl(path, url),
	};
	// info 只登记入口点：VS Code web 宿主加载扩展代码只 fetch 入口一个文件（browser 扩展须自打包），
	// info 其余文件（语法 / 主题 / 图标 / nls）由文件系统 provider 按需读取，注册阶段不遍历目录。
	// info 句柄归档：注销时按句柄释放，保证「禁用后再启用」「卸载后重装」都能重新登记
	const fileDisposables: IDisposable[] = [];
	try {
		const entry = typeof hostManifest.browser === 'string' ? hostManifest.browser : undefined;
		if (entry) {
			const relative = normalizeExtensionRelativePath(entry);
			// info 优先用运行时提供的按需读取地址；非浏览器环境回落逻辑 URI
			const url = deps.createFileUrl?.(id, relative) ?? extensionFileUri(id, relative, version);
			const registered = handle.registerFileUrl?.(`/${relative}`, url);
			if (registered) {
				fileDisposables.push(registered);
			}
		}
	} catch (error) {
		// info 登记中途失败时释放已登记项，避免留下半成品状态阻塞后续注册
		for (const disposable of fileDisposables) {
			disposable.dispose();
		}
		await handle.dispose().catch(() => undefined);
		throw error;
	}
	registeredIds.add(id);
	registeredApis.set(id, handle);
	registeredFileDisposables.set(id, fileDisposables);
}

/**
 * Node 进程宿主下从磁盘注册扩展。
 *
 * Node 宿主的扩展入口加载走 `require(module.fsPath)`，要求扩展 location 为 `file://` 且指向真实磁盘目录
 * （官方 `registerExtension` 固定用 `extension-file://` 虚拟 scheme，仅适用于 web 宿主，故此处自行登记）。
 * 登记通过扩展服务的增量接口完成；注销时以同一扩展对象移除。
 */
async function registerDiskExtension(
	descriptor: ExtInstalledDescriptor,
	manifest: Record<string, unknown>
): Promise<void> {
	const { id, installPath } = descriptor;
	if (!installPath) {
		throw new Error(`Node 进程宿主需要扩展的磁盘路径：${id}`);
	}
	// info 运行时按需加载（不设顶层值导入）：这些模块为 ESM，静态导入会让非浏览器环境的模块加载被牵连
	const [{ URI }, { ExtensionType, TargetPlatform }] = await Promise.all([
		import('@codingame/monaco-vscode-api/vscode/vs/base/common/uri'),
		import('@codingame/monaco-vscode-api/vscode/vs/platform/extensions/common/extensions'),
	]);
	const service = (await getExtensionService()) as unknown as ExtensionServiceWithDelta;
	// info 构造宿主识别的扩展描述：location 为真实磁盘目录，入口取 manifest.main（Node 宿主口径）
	const extension = {
		manifest,
		type: ExtensionType.User,
		isBuiltin: false,
		identifier: { id },
		location: URI.file(installPath),
		targetPlatform: TargetPlatform.UNDEFINED,
		isValid: true,
		validations: [],
		preRelease: false,
	} as unknown as IExtension;
	await service.deltaExtensions([extension], []);
	registeredIds.add(id);
	registeredApis.set(id, {
		dispose: async () => {
			await service.deltaExtensions([], [extension]);
		},
	});
}

/** 官方扩展服务句柄（首次取用后缓存，避免每次激活都走服务定位） */
let extensionServicePromise: Promise<IExtensionService> | null = null;

/** 取官方扩展服务（幂等缓存） */
function getExtensionService(): Promise<IExtensionService> {
	if (!extensionServicePromise) {
		extensionServicePromise = getService(IExtensionService);
	}
	return extensionServicePromise;
}

/**
 * 按激活事件激活扩展（P2-3 触发链路，Worker 宿主口径）。
 *
 * Worker 宿主不提供按扩展 id 取 API 的能力，激活统一交回官方扩展服务：
 * 由它按各扩展声明的 activationEvents 匹配并启动对应宿主内的扩展。
 * IDE 侧只需把「打开语言文件 / 执行命令 / 启动完成」翻译成标准激活事件（如 `onLanguage:ts`）。
 * 未注册任何扩展时官方服务直接 resolve，不抛错。
 */
export async function activateExtensionByEvent(event: string): Promise<void> {
	if (!event) {
		return;
	}
	const extensionService = await getExtensionService();
	await extensionService.activateByEvent(event);
}

/** 当前已注册到宿主的扩展 id（按注册顺序） */
export function listRegisteredExtensions(): string[] {
	return [...registeredIds];
}

/**
 * 从宿主注销单个扩展（禁用 / 卸载后调用，免去重载 IDE）。
 * 未注册时返回 false 且不抛错；宿主侧释放失败仅降级为告警，不影响其余扩展与 IDE。
 */
export async function unregisterExtensionFromHost(id: string): Promise<boolean> {
	const api = registeredApis.get(id);
	if (!api) {
		return false;
	}
	registeredApis.delete(id);
	registeredIds.delete(id);
	// info 先释放文件 URL 登记：残留会让同一扩展的再次注册抛 `file '...' already exists`
	const fileDisposables = registeredFileDisposables.get(id) ?? [];
	registeredFileDisposables.delete(id);
	for (const disposable of fileDisposables) {
		try {
			disposable.dispose();
		} catch (error) {
			console.warn(`[ext-host] 扩展文件登记释放失败：${id}`, error);
		}
	}
	try {
		await api.dispose();
	} catch (error) {
		console.warn(`[ext-host] 扩展注销失败：${id}`, error);
	}
	return true;
}

/**
 * 引导扩展宿主并注册全部已启用扩展。
 * 单个扩展注册失败不影响其余扩展与 IDE 可用性，失败明细回传供面板展示。
 */
export async function bootstrapExtHost(deps: ExtHostBootstrapDeps): Promise<ExtHostBootstrapResult> {
	const log = deps.log ?? ((message: string) => console.log(message));
	const failures: Array<{ id: string; reason: string }> = [];
	const available = await ensureExtHostInitialized(deps);
	if (!available) {
		return { available: false, registered: [], failures };
	}

	// info 扩展总开关关闭时不注册任何扩展（设置归口：语言服务面板「扩展」区块）
	if (deps.isHostEnabled) {
		const hostEnabled = await deps.isHostEnabled().catch(() => true);
		if (!hostEnabled) {
			log('[ext-host] 扩展总开关已关闭，跳过扩展注册');
			return { available: true, registered: [], failures };
		}
	}

	let installed: ExtInstalledDescriptor[] = [];
	try {
		installed = await deps.listInstalled();
	} catch (error) {
		log(`[ext-host] 读取已安装扩展失败：${String(error)}`);
		return { available: true, registered: [], failures };
	}

	// info 先取待注册清单：进度必须按「本次真正要注册的条数」计，否则禁用/已注册项会让 x/y 虚高
	//
	// info 此处**不存在任何按体积/规模跳过的分支**：本仓库不设扩展体积上限。
	// info 注册成本只与扩展条数相关——每条只读一次清单 + 登记入口点，既不枚举目录也不读文件内容，
	// info 故扩展再大也不会拖慢注册；且注册由编辑器布局内的停靠组件在首帧之后异步推进（逐条让出主线程），
	// info 因此「注册全部扩展（含巨型扩展）」不影响页面加载。
	const pending = installed.filter((descriptor) => descriptor.enabled && !registeredIds.has(descriptor.id));
	let done = 0;
	for (const descriptor of pending) {
		try {
			await registerSingleExtension(descriptor, deps);
		} catch (error) {
			failures.push({ id: descriptor.id, reason: error instanceof Error ? error.message : String(error) });
		}
		done += 1;
		deps.onRegisterProgress?.({ done, total: pending.length, id: descriptor.id });
		// info 逐条让出主线程：批量注册（真实扩展动辄数十个）不得独占渲染线程导致 UI 冻结
		await yieldToMainThread();
	}

	log(`[ext-host] 已注册扩展 ${registeredIds.size} 个，失败 ${failures.length} 个`);
	return { available: true, registered: [...registeredIds], failures };
}

/** 供测试与重载场景复位内部状态（生产不调用） */
export function resetExtHostStateForTest(): void {
	initializePromise = null;
	extensionServicePromise = null;
	registeredIds.clear();
	registeredApis.clear();
	registeredFileDisposables.clear();
}
