/**
 * extHostKindPicker — 扩展宿主类型分派（桌面语义）。
 *
 * 官方 `@codingame/monaco-vscode-extensions-service-override` 内置的是**浏览器版**选择器
 * （`LocalBrowserExtensionHostKindPicker` → `BrowserExtensionHostKindPicker.pickRunningLocation`），
 * 其语义只覆盖纯 web 场景：`ui` / `workspace` 且仅本地安装的判定结果为 `null`
 * （被判为不可运行而静默丢弃），且只要类型里含 `web` 就判为浏览器（Worker）宿主。
 *
 * 本模块按**桌面版**的同一套判定重写该选择器，判定分支与官方
 * `NativeExtensionHostKindPicker.pickExtensionHostKind` 逐条对应：
 * - `ui` 且本地安装 → 本地进程宿主（UI 扩展在桌面版同样运行于本地扩展宿主）
 * - `workspace` 且仅远端安装 → 远端宿主
 * - `workspace` 且无远端扩展宿主 → 本地进程宿主（桌面版没有远端时 workspace 扩展在本地跑）
 * - `web` 且本地安装**且存在浏览器扩展宿主** → 浏览器（Worker）宿主；不存在该宿主时该分支不生效，
 *   上层按 `workspace` 分支落到本地进程宿主（与官方 `hasWebWorkerExtHost` 门控一致）
 * - 以上均未命中 → `null`（注册闸门据此判定该扩展不可运行）
 *
 * 关键差异点：官方桌面版把「web 类型」与「是否存在浏览器扩展宿主」两件事分开判定
 * （`hasWebWorkerExtHost`），只有浏览器扩展宿主真的存在时才把 web 扩展派给它。
 * 本仓库关闭浏览器扩展宿主时（无浏览器扩展的常见情形），声明式内置扩展因此回到本地进程宿主，
 * 不再平白拉起一个 iframe + worker 扩展宿主。
 *
 * 这样「只声明 main 的桌面扩展」不再需要伪造 manifest 的 `browser` 字段即可进入本地进程宿主，
 * 扩展类型判定也不再被伪造入口点污染。
 *
 * 宿主类型数值固定为：1 = 本地进程宿主、2 = 本地浏览器宿主、3 = 远端宿主。
 */

/** 本地进程宿主（Node 侧扩展宿主；本仓库已替换为独立 Node 子进程） */
export const HOST_KIND_LOCAL_PROCESS = 1;

/** 本地浏览器宿主（Web Worker 扩展宿主；web 类扩展与声明式内置扩展的官方运行位置） */
export const HOST_KIND_LOCAL_WEB_WORKER = 2;

/** 远端宿主 */
export const HOST_KIND_REMOTE = 3;

/** 运行位置无偏好（官方 `ExtensionRunningPreference.None`） */
export const HOST_PREFERENCE_NONE = 0;

/** 运行位置偏好本地（官方 `ExtensionRunningPreference.Local`） */
export const HOST_PREFERENCE_LOCAL = 1;

/** 运行位置偏好远端（官方 `ExtensionRunningPreference.Remote`） */
export const HOST_PREFERENCE_REMOTE = 2;

/** 官方清单推导出的扩展类型（与 manifest 的 `extensionKind` / 入口点推导结果一致） */
type ExtensionKindName = 'ui' | 'workspace' | 'web';

/**
 * 强制宿主类型查询（官方 `registerExtension` 显式指定宿主时登记的覆盖值）。
 *
 * Web Worker 宿主路径依赖它把入口点为 `browser` 的扩展固定到浏览器宿主；
 * 未注册该覆盖时返回 `undefined`，此时按清单推导的扩展类型分派。
 */
export type ForcedHostKindLookup = (extensionId: string) => unknown;

/**
 * 选择器环境开关（官方 `NativeExtensionHostKindPicker` 的构造入参）。
 *
 * 两个开关决定「某些分支是否可达」，必须与实际装配的宿主一致，否则选择器会给出
 * 一个不存在的宿主：闸门放行、分配阶段无人承载（既不报错也不生效）。
 */
export interface DesktopHostKindPickerOptions {
	/** 是否存在远端扩展宿主（本 IDE 不接远端，缺省 false） */
	hasRemoteExtHost?: boolean;
	/** 是否存在浏览器（Worker）扩展宿主（缺省 true；关闭时 `web` 分支不生效） */
	hasWebWorkerExtHost?: boolean;
}

/** 持有宿主类型选择器的对象（官方实现中该字段为可写实例字段） */
interface ExtHostKindPickerHolder {
	/** 扩展宿主类型选择器 */
	_extensionHostKindPicker?: unknown;
}

/**
 * 承接选择器的宿主字段。
 *
 * 官方 `AbstractExtensionService` 把同一个选择器放在**两处**：服务自身（注册闸门 `_canAddExtension` 直接读）
 * 与运行位置追踪器（构造时捕获，负责把扩展分配进具体宿主）。两处必须同时替换，否则会出现
 * 「闸门放行、分配阶段按旧选择器判为不可运行（null）→ 扩展既不报错也不生效」。
 */
