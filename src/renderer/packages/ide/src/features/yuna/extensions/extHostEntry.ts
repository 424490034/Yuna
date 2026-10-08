/**
 * extHostEntry — 扩展宿主引导（P2-5）。
 *
 * 路线 b2（Spike 结论 ③）：宿主运行在渲染进程内（`ExtensionHostKind.LocalProcess`），
 * 使用官方 `@codingame/monaco-vscode-api` 提供的服务编排，无需独立子进程。
 *
 * 时序约束（Spike 结论 ①）：`initialize()` 必须在**首个 editor 创建之前**且**只调用一次**，
 * 故由 IDE 入口在渲染 App 之前 await 本模块；重复调用被幂等守卫拦下。
 *
 * 依赖注入：安装列表 / 文件清单 / 清单读取 / 文件地址构造全部由调用方传入（生产走 nodeServer），
 * 便于单测与后续替换传输层。扩展文件内容**不在注册阶段读取**（宿主按需 fetch）。
 */
import 'vscode/localExtensionHost';
import { initialize } from '@codingame/monaco-vscode-api';
import { ExtensionHostKind, registerExtension } from '@codingame/monaco-vscode-api/extensions';
import type { RegisterLocalProcessExtensionResult } from '@codingame/monaco-vscode-api/extensions';
import type { IDisposable } from '@codingame/monaco-vscode-api/vscode/vs/base/common/lifecycle';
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
import { buildExtensionFileMappings } from './extHostFileMap';
import type { ExtFileMapping } from './extHostFileMap';

/** 已安装扩展的登记信息（由主进程注册表提供） */
export interface ExtInstalledDescriptor {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 版本号 */
	version: string;
	/** 是否启用（禁用时不注册到宿主） */
	enabled: boolean;
}

/** 引导依赖（生产实现走 nodeServer RPC） */
export interface ExtHostBootstrapDeps {
	/** 列出已安装扩展 */
	listInstalled(): Promise<ExtInstalledDescriptor[]>;
	/** 列出某扩展的全部文件（相对版本目录的 POSIX 路径） */
	listFiles(id: string): Promise<string[]>;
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
	/**
	 * 读取扩展规模（注册门禁；缺省不门禁）。
	 *
	 * 巨型扩展（如 321MB / 2 万文件）在 web 宿主下既加载不了，也会把主进程压到 OOM，
	 * 故注册前先测规模，超限者跳过（不注册、不计崩溃）。
	 */
	getExtensionFootprint?(id: string): Promise<{ files: number; bytes: number; overLimit: boolean }>;
}

