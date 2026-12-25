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
// info Worker 宿主的 worker 脚本分发依赖 MonacoEnvironment.getWorkerUrl（label=extensionHostWorkerMain），
// info 其安装必须先于本模块的任何官方模块加载：官方服务在服务就绪阶段即启动 Worker 宿主，
// info 而 monacoSetup 随编辑器组件渲染才加载，届时 Worker 宿主早已启动失败（getWorkerUrl 缺失）
import '../utils/monacoEnvironment';
import { getService, IExtensionService, initialize } from '@codingame/monaco-vscode-api';
import {
	ExtensionHostKind,
	getForcedExtensionHostKind,
	registerExtension,
} from '@codingame/monaco-vscode-api/extensions';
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
// info 扩展存储栈：tslf 等扩展激活时会写 ExtensionStorageService（扩展启用状态/版本记录），
// info 未挂接时激活链路报「setExtensionState is not supported」并中断扩展初始化（实测 tsserver 空转根因之一）
import getStorageServiceOverride from '@codingame/monaco-vscode-storage-service-override';
import getUserDataProfileServiceOverride from '@codingame/monaco-vscode-user-data-profile-service-override';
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
// info TS/JS 语言特性（tsserver 语言服务：补全 / 诊断 / 悬停等）由**内置扩展**
// info `vscode.typescript-language-features` 提供，与 VS Code 桌面版一致：其 `main` 入口是 Node 版，
// info 运行于 Node 扩展宿主，tsserver 以 Node 方式加载 TS 插件（扩展声明的 typescriptServerPlugins，
// info 如 styled-components 的 CSS 属性补全）才生效。浏览器（browser 入口）版走 web tsserver，
// info 其插件加载器要求插件自带 `browser` 字段，仅声明 `main` 的 TS 插件会被拒绝——故此处不再
// info 装载浏览器版，改由内置扩展经磁盘注册进入 Node 宿主（见 extBuiltinExtensions / build-tslf.mjs）。
import { extensionFileUri, normalizeExtensionRelativePath, stripDotSegments } from './extHostFileMap';
import type { WorkspaceProjection } from './workspaceFoldersProjection';
import {
	forgetDiskExtensionDir,
	registerDiskExtensionDir,
	registerExtDiskFileProvider,
	registerExtFileProvider,
	registerWorkspaceRoots,
} from './extHostFileProvider';
import type { ExtFileProviderDeps, ExtPathInfo } from './extHostFileProvider';
import { installDesktopHostKindPicker, patchBrowserHostKindPicker } from './extHostKindPicker';
import type { HostKindPickerModuleLoader } from './extHostKindPicker';
// info 扩展宿主诊断桥：官方 mainThread 诊断顾客依赖 UriIdentityService（缺失即顾客实例化失败、
// info 诊断永不回显到编辑器），须在 initialize 前注册（见 extDiagnosticsBridge）
import { installExtDiagnosticsBridge } from './extDiagnosticsBridge';
// info 语言选择器口径归一桥：扩展按 VS Code 原始 languageId（typescriptreact 等）声明文档选择器，
// info 本 IDE Monaco 口径为 typescript/javascript，不归一即扩展 provider 永不命中（见 extLanguageSelectorBridge）
import { installExtLanguageSelectorBridge } from './extLanguageSelectorBridge';
// info 扩展图标字体补链：Node 磁盘注册使官方 joinPath 出 file:// 字体地址，http 页面拒绝加载
// info （图标全成豆腐块）；须在扩展注册进宿主前以 http 地址预注册同 id 字体定义（先注册者胜）
import { preloadExtensionIconFonts } from './extIconFontBridge';
// info 编辑器实例桥：editorService fallback 回调（把「模型已解析但无编辑器展示」的资源路由到 IDE 打开链路）
import { resolveIdeCodeEditor } from './extEditorServiceBridge';
// info 文档保存契约桥：以可用实现替换官方 unsupported 文本文件服务桩（didSave/dirty 事件源）
import { createExtDocumentSaveServiceOverride } from './extDocumentSaveBridge';
// info WorkspaceEdit 落盘桥：以支持未打开文件落盘的实现替换 standalone bulkEdit 服务
import { createExtWorkspaceEditServiceOverride } from './extWorkspaceEditBridge';
// info Output 服务桥：内置通道注册 + 扩展通道本地落点 + 扩展宿主控制台双写（官方 output contribution 不可用时的等价链路）
import { forwardConsoleToOutputChannel, getOutputServiceOverride } from './extOutputChannels';
// info 视图服务桥：视图可见性/聚焦委托 IDE 面板宿主（官方 views 服务缺失时的等价实现）
import { createExtViewsServiceOverride } from './extViewsServiceOverride';
// info Webview 宿主：iframe 沙箱承载 createWebviewPanel / webviewView（官方 webview 服务缺失时的等价实现）
import { createExtWebviewServiceOverride } from './extWebviewServiceOverride';
// info 未命名文档兼容面：服务集合就绪后挂载模型服务（官方 $tryCreateDocument 依赖同步建模型）
import { primeIdeUntitledModelService } from './extTextFileServiceCompat';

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
	/** 是否为内置扩展（随应用分发、不可卸载；供宿主描述与 `vscode.Extension.isBuiltin` 使用） */
	isBuiltin?: boolean;
	/** 清单是否声明 `main` 入口（由主进程读清单补出，见 `listInstalled`） */
	hasMainEntry?: boolean;
	/** 清单是否声明 `browser` 入口（由主进程读清单补出，见 `listInstalled`） */
	hasBrowserEntry?: boolean;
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
	/** 工作区桥开关（设置归口「语言服务器」；缺省视为关闭） */
	isWorkspaceBridgeEnabled?(): Promise<boolean>;
	/** proposed API 放行表（缺省按空表，即全部拒绝） */
	getProposedApiGrants?(): Promise<Record<string, string[]>>;
	/** IDE 工作区投影（用于注入真实 file:// 工作区文件夹；缺省按空工作区） */
	getWorkspaceProjection?(): Promise<WorkspaceProjection>;
	/** 工作区文件元信息（`file://` 方案下工作区文件回落读取；缺省不回落读工作区） */
	statWorkspaceFile?(absPath: string): Promise<ExtPathInfo>;
	/** 工作区文件按需读取地址（缺省不回落读工作区） */
	workspaceFileUrl?(absPath: string): string;
	/** 日志（缺省 console） */
	log?(message: string): void;
	/**
	 * 宿主选择器模块加载器（缺省动态导入官方模块；注入用于测试，避免加载 ESM 原文）。
	 *
	 * 桌面语义选择器须在扩展服务构造前定型，引导流程因此需要官方浏览器版选择器模块中的类原型
	 * （见 extHostKindPicker 的 patchBrowserHostKindPicker）。
	 */
	loadKindPickerModule?: HostKindPickerModuleLoader;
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
 * info Node 进程宿主开关（默认启用）。
 *
 * info 默认把扩展宿主放在独立 Node 子进程：Node 依赖型扩展（有 main 入口、用 fs/child_process/
 * info 原生 require 的扩展，如 eslint / tailwindcss / prettier）只有在该宿主下才能真正激活，
 * info 在 Worker 宿主下只能注册、激活会挂起。仅当 URL 显式带 `extHostNode=0` 时才回退 Worker 宿主
 * info （保留该开关用于宿主差异排查与紧急回退）。
 */
