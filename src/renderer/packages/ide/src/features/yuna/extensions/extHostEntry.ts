/**
 * extHostEntry — 扩展宿主引导（P2-5）。
 *
 * 路线 b2（Spike 结论 ③）：宿主运行在渲染进程内（`ExtensionHostKind.LocalProcess`），
 * 使用官方 `@codingame/monaco-vscode-api` 提供的服务编排，无需独立子进程。
 *
 * 时序约束（Spike 结论 ①）：`initialize()` 必须在**首个 editor 创建之前**且**只调用一次**，
 * 故由 IDE 入口在渲染 App 之前 await 本模块；重复调用被幂等守卫拦下。
 *
 * 依赖注入：安装列表 / 文件清单 / 文件内容 / 清单读取全部由调用方传入（生产走 nodeServer RPC），
 * 便于单测与后续替换传输层。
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

/** 扩展内单个文件的内容（utf8 原文或 base64 字节） */
export interface ExtFileContent {
	/** 文件内容（utf8 原文；base64 时为其编码文本） */
	content: string;
	/** 编码方式 */
	encoding: 'utf8' | 'base64';
}

/** 引导依赖（生产实现走 nodeServer RPC） */
export interface ExtHostBootstrapDeps {
	/** 列出已安装扩展 */
	listInstalled(): Promise<ExtInstalledDescriptor[]>;
	/** 列出某扩展的全部文件（相对版本目录的 POSIX 路径） */
	listFiles(id: string): Promise<string[]>;
	/** 读取某扩展内单个文件内容（utf8 原文或 base64） */
	readFile(id: string, relativePath: string): Promise<ExtFileContent>;
	/** 读取某扩展清单（package.json 解析结果） */
	readManifest(id: string): Promise<Record<string, unknown>>;
	/** 把虚拟文件注册进宿主文件系统（生产走 files-service 的内存文件系统） */
	registerFileSystem(id: string, mappings: ExtFileMapping[], contents: Map<string, string>): void;
	/**
	 * 由文件内容构造宿主可加载 URL（缺省不提供，回落逻辑 URI）。
	 * 官方 `registerFileUrl` 会据此 fetch / import 扩展代码，故必须是浏览器可加载的地址。
	 */
	createFileUrl?(relative: string, file: ExtFileContent): string | undefined;
	/** 释放 `createFileUrl` 产生的 URL（注销扩展时调用，缺省不处理） */
	revokeFileUrl?(url: string): void;
	/** 扩展总开关（缺省视为开启；返回 false 时不注册任何扩展） */
	isHostEnabled?(): Promise<boolean>;
	/** 已保存的扩展配置（vscode 用户配置 JSON 文本，服务就绪前写入；缺省不初始化） */
	readUserConfiguration?(): Promise<string>;
	/** 扩展宿主的 workbench 容器（官方状态栏等部件的挂载点；缺省用 document.body） */
	getWorkbenchContainer?(): HTMLElement | undefined;
	/** 日志（缺省 console） */
	log?(message: string): void;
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
 * 已为扩展创建的宿主可加载 URL（按扩展 id 归档）。
 *
 * 生产为 `blob:` URL：不释放会随每次安装/卸载累积占用内存，故与文件登记句柄一同在注销时释放。
 */
const registeredHostUrls = new Map<string, string[]>();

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

/** 扩展文件登记结果 */
interface RegisteredExtensionFiles {
	/** 文件映射（已带上宿主可加载 URL） */
	mappings: ExtFileMapping[];
	/** 本次创建的宿主可加载 URL（注销时释放） */
	hostUrls: string[];
}

/**
 * 把扩展内全部文件内容读入并登记到宿主文件系统，返回文件映射与可加载 URL。
 *
 * `mapping.hostUrl` 由运行时按文件内容生成（生产为 blob URL）：官方 `registerFileUrl` 会把它
 * 登记为静态浏览器地址并据此 fetch / import 扩展代码，自定义 scheme 浏览器无法加载。
 */
async function registerExtensionFiles(
	id: string,
	deps: ExtHostBootstrapDeps,
	version: string
): Promise<RegisteredExtensionFiles> {
	const files = await deps.listFiles(id);
	const mappings = buildExtensionFileMappings(id, files, version);
	const contents = new Map<string, string>();
	const hostUrls: string[] = [];
	for (const mapping of mappings) {
		const file = await deps.readFile(id, mapping.relative);
		// info 二进制以 data URL 形式登记，文本原样登记（宿主按 UTF-8 解析脚本与清单）
		contents.set(
			mapping.relative,
			file.encoding === 'base64' ? `data:application/octet-stream;base64,${file.content}` : file.content
		);
		const hostUrl = deps.createFileUrl?.(mapping.relative, file);
		if (hostUrl) {
			mapping.hostUrl = hostUrl;
			hostUrls.push(hostUrl);
		}
	}
	deps.registerFileSystem(id, mappings, contents);
	return { mappings, hostUrls };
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
	const [manifest, files] = await Promise.all([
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
		for (const mapping of files.mappings) {
			// info 优先用运行时提供的可加载 URL（blob）；非浏览器环境回落逻辑 URI
			fileDisposables.push(api.registerFileUrl(mapping.inner, mapping.hostUrl ?? mapping.uri));
		}
	} catch (error) {
		// info 登记中途失败时释放已登记项与已创建的 URL，避免留下半成品状态阻塞后续注册
		for (const disposable of fileDisposables) {
			disposable.dispose();
		}
		releaseHostUrls(deps, files.hostUrls);
		await api.dispose().catch(() => undefined);
		throw error;
	}
	registeredIds.add(id);
	registeredApis.set(id, api);
	registeredFileDisposables.set(id, fileDisposables);
	registeredHostUrls.set(id, files.hostUrls);
}

/** 释放一批宿主可加载 URL（缺省不处理；单个失败不影响其余） */
function releaseHostUrls(deps: ExtHostBootstrapDeps, urls: readonly string[]): void {
	if (!deps.revokeFileUrl) {
		return;
	}
	for (const url of urls) {
		try {
			deps.revokeFileUrl(url);
		} catch (error) {
			console.warn('[ext-host] 扩展文件 URL 释放失败:', error);
		}
	}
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
export async function unregisterExtensionFromHost(
	id: string,
	deps?: ExtHostBootstrapDeps
): Promise<boolean> {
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
	// info 释放宿主可加载 URL（生产为 blob），避免随安装/卸载反复累积占用内存
	const hostUrls = registeredHostUrls.get(id) ?? [];
	registeredHostUrls.delete(id);
	if (deps) {
		releaseHostUrls(deps, hostUrls);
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

	for (const descriptor of installed) {
		if (!descriptor.enabled || registeredIds.has(descriptor.id)) {
			continue;
		}
		try {
			await registerSingleExtension(descriptor, deps);
		} catch (error) {
			failures.push({ id: descriptor.id, reason: error instanceof Error ? error.message : String(error) });
		}
	}

	log(`[ext-host] 已注册扩展 ${registeredIds.size} 个，失败 ${failures.length} 个`);
	return { available: true, registered: [...registeredIds], failures };
}

/** 供测试与重载场景复位内部状态（生产不调用） */
export function resetExtHostStateForTest(): void {
	initializePromise = null;
	registeredIds.clear();
	registeredApis.clear();
	registeredFileDisposables.clear();
	registeredHostUrls.clear();
}