export interface ExtHostKindPickerHost extends ExtHostKindPickerHolder {
	/** 运行位置追踪器（其内部另持有同一选择器） */
	_runningLocations?: unknown;
}

/** 选择器入参：扩展标识（官方传 `ExtensionIdentifier`，取值走 `value`） */
interface ExtHostKindPickerExtensionId {
	/** 扩展 id 文本 */
	value: string;
}

/** 选择器实例形态（与官方 `IExtensionHostKindPicker` 结构兼容） */
export interface DesktopExtHostKindPicker {
	/** 按扩展类型与安装位置选出宿主类型；无法运行返回 null */
	pickExtensionHostKind(
		extensionId: ExtHostKindPickerExtensionId,
		extensionKinds: ExtensionKindName[],
		isInstalledLocally: boolean,
		isInstalledRemotely: boolean,
		preference?: number
	): number | null;
}

/**
 * 创建桌面语义的宿主类型选择器。
 *
 * `getForcedHostKind` 缺省时忽略强制覆盖（保持按类型分派）。
 */
export function createDesktopHostKindPicker(
	getForcedHostKind?: ForcedHostKindLookup,
	options: DesktopHostKindPickerOptions = {}
): DesktopExtHostKindPicker {
	// info 两个开关在构造期定型（与官方一致）：分支可达性不随后续装配变化
	const hasRemoteExtHost = options.hasRemoteExtHost === true;
	const hasWebWorkerExtHost = options.hasWebWorkerExtHost !== false;
	return {
		pickExtensionHostKind(
			extensionId,
			extensionKinds,
			isInstalledLocally,
			isInstalledRemotely,
			preference = HOST_PREFERENCE_NONE
		) {
			// info 显式指定的宿主类型优先：官方 registerExtension 用它把浏览器扩展钉在 Web Worker 宿主
			const forced = typeof getForcedHostKind === 'function' ? getForcedHostKind(extensionId.value) : undefined;
			if (typeof forced === 'number') {
				return forced;
			}
			const candidates: number[] = [];
			for (const kind of extensionKinds) {
				if (kind === 'ui' && isInstalledLocally) {
					// info 官方语义：ui 扩展优先本地，无偏好或偏好本地时立即定案
					if (preference === HOST_PREFERENCE_NONE || preference === HOST_PREFERENCE_LOCAL) {
						return HOST_KIND_LOCAL_PROCESS;
					}
					candidates.push(HOST_KIND_LOCAL_PROCESS);
				}
				if (kind === 'workspace' && isInstalledRemotely) {
					// info 官方语义：workspace 扩展优先远端，无偏好或偏好远端时立即定案
					if (preference === HOST_PREFERENCE_NONE || preference === HOST_PREFERENCE_REMOTE) {
						return HOST_KIND_REMOTE;
					}
					candidates.push(HOST_KIND_REMOTE);
				}
				if (kind === 'workspace' && !hasRemoteExtHost) {
					// info 官方语义：无远端扩展宿主时 workspace 扩展在本地跑（桌面单机场景即此分支）
					if (preference === HOST_PREFERENCE_NONE || preference === HOST_PREFERENCE_LOCAL) {
						return HOST_KIND_LOCAL_PROCESS;
					}
					candidates.push(HOST_KIND_LOCAL_PROCESS);
				}
				if (kind === 'web' && isInstalledLocally && hasWebWorkerExtHost) {
					// info 官方语义：只有浏览器（Worker）扩展宿主存在时 web 扩展才派给它；
					// info 宿主不存在时该分支不生效，由上层 workspace 分支落到本地进程宿主
					if (preference === HOST_PREFERENCE_NONE || preference === HOST_PREFERENCE_LOCAL) {
						return HOST_KIND_LOCAL_WEB_WORKER;
					}
					candidates.push(HOST_KIND_LOCAL_WEB_WORKER);
				}
			}
			// info 官方语义：按声明顺序取首个候选；无候选即判为不可运行（注册闸门据此丢弃）
			return candidates.length > 0 ? candidates[0]! : null;
		},
	};
}

/** 官方浏览器版选择器模块中可供改写的形态 */
export interface BrowserHostKindPickerModule {
	/** 官方浏览器版宿主类型选择器（其原型持有运行位置判定方法） */
	BrowserExtensionHostKindPicker?: { prototype?: Record<string, unknown> };
}

/** 选择器模块加载器（缺省动态导入；测试可注入替身，避免加载 ESM 原文） */
export type HostKindPickerModuleLoader = () => Promise<unknown>;

/** 原型改写幂等守卫：同一页面只改写一次 */
let pickerPrototypePatched = false;