/** 引导结果 */
export interface ExtHostBootstrapResult {
	/** 宿主是否可用 */
	available: boolean;
	/** 已注册扩展 id */
	registered: string[];
	/** 失败明细（id → 原因） */
	failures: Array<{ id: string; reason: string }>;
	/** 因规模超限被跳过注册的扩展 id（非失败，不作为崩溃计入） */
	skipped?: string[];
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
 * 批量注册时每个扩展都要读清单、读全部文件并同步调宿主 API，连续执行会长时间独占渲染线程
 * （实测同步 25 个真实扩展后 UI 完全无响应）。逐条注册后让出，UI 才能刷新进度、保持可交互。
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

/** 幂等守卫：initialize 只允许一次 */
let initializePromise: Promise<boolean> | null = null;

/** 已注册扩展（避免重复注册触发宿主重复装载） */
const registeredIds = new Set<string>();

/** 已注册扩展的宿主 API 句柄（激活事件触发时据此调用 getApi 完成激活） */
const registeredApis = new Map<string, RegisterLocalProcessExtensionResult>();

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
		await initialize(
			{
				...getConfigurationServiceOverride(),
				...getFilesServiceOverride(),
				...getLanguagesServiceOverride(),
				...getExtensionsServiceOverride(),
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
 * 列出扩展文件并为其构造宿主可加载 URL（懒加载：不读内容）。
 *
 * 只做一次目录遍历并给每个文件生成一个地址指针；宿主在真正加载扩展代码或资源时
 * 才经该地址按需 fetch（与 VS Code web 宿主同口径）。注册开销因此与扩展体积解耦，
 * 巨型扩展不再把首屏拖到分钟级，也不再让「逐文件读全文」的 RPC 洪峰压垮渲染线程。
 */
async function registerExtensionFiles(
	id: string,
	deps: ExtHostBootstrapDeps,
	version: string
): Promise<ExtFileMapping[]> {
	const files = await deps.listFiles(id);
	const mappings = buildExtensionFileMappings(id, files, version);
	for (const mapping of mappings) {
		const hostUrl = deps.createFileUrl?.(id, mapping.relative);
		if (hostUrl) {
			mapping.hostUrl = hostUrl;
		}
	}
	return mappings;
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

/** 注册单个扩展（清单 + 文件映射），返回是否成功 */
async function registerSingleExtension(
	descriptor: ExtInstalledDescriptor,
	deps: ExtHostBootstrapDeps
): Promise<void> {
	const { id, version } = descriptor;
	const [manifest, mappings] = await Promise.all([
		deps.readManifest(id),
		registerExtensionFiles(id, deps, version),
	]);
	assertHostManifest(id, manifest);
	// info 清单来自扩展 package.json（主进程已校验身份），此处按宿主契约断言最小结构，其余字段由宿主自行消费；
	// info 另需补齐 web 宿主认的入口点字段（browser），否则扩展代码不会被加载
	const api = registerExtension(
		withBrowserEntryPoint(manifest) as unknown as Parameters<typeof registerExtension>[0],
		ExtensionHostKind.LocalProcess
	);
	// info 逐个登记并归档句柄：注销时按句柄释放，保证「禁用后再启用」「卸载后重装」都能重新登记
	const fileDisposables: IDisposable[] = [];
	try {
		for (const mapping of mappings) {
			// info 优先用运行时提供的懒加载地址；非浏览器环境回落逻辑 URI
			fileDisposables.push(api.registerFileUrl(mapping.inner, mapping.hostUrl ?? mapping.uri));
		}
	} catch (error) {
		// info 登记中途失败时释放已登记项，避免留下半成品状态阻塞后续注册
		for (const disposable of fileDisposables) {
			disposable.dispose();
		}
		await api.dispose().catch(() => undefined);
		throw error;
	}
	registeredIds.add(id);
	registeredApis.set(id, api);
	registeredFileDisposables.set(id, fileDisposables);
}

/**
 * 显式激活已注册扩展（P2-3 触发链路）。
 *
 * b2 路线下扩展宿主与 IDE 自研编辑器各自管理文档模型，宿主不会自动感知 IDE 打开的语言文件，
 * 故由 IDE 侧事件（打开语言文件 / 执行命令 / 启动）驱动本函数完成激活。
 * 未注册（未安装、被禁用或注册失败）时返回 false，不抛错。
 */
export async function activateExtension(id: string): Promise<boolean> {
	const api = registeredApis.get(id);
	if (!api) {
		return false;
	}
	await api.getApi();
	return true;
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
	const pending = installed.filter((descriptor) => descriptor.enabled && !registeredIds.has(descriptor.id));
	const skipped: string[] = [];
	let done = 0;
	for (const descriptor of pending) {
		// info 注册门禁：规模超限的扩展直接跳过（不注册、不计崩溃），避免主进程 OOM 与宿主长时间卡顿
		let overLimit = false;
		if (deps.getExtensionFootprint) {
			const footprint = await deps.getExtensionFootprint(descriptor.id).catch(() => null);
			if (footprint?.overLimit) {
				overLimit = true;
				skipped.push(descriptor.id);
				log(
					`[ext-host] 跳过超大扩展（未加载）：${descriptor.id}（${footprint.files} 文件 / ${Math.round(footprint.bytes / 1048576)}MB）`
				);
			}
		}
		if (!overLimit) {
			try {
				await registerSingleExtension(descriptor, deps);
			} catch (error) {
				failures.push({ id: descriptor.id, reason: error instanceof Error ? error.message : String(error) });
			}
		}
		done += 1;
		deps.onRegisterProgress?.({ done, total: pending.length, id: descriptor.id });
		// info 逐条让出主线程：批量注册（尤其同步进来的真实扩展）不得独占渲染线程导致 UI 冻结
		await yieldToMainThread();
	}

	log(`[ext-host] 已注册扩展 ${registeredIds.size} 个，失败 ${failures.length} 个，跳过超大 ${skipped.length} 个`);
	return { available: true, registered: [...registeredIds], failures, skipped };
}

/** 供测试与重载场景复位内部状态（生产不调用） */
export function resetExtHostStateForTest(): void {
	initializePromise = null;
	registeredIds.clear();
	registeredApis.clear();
	registeredFileDisposables.clear();
}