function isNodeProcessHostEnabled(): boolean {
	if (typeof window === 'undefined') {
		return false;
	}
	try {
		return new URLSearchParams(window.location.search).get('extHostNode') !== '0';
	} catch {
		return true;
	}
}

/** 本次会话是否使用 Node 进程宿主（启动时确定，贯穿整个会话） */
const useNodeProcessHost = isNodeProcessHostEnabled();

/** 宿主模式覆盖（仅测试设置；null 表示按运行时判定） */
let nodeProcessHostOverride: boolean | null = null;

/** 本次注册是否走 Node 进程宿主（测试可覆盖运行时判定） */
function isNodeProcessHost(): boolean {
	return nodeProcessHostOverride ?? useNodeProcessHost;
}

/**
 * 桌面语义宿主类型选择器是否已装配到扩展服务上。
 *
 * 装配成功时 main-only 扩展无需伪造 `browser` 入口点即可通过注册闸门（见 extHostKindPicker）；
 * 装配失败时回退到「补齐 browser 入口点」的兼容路径，保证扩展仍可注册。
 */
let desktopKindPickerInstalled = false;

/**
 * 是否需要用 `browser` 入口点补齐清单。
 *
 * 两种情形需要：Web Worker 宿主（扩展入口按 `browser` 解析）；Node 进程宿主下桌面语义选择器
 * 未能装配时（官方 browser 版选择器只把 kind 含 `web` 的扩展判为本地可运行）。
 * 桌面语义选择器就位后清单原样传入，避免伪造入口点使扩展类型判定失真。
 */
function shouldPatchBrowserEntryPoint(): boolean {
	return !isNodeProcessHost() || !desktopKindPickerInstalled;
}

/** 幂等守卫：initialize 只允许一次 */
let initializePromise: Promise<boolean> | null = null;

/** 底层初始化任务（超时后仍保留：重试复用同一任务，避免重复调用官方 initialize 造成已初始化冲突） */
let initializeRun: Promise<boolean> | null = null;

/** 底层初始化是否已成功完成（成功即永久就绪，超时后迟到的成功同样可观测） */
let initializedOk = false;