/**
 * 读取官方浏览器版选择器模块（本模块唯一的动态导入：模块为 ESM 原文，不能顶层静态导入）。
 *
 * 路径必须写成**字符串字面量**：变量形式的动态导入无法被构建器静态分析，裸包名会被原样保留，
 * 浏览器侧无从解析（实测表现为改写静默落空、退化为实例替换）。
 *
 * 该包的导出映射把 `./vscode/*` 指向 `./vscode/src/*.js`，故按映射后的位置书写（不带 `.js`）。
 * 该模块导出的 `BrowserExtensionHostKindPicker` 是官方 override 里
 * `LocalBrowserExtensionHostKindPicker` 的唯一父类，其 `pickExtensionHostKind` 即「浏览器版运行位置判定」
 * 的全部实现；改写该原型方法即可让任何时刻构造出的选择器实例都具备桌面语义。
 */
async function loadBrowserHostKindPickerModule(): Promise<unknown> {
	return await import(
		'@codingame/monaco-vscode-extensions-service-override/vscode/vs/workbench/services/extensions/browser/extensionService'
	);
}

/**
 * 把桌面语义写入指定原型上的 `pickExtensionHostKind`。
 *
 * 原型缺失或方法不存在时返回 false（调用方据此回退实例替换）。
 */
export function applyDesktopPickerToPrototype(
	prototype: Record<string, unknown> | undefined,
	options: DesktopHostKindPickerOptions = {},
	getForcedHostKind?: ForcedHostKindLookup
): boolean {
	if (!prototype || typeof prototype.pickExtensionHostKind !== 'function') {
		return false;
	}
	prototype.pickExtensionHostKind = createDesktopHostKindPicker(getForcedHostKind, options).pickExtensionHostKind;
	return true;
}

/**
 * 在扩展服务**构造之前**把官方浏览器版选择器的判定语义换成桌面版。
 *
 * 这是「桌面语义早于任何运行位置分配」的可靠落点：官方 override 的选择器是在
 * `IExtensionService` 构造里 `new` 出来的（不经依赖注入），而首次运行位置分配紧随生命周期就绪
 * （就绪在服务初始化期间即可能到达）。等取到服务实例再替换选择器字段，首批扩展（内置扩展）的运行位置
 * 早已分配并被运行位置追踪器缓存、不再重算——这些扩展若只声明 `main`，官方浏览器版判定为「不可运行」
 * 而拿不到运行位置，且不会有任何报错。
 *
 * 改写点在官方 `LocalBrowserExtensionHostKindPicker` 的父类方法处：外层仍保留官方的强制宿主类型覆盖
 * 与可用宿主收敛逻辑，只把「运行位置判定」换成桌面语义，故不会破坏既有的宿主门控。
 *
 * 模块不可解析（如测试环境 / 预打包缺失）或原型缺失时返回 false，调用方回退实例替换。
 */
export async function patchBrowserHostKindPicker(
	getForcedHostKind?: ForcedHostKindLookup,
	options: DesktopHostKindPickerOptions = {},
	loadModule: HostKindPickerModuleLoader = loadBrowserHostKindPickerModule
): Promise<boolean> {
	if (pickerPrototypePatched) {
		return true;
	}
	let module: unknown = null;
	try {
		module = await loadModule();
	} catch {
		// info 模块加载失败不视为错误：调用方存在实例替换回退路径
		return false;
	}
	const prototype = (module as BrowserHostKindPickerModule | null)?.BrowserExtensionHostKindPicker?.prototype;
	if (!applyDesktopPickerToPrototype(prototype, options, getForcedHostKind)) {
		return false;
	}
	pickerPrototypePatched = true;
	return true;
}

/** 复位原型改写守卫（供测试用例隔离；生产不调用） */
export function resetHostKindPickerPatchForTest(): void {
	pickerPrototypePatched = false;
}

/**
 * 把宿主服务上的选择器替换为桌面语义实现。
 *
 * 回退路径：主路径（`patchBrowserHostKindPicker`）不可用时使用。替换对后续注册与分配生效，
 * 但**无法修正替换前已缓存的运行位置**，故调用方仍需保证宿主开关与实际装配一致。
 */
export function installDesktopHostKindPicker(
	host: unknown,
	getForcedHostKind?: ForcedHostKindLookup,
	options: DesktopHostKindPickerOptions = {}
): boolean {
	if (!host || typeof host !== 'object') {
		return false;
	}
	const target = host as ExtHostKindPickerHost;
	const tracker = target._runningLocations;
	// info 两处必须一并替换（见 ExtHostKindPickerHost 说明）；追踪器缺失时不做任何替换并返回 false，
	// info 由调用方回退到兼容路径，避免出现「闸门与分配用不同选择器」的半成品状态
	if (!tracker || typeof tracker !== 'object') {
		return false;
	}
	const picker = createDesktopHostKindPicker(getForcedHostKind, options);
	(tracker as ExtHostKindPickerHolder)._extensionHostKindPicker = picker;
	target._extensionHostKindPicker = picker;
	return true;
}