/** 底层官方 initialize 是否已到达终态（成功/失败均算；超时放弃等待时仍为 false） */
let initializeSettled = false;

/** 读取官方 initialize 终态标记（服务图守卫用：failed 可能只是包装超时，initialize 仍在后台） */
export function isExtHostInitializeSettled(): boolean {
	return initializeSettled;
}

/** 读取官方 initialize 是否已成功完成（服务图可用的唯一判定） */
export function isExtHostInitializeSuccessful(): boolean {
	return initializedOk;
}

/** 宿主初始化可选配置 */
export interface EnsureExtHostOptions {
	/** 初始化超时上限（毫秒；缺省不设超时，仅正整数生效） */
	timeoutMs?: number;
}

/** 本次会话是否已装配工作区桥（开关启用且 override 已并入 initialize） */
let workspaceBridgeActive = false;

/** 工作区桥是否已装配（供工作区变更时的投影推送判定；未装配则推送为 no-op） */
export function isWorkspaceBridgeActive(): boolean {
	return workspaceBridgeActive;
}

/** 推送工作区投影到已装配的工作区桥（未装配时静默；供运行期工作区变更调用） */
export async function pushWorkspaceProjection(projection: WorkspaceProjection): Promise<void> {
	if (!workspaceBridgeActive) {
		return;
	}
	const workspaceBridge = await import('./extWorkspaceContext');
	await workspaceBridge.applyWorkspaceProjection(projection);
}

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
 * 本次会话是否启用浏览器（Worker）扩展宿主。
 *
 * 由宿主编排在**服务构造前**按官方 `extensions.webWorker: 'auto'` 口径定型，构造后无法更改
 * （该开关是 `IExtensionService` 的构造入参）。取值同时决定桌面语义选择器的
 * `hasWebWorkerExtHost`（web 类型分支是否可达），两处必须同域，否则选择器会给出不存在的宿主。
 */
let workerExtensionHostEnabled = true;

/**
 * 判定安装集里是否存在「只声明 browser 入口」的扩展（官方 `extensions.webWorker: 'auto'` 口径）。
 *
 * 浏览器（Worker）扩展宿主只在真的有浏览器扩展时才有存在意义：官方把
 * `extensions.webWorker` 默认成 `'auto'`，并由 `LazyCreateExtensionHostManager` 保证
 * 「宿主持有扩展才真正创建 iframe + worker」。同一口径前移到宿主服务构造前，使无浏览器扩展时
 * 该宿主整个不存在——不再为「无入口点的声明式内置扩展」白建一个扩展宿主及其 worker。
 */
function hasWebOnlyInstalledExtension(installed: readonly ExtInstalledDescriptor[]): boolean {
	return installed.some(
		(descriptor) => descriptor.enabled && descriptor.hasBrowserEntry === true && descriptor.hasMainEntry !== true
	);
}

/**
 * 读取安装集并判定是否需要浏览器扩展宿主。
 *
 * 取不到安装清单（非生产路径）时返回 true：宁可多建一个宿主，也不因缺信息把扩展丢在无宿主的运行位置。
 * 清单读取失败时返回 false——该情形下引导会整体上报失败、不会有任何扩展被注册（见 `bootstrapExtHost`）。
 */
async function detectWebOnlyInstalledExtension(deps?: ExtHostBootstrapDeps): Promise<boolean> {
	if (!deps) {
		return true;
	}
	try {
		return hasWebOnlyInstalledExtension(await deps.listInstalled());
	} catch {
		return false;
	}
}

/**
 * 扩展同步服务覆盖聚合（逐项隔离装配）：
 * 输出/视图/Webview 三组覆盖各自 try/catch——单项装配异常仅告警降级，
 * 不得拖垮扩展宿主 initialize（历史教训：文本文件服务缺少编码事件即导致整个宿主引导失败）。
 */
function collectExtSyncServiceOverrides(): Record<string, unknown> {
  const overrides: Record<string, unknown> = {};
  const groups: Array<{ name: string; create: () => Record<string, unknown> }> = [
    { name: 'output', create: getOutputServiceOverride },
    { name: 'views', create: createExtViewsServiceOverride },
    { name: 'webview', create: createExtWebviewServiceOverride },
  ];
  for (const group of groups) {
    try {
      Object.assign(overrides, group.create());
    } catch (error) {
      console.warn(`[ext-host] ${group.name} 服务覆盖装配失败（降级继续，扩展宿主不受影响）:`, error);
    }
  }
  return overrides;
}

/**
 * 初始化宿主服务（幂等；失败返回 false 而不抛出，避免拖垮 IDE 启动）。
 *
 * 传入 deps 时会把已保存的扩展配置投影进 vscode 用户配置（P6-2）。
 * 用 `updateUserConfiguration` 而非 `initUserConfiguration`：后者按官方约定只能在服务就绪前调用，
 * 而它的内部实现依赖服务定位，在 `initialize` 之前 await 会与服务就绪互等（实测导致 IDE 入口挂起、首屏空白）。
 */
export function ensureExtHostInitialized(
	deps?: ExtHostBootstrapDeps,
	options?: EnsureExtHostOptions
): Promise<boolean> {
	if (initializedOk) {
		return Promise.resolve(true);
	}
	if (initializePromise) {
		return initializePromise;
	}
	// info 复用底层初始化任务：超时只结束包装 Promise，不重新发起官方 initialize（重复调用会因服务已初始化而报错）
	const runInitialize = async (): Promise<boolean> => {
		// info 容器在服务构造时读取（LayoutService 构造默认取 workbench 容器），故须在 initialize 时传入
		const container =
			deps?.getWorkbenchContainer?.() ?? (typeof document === 'undefined' ? undefined : document.body);
		// info 注入 Node 进程宿主（须在 initialize 之前：宿主工厂在服务创建时即定型）
		if (useNodeProcessHost) {
			const { installNodeProcessExtHost } = await import('./extNodeProcessHost');
			installNodeProcessExtHost();
		}
		// info 诊断桥补链（须在 initialize 之前：顾客实例化发生在首个宿主启动时，
		// info 其解析 UriIdentityService 的注册必须先于服务集合冻结）
		await installExtDiagnosticsBridge();
		// info 浏览器（Worker）扩展宿主的存亡须在服务构造前定案（该开关是 IExtensionService 的构造入参）：
		// info 按官方桌面版 `extensions.webWorker: 'auto'` 口径，只有安装集里真的存在「只声明 browser 入口」
		// info 的扩展时才创建它；没有就整个不建——声明式内置扩展（无任何入口点）因此回到本地进程宿主，
		// info 与官方桌面语义一致（官方桌面版也不会为它们拉起浏览器扩展宿主）。
		// info Node 进程宿主模式才做此判定：Worker 宿主模式（extHostNode=0）下它是唯一宿主，必须启用。
		const logInitRaw = deps?.log ?? ((message: string) => console.log(message));
		// info 引导日志双写 Output 内置「Extension Host」通道（官方 MainThreadConsole 同域语义）
		const logInit = (message: string) => {
			forwardConsoleToOutputChannel('info', [message]);
			logInitRaw(message);
		};
		if (isNodeProcessHost()) {
			workerExtensionHostEnabled = await detectWebOnlyInstalledExtension(deps);
			logInit(
				`[ext-host] 浏览器扩展宿主：${
					workerExtensionHostEnabled ? '启用（安装集存在 browser 入口扩展）' : '关闭（安装集无 browser 入口扩展）'
				}`
			);
		} else {
			workerExtensionHostEnabled = true;
		}
		// info 宿主选择器语义须在扩展服务**构造之前**定型：官方 override 的选择器由服务构造时 new 出来
		// info （不经依赖注入），而首次运行位置分配紧随生命周期就绪（就绪在服务初始化期间即可能到达）。
		// info 若等取到服务实例再替换选择器字段，首批扩展（内置扩展）的运行位置早已分配并被运行位置追踪器
		// info 缓存、不再重算——其中只声明 main 的扩展会因此拿不到运行位置，且不会有任何报错。
		// info 故在此直接改写官方浏览器版选择器的判定方法，使其自构造那一刻起即为桌面语义。
		const hostKindPickerPrototypePatched = await patchBrowserHostKindPicker(
			getForcedExtensionHostKind,
			{ hasWebWorkerExtHost: workerExtensionHostEnabled },
			deps?.loadKindPickerModule
		);
		// info 工作区桥（设置归口「语言服务器」）：启用时先取 IDE 工作区投影，构造配置服务时即以 URI 作为默认工作区。
		// info 官方工作区服务由配置覆盖承载（其 startup 依赖 acquireInstantiationService），不可顶替服务；
		// info 且在「构造时」给定工作区可避免运行期工作区变更事件（后者会触发 codingame 状态栏部件的样式断言）。
		let workspaceProjection: WorkspaceProjection | null = null;
		let bridgeWorkspaceUri: unknown;
		if (deps?.isWorkspaceBridgeEnabled && deps.getWorkspaceProjection) {
			try {
				if (await deps.isWorkspaceBridgeEnabled()) {
					workspaceProjection = await deps.getWorkspaceProjection();
					const root = workspaceProjection.folders[0]?.path;
					if (root) {
						const uriModule = await import('@codingame/monaco-vscode-api/vscode/vs/base/common/uri');
						bridgeWorkspaceUri = uriModule.URI.file(root);
						workspaceBridgeActive = true;
						// info 运行态探针：供 CDP 断言桥是否生效及其文件夹（与 __yunaExtHost* 同范式）
						(globalThis as { __yunaWorkspaceBridge?: unknown }).__yunaWorkspaceBridge = {
							active: true,
							state: workspaceProjection.state,
							folders: workspaceProjection.folders,
						};
						logInit('[ext-host] 工作区桥已启用（IDE 工作区 → 宿主语言服务）');
					}
				}
			} catch (error) {
				// info 投影获取失败仅降级为默认工作区，不阻断宿主初始化
				console.warn('[ext-host] 工作区投影获取失败，回落默认工作区:', error);
			}
		}
		// info proposed API 放行表：策略允许时按扩展清单声明的提案注入宿主 product 配置；
		// info 否则官方 proposed-api 门禁会剥离并报错（扩展静默失效）。拉取失败按空表（全部拒绝）。
		let proposedApiGrants: Record<string, string[]> = {};
		if (deps?.getProposedApiGrants) {
			try {
				proposedApiGrants = await deps.getProposedApiGrants();
			} catch (error) {
				console.warn('[ext-host] proposed API 放行表获取失败，按全部拒绝:', error);
			}
		}
		await initialize(
			{
				// info 默认工作区（单根）：启用桥且取到主根时以真实 file:// 根构造；否则官方默认
				...getConfigurationServiceOverride(bridgeWorkspaceUri as Parameters<typeof getConfigurationServiceOverride>[0]),
				...getFilesServiceOverride(),
				...getLanguagesServiceOverride(),
				// info Node 进程宿主与浏览器（Worker）宿主按需并存（官方桌面语义）：
				// info - 桌面扩展（main 入口，eslint / prettier 等）由注入的 LocalProcess 宿主（独立 Node 子进程）承载
				// info - 只声明 browser 入口的浏览器扩展由 Worker 宿主承载（压入 Node 宿主会被静默丢弃）
				// info Worker 宿主的存亡按官方 `extensions.webWorker: 'auto'` 口径在上方定案：
				// info 安装集无浏览器扩展时关闭它，避免为一个没人用的宿主拉起 iframe + worker
				...getExtensionsServiceOverride({ enableWorkerExtensionHost: workerExtensionHostEnabled }),
				...getModelServiceOverride(),
				// info 编辑器实例桥：官方 wrapOpenEditor 在本仓编辑器集合找不到目标模型时调此 fallback，
				// info 把「模型已解析但无编辑器展示」的资源路由到 IDE 既有 tab 打开链路（extEditorServiceBridge）。
				// info IDE 的 monaco 实例与官方服务同口径，已展示文件的 activeTextEditor/visibleTextEditors
				// info /selection 等能力由官方 mainThreadDocumentsAndEditors 顾客自动生效
				...getEditorServiceOverride(resolveIdeCodeEditor),
				...getTextmateServiceOverride(),
				...getExtThemeServiceOverride(),
				...getLayoutServiceOverride(),
				...getStatusBarServiceOverride(),
				// info 扩展存储与用户配置档案栈（tslf 激活依赖 setExtensionState；缺省即中断激活）
				...getStorageServiceOverride(),
				...getUserDataProfileServiceOverride(),
				// info 文档保存契约桥：替换 missing-services 的 unsupported 文本文件服务桩（其 files 事件源
				// info 不可达导致官方 mainThreadDocuments 顾客实例化失败、didSave/dirty 事件全部缺失），
				// info 事件源单例与 IDE 保存链路通知共用同一对象（extDocumentSaveBridge）
				...createExtDocumentSaveServiceOverride(),
				// info WorkspaceEdit 落盘桥：替换 standalone 的 bulkEdit 服务（仅支持模型已存在的编辑），
				// info 未打开文件经 IDE 既有 fs 通道读盘-改-写回（extWorkspaceEditBridge）
				...createExtWorkspaceEditServiceOverride(),
				// info Output 服务桥：内置通道（Git/TypeScript/Extension Host）注册 + 扩展通道本地登记落点，
				// info 并把扩展宿主控制台输出双写进 Output 面板（官方 37.3.3 无 output contribution）
				...collectExtSyncServiceOverrides(),
			},
			container,
			Object.keys(proposedApiGrants).length > 0
				? { productConfiguration: { extensionEnabledApiProposals: proposedApiGrants } }
				: undefined
		);
		// info 未命名文档模型服务挂载：服务集合初始化后同步取 IModelService 交给文本文件服务兼容面
		// info （extensions 的 openTextDocument({content}) / $tryCreateDocument 依赖同步建模型）
		try {
			const { StandaloneServices } = await import('@codingame/monaco-vscode-api');
			const { IModelService } = await import('@codingame/monaco-vscode-api/vscode/vs/editor/common/services/model.service');
			primeIdeUntitledModelService(StandaloneServices.get(IModelService));
		} catch (error) {
			console.warn('[ext-host] 未命名文档模型服务挂载失败（Untitled API 降级）:', error);
		}
		// info 语言选择器桥：须在 initialize 之后（取语言特性服务实例）且在任何扩展注册语言特性之前
		// info 完成注册表包装，否则扩展按原始 languageId 声明的 provider 匹配不到本 IDE 的模型语言
		await installExtLanguageSelectorBridge();
		// info 桌面语义选择器分两级落点：
		// info ① 主路径——构造前原型改写（上方已完成）：注册闸门与运行位置分配天然同口径，首次分配即桌面语义；
		// info ② 回退路径——改写不可用时替换服务与运行位置追踪器上的选择器实例：只对「替换之后」的注册
		// info    生效，替换前已缓存的运行位置不再重算，故仍需宿主开关收敛兜底。
		// info 官方 browser 版选择器对「本地安装且只声明 main」的扩展判定为 null（注册闸门直接丢弃、不报错）；
		// info 桌面语义按扩展类型分派（workspace / ui → 本地进程宿主，web → 浏览器宿主）。
		if (hostKindPickerPrototypePatched) {
			// info 原型已改写：不再触碰服务实例字段，避免出现「同一个判定分两处实现」的第二来源
			desktopKindPickerInstalled = true;
			logInit('[ext-host] 宿主选择器语义：构造前原型改写（桌面语义，首次分配即生效）');
		} else {
			try {
				const extensionService = await getService(IExtensionService);
				// info 选择器与宿主开关同域：浏览器宿主不存在时 web 类型分支不可达（官方 hasWebWorkerExtHost 门控），
				// info 否则选择器会给出一个没有宿主的运行位置——闸门放行、分配阶段无人承载
				desktopKindPickerInstalled = installDesktopHostKindPicker(extensionService, getForcedExtensionHostKind, {
					hasWebWorkerExtHost: workerExtensionHostEnabled,
				});
				logInit(
					`[ext-host] 宿主选择器语义：实例替换（回退路径，${desktopKindPickerInstalled ? '已装配' : '装配失败'}）`
				);
				if (!desktopKindPickerInstalled) {
					console.warn('[ext-host] 宿主类型选择器装配失败，回退为补齐 browser 入口点的兼容路径');
				}
			} catch (error) {
				desktopKindPickerInstalled = false;
				console.warn('[ext-host] 宿主类型选择器装配异常，回退为补齐 browser 入口点的兼容路径:', error);
			}
		}
		// info 落点模式对外可观测：宿主选择器语义是否真的在服务构造前生效，需可在运行态断言（供验证脚本读取）
		(globalThis as { __yunaExtHostKindPickerMode?: string }).__yunaExtHostKindPickerMode = hostKindPickerPrototypePatched
			? 'prototype'
			: desktopKindPickerInstalled
				? 'instance'
				: 'none';
		// info 为 `extension-file` 方案补上「按需读取已安装扩展文件」能力。必须在 initialize 之后：该能力
		// info 以扩展官方 provider 实例的方式实现（官方 provider 承载内置系统扩展的语法 / 语言配置 / nls），
		// info 只有服务就绪后才能取回实例。注意该方案**不能注册第二个 provider**（registerProvider 对已存在
		// info 的 scheme 抛 already registered；registerCustomProvider 只能在服务初始化前调用），故既不能顶替
		// info 也不能叠加，只能扩展官方实例；顶替会让内置扩展文件全部读不到 → 语法装载失败、高亮整体消失
		if (deps?.statPath) {
			const fileDeps: ExtFileProviderDeps = {
				statPath: (id, relative) => deps.statPath(id, relative),
				fileUrl: (id, relative) => deps.createFileUrl?.(id, relative) ?? extensionFileUri(id, relative),
				...(deps.statWorkspaceFile ? { statWorkspaceFile: deps.statWorkspaceFile } : {}),
				...(deps.workspaceFileUrl ? { workspaceFileUrl: deps.workspaceFileUrl } : {}),
			};
			// info 工作区根同步：`file://` 方案下工作区文件回落读取的边界（缺省/失败按空，不回落读工作区）
			if (deps.getWorkspaceProjection) {
				try {
					registerWorkspaceRoots((await deps.getWorkspaceProjection()).folders.map((folder) => folder.path));
				} catch {
					registerWorkspaceRoots([]);
				}
			}
			await registerExtFileProvider(fileDeps);
			// info 磁盘注册扩展（Node 进程宿主）的资源地址是 file://，渲染层该方案只有内存 delegate、
			// info 读盘必然失败（实测 InMemoryFileSystemProvider）：注入语法（如 styled 注入 source.ts）
			// info 装载失败后模板串内容仍是字符串 token，输入属性名不弹补全。故给 file 方案补同一回落能力，
			// info 回落范围限定在已登记扩展安装目录内，工作区等既有路径行为不变。
			await registerExtDiskFileProvider(fileDeps);
		}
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
	};
	let run = initializeRun;
	if (!run) {
		run = runInitialize()
			.catch((error: unknown) => {
				// info 宿主不可用时保留 IDE 可用性：编辑器与既有 LSP 不依赖扩展宿主
				console.error('[ext-host] 宿主初始化失败:', error);
				// info 显式失败允许后续重试：清空底层任务；已成功初始化则由 initializedOk 永久短路
				initializeRun = null;
				return false;
			})
			.then((ok) => {
				if (ok) {
					initializedOk = true;
				}
				// info 官方 initialize 已落定（成功/失败均算）：服务图守卫按终态放行编辑器创建
				initializeSettled = true;
				return ok;
			});
		initializeRun = run;
	}
	// info 收敛：失败时复位当前包装缓存，允许下一次调用复用或重建底层任务
	const settle = (ok: boolean): boolean => {
		if (!ok && initializePromise === pending) {
			initializePromise = null;
		}
		return ok;
	};
	const timeoutMs = options?.timeoutMs;
	let pending: Promise<boolean>;
	if (typeof timeoutMs !== 'number' || timeoutMs <= 0) {
		pending = run.then(settle);
		initializePromise = pending;
		return pending;
	}
	pending = new Promise<boolean>((resolve) => {
		let settled = false;
		/** 收敛一次并清理超时定时器 */
		const finish = (ok: boolean): void => {
			if (settled) {
				return;
			}
			settled = true;
			if (timer !== undefined) {
				clearTimeout(timer);
			}
			resolve(settle(ok));
		};
		/** 初始化超时兜底定时器 */
		const timer = setTimeout(() => {
			console.warn(`[ext-host] 宿主初始化超时（${timeoutMs}ms），按失败降级并允许重试`);
			finish(false);
		}, timeoutMs);
		void run.then(finish, () => finish(false));
	});
	initializePromise = pending;
	return pending;
}

/**
 * 补齐宿主可加载的入口点字段（`browser`），并使其通过宿主的「本地可运行」判定。
 *
 * 两处约束都由本函数一并解决：
 * 1. **入口解析**：web 宿主的入口点只取 `browser` 字段；npm / Open VSX 上的桌面扩展通常
 *    只声明 `main`，若不补齐，扩展代码**永不加载**、`activate()` 空转
 *    （实测：注册与激活均"成功"，但 provider / 命令贡献全部为 0）。
 * 2. **宿主类型判定（兼容路径）**：官方 `browser` 版宿主类型选择器只把 kind 含 `web` 的扩展判为
 *    「本地可运行」。扩展清单只声明 `main` 时 kind 被推断为 `['workspace']`，而 `workspace`
 *    仅在**远端**安装时才给出运行位置，于是「本地安装且无远端」下判定结果为 null，扩展会被
 *    **静默丢弃**（`_canAddExtension` 返回 false：注册既不报错、也不登记进注册表）。
 *    补齐后 kind 推断为 `['workspace', 'web']`，判定命中 `web`，随后由选择器兜底为本地宿主。
 *
 *    本仓库默认的 Node 进程宿主**不再走这条兼容路径**：官方选择器已被换成桌面语义实现
 *    （见 extHostKindPicker），`workspace` 类型直接判定为本地进程宿主，故清单原样传入。
 *    仅当 Web Worker 宿主，或选择器装配失败时，才需要本函数补齐入口点。
 *
 * `browser === main` 保证入口在两种平台判定下指向同一文件，故 Node 进程宿主亦可安全复用
 * （其宿主进程非浏览器环境，入口按 `main` 解析，`browser` 只参与上述判定）。
 * 返回新对象，不修改入参。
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
	const { id } = descriptor;
	const manifest = await deps.readManifest(id);
	assertHostManifest(id, manifest);
	// info 图标字体补链：须在扩展注册进宿主（官方处理 icons 贡献点）之前用 http 地址预注册同 id
	// info 字体定义（官方 registerIconFont 先注册者胜，且官方图标采用该方法的返回值），
	// info 否则官方生成的 @font-face 用 file:// 地址，http 页面拒载 → 图标渲染为豆腐块。
	// info 失败仅降级（字体缺失 → 豆腐块），不阻断扩展注册
	if (deps.createFileUrl) {
		await preloadExtensionIconFonts({ extensionId: id, manifest, createFileUrl: deps.createFileUrl }).catch(() => 0);
	}
	// info 清单来自扩展 package.json（主进程已校验身份），此处按宿主契约断言最小结构，其余字段由宿主自行消费；
	// info 仅在需要时补齐宿主认的入口点字段（browser）：见 shouldPatchBrowserEntryPoint
	const hostManifest = shouldPatchBrowserEntryPoint() ? withBrowserEntryPoint(manifest) : manifest;
	// info Node 进程宿主：扩展以真实磁盘路径注册（location 为 file://），宿主才能 require 扩展入口；
	// info 清单同样传入补齐后的 hostManifest（入口仍按 `main` 解析，`browser` 只参与宿主类型判定）
	if (isNodeProcessHost()) {
		// info web 类扩展（只声明 browser 入口）例外：改走浏览器（Worker）宿主。
		// info 官方 `pickRunningLocation` 对 web 扩展固定返回 LocalWebWorker，Node 宿主无法执行
		// info browser 代码，混入本地进程宿主会被分派语义静默丢弃（tsserver 语言特性即此类）
		if (hasOnlyBrowserEntryPoint(manifest)) {
			if (!workerExtensionHostEnabled) {
				// info 本会话启动时安装集内没有浏览器扩展，浏览器宿主已按官方 `extensions.webWorker: 'auto'`
				// info 口径关闭（构造期定型，无法中途补开）。此处显式上报而非静默丢弃：该扩展只在重载 IDE
				// info 后（启动判定重新看到它）才可运行。
				throw new Error('扩展只声明 browser 入口，需要浏览器扩展宿主；请重载 IDE 后重试');
			}
			await registerWorkerExtension(descriptor, hostManifest, deps);
			return;
		}
		await registerDiskExtension(descriptor, hostManifest);
		return;
	}
	// info Worker 宿主（extHostNode=0 兼容路径 / 非 Node 宿主模式）也统一走 Worker 注册
	await registerWorkerExtension(descriptor, hostManifest, deps);
}

/**
 * 清单是否为 web 类扩展（只声明 `browser` 入口、无 `main`）。
 *
 * 这类扩展的代码是浏览器 bundle（依赖 DOM / importScripts），只能在浏览器（Worker）宿主运行。
 */
function hasOnlyBrowserEntryPoint(manifest: Record<string, unknown>): boolean {
	if (manifest.main) {
		return false;
	}
	return typeof manifest.browser === 'string' && manifest.browser.length > 0;
}

/**
 * 取清单的 browser 入口点（剥离 `./` 段后的扩展内相对路径）。
 *
 * 清单常写作 `./dist/xxx.js`：`./` 段不改变位置，但会污染 `registerFileUrl` 的登记路径，
 * 与宿主按真实相对路径发起的资源请求对不上，故登记前统一剥离。
 */
function getBrowserEntryPoint(manifest: Record<string, unknown>): string | undefined {
	const entry = manifest.browser;
	if (typeof entry !== 'string' || !entry) {
		return undefined;
	}
	return stripDotSegments(entry);
}

/**
 * 在浏览器（Worker）宿主注册扩展：登记入口点文件地址，其余文件由按需 provider 解析。
 *
 * 与 Node 磁盘注册不同：Worker 宿主内无法读宿主文件系统，扩展代码与资源一律经
 * `extension-file://` 按需 provider 提供（与 VS Code web 宿主同口径）。
 */
async function registerWorkerExtension(
	descriptor: ExtInstalledDescriptor,
	hostManifest: Record<string, unknown>,
	deps: ExtHostBootstrapDeps
): Promise<void> {
	const { id, version } = descriptor;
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
		const entry = getBrowserEntryPoint(hostManifest);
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
		// info 内置扩展随应用分发（与 VS Code 的 extensions/ 目录同语义），供 `vscode.Extension.isBuiltin` 判定
		isBuiltin: descriptor.isBuiltin === true,
		identifier: { id },
		location: URI.file(installPath),
		targetPlatform: TargetPlatform.UNDEFINED,
		isValid: true,
		validations: [],
		preRelease: false,
	} as unknown as IExtension;
	// info 登记安装目录：磁盘扩展的语法 / 主题 / 语言配置资源地址为 file://，官方 provider 未命中时
	// info 由 extHostFileProvider 按需读取回落（须早于 deltaExtensions：注册即触发语法服务装载定义）
	registerDiskExtensionDir(id, installPath);
	await service.deltaExtensions([extension], []);
	registeredIds.add(id);
	registeredApis.set(id, {
		dispose: async () => {
			forgetDiskExtensionDir(id);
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
	initializeRun = null;
	initializedOk = false;
	initializeSettled = false;
	extensionServicePromise = null;
	nodeProcessHostOverride = null;
	desktopKindPickerInstalled = false;
	workerExtensionHostEnabled = true;
	workspaceBridgeActive = false;
	registeredIds.clear();
	registeredApis.clear();
	registeredFileDisposables.clear();
}

/** 供测试指定宿主模式（null 恢复按运行时判定；生产不调用） */
export function setNodeProcessHostForTest(enabled: boolean | null): void {
	nodeProcessHostOverride = enabled;
}
