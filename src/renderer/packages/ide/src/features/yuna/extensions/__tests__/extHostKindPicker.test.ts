/**
 * 宿主类型分派测试：断言桌面语义（VS Code 桌面版 `NativeExtensionHostKindPicker` 口径）下的宿主选择结果。
 */
import {
	HOST_KIND_LOCAL_PROCESS,
	HOST_KIND_LOCAL_WEB_WORKER,
	HOST_KIND_REMOTE,
	HOST_PREFERENCE_NONE,
	HOST_PREFERENCE_REMOTE,
	applyDesktopPickerToPrototype,
	createDesktopHostKindPicker,
	installDesktopHostKindPicker,
	patchBrowserHostKindPicker,
	resetHostKindPickerPatchForTest,
} from '../../../../../../agent-chat/src/extensions/extHostKindPicker';
import type { DesktopExtHostKindPicker } from '../../../../../../agent-chat/src/extensions/extHostKindPicker';

/** 构造扩展标识入参 */
function id(value: string): { value: string } {
	return { value };
}

describe('桌面语义宿主类型分派', () => {
	it('只声明 main（workspace 类型）的本地扩展进入本地进程宿主', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('a.a'), ['workspace'], true, false)).toBe(HOST_KIND_LOCAL_PROCESS);
	});

	it('只声明 browser（web 类型）的本地扩展进入 Web Worker 宿主', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('b.b'), ['web'], true, false)).toBe(HOST_KIND_LOCAL_WEB_WORKER);
	});

	it('同时具备两种入口时按声明顺序语义：workspace 在前立即返回本地进程宿主', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('c.c'), ['workspace', 'web'], true, false)).toBe(HOST_KIND_LOCAL_PROCESS);
	});

	it('ui 类型的本地扩展进入本地进程宿主', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('d.d'), ['ui'], true, false)).toBe(HOST_KIND_LOCAL_PROCESS);
	});

	it('仅远端安装的 workspace 扩展进入远端宿主', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('e.e'), ['workspace'], false, true)).toBe(HOST_KIND_REMOTE);
	});

	it('无入口点的声明式扩展（清单推导 ui/workspace/web）本地安装进入本地进程宿主', () => {
		const picker = createDesktopHostKindPicker();

		// info 官方桌面版对这类扩展同样返回 LocalProcess：ui 分支优先命中，且不依赖浏览器扩展宿主
		expect(picker.pickExtensionHostKind(id('f.f'), ['ui', 'workspace', 'web'], true, false)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
	});

	it('无法运行（无候选运行位置）时返回 null', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('g.g'), [], true, false)).toBeNull();
		// info 官方语义：web 分支要求本地安装（远端安装的 web 扩展在本 IDE 无宿主承载）
		expect(picker.pickExtensionHostKind(id('g.g'), ['web'], false, false)).toBeNull();
		expect(picker.pickExtensionHostKind(id('g.g'), ['web'], false, true)).toBeNull();
	});

	it('web 与 workspace 组合按声明顺序生效：web 在前返回 Worker 宿主', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('h.h'), ['web', 'workspace'], true, false)).toBe(
			HOST_KIND_LOCAL_WEB_WORKER
		);
	});

	it('浏览器扩展宿主不存在时 web 分支不可达：声明式扩展回到本地进程宿主', () => {
		const picker = createDesktopHostKindPicker(undefined, { hasWebWorkerExtHost: false });

		// info 官方 hasWebWorkerExtHost 门控：宿主不存在时不把 web 类型派给一个不存在的运行位置
		expect(picker.pickExtensionHostKind(id('i.i'), ['ui', 'workspace', 'web'], true, false)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
		expect(picker.pickExtensionHostKind(id('i.i'), ['web'], true, false)).toBeNull();
	});

	it('运行位置偏好为远端时 ui 类型不作本地立即定案', () => {
		const picker = createDesktopHostKindPicker();

		// info 官方语义：偏好远端时本地候选先入列，最终仍取首个候选（本地进程宿主）
		expect(picker.pickExtensionHostKind(id('j.j'), ['ui'], true, false, HOST_PREFERENCE_REMOTE)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
		expect(picker.pickExtensionHostKind(id('j.j'), ['ui', 'workspace'], true, false, HOST_PREFERENCE_NONE)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
	});

	it('显式指定的宿主类型优先于类型分派', () => {
		const picker = createDesktopHostKindPicker((extensionId) =>
			extensionId === 'k.k' ? HOST_KIND_REMOTE : undefined
		);

		// info 即使清单推导为 workspace 且本地安装（默认会判为本地进程宿主），强制值仍生效
		expect(picker.pickExtensionHostKind(id('k.k'), ['workspace'], true, false)).toBe(HOST_KIND_REMOTE);
		expect(picker.pickExtensionHostKind(id('l.l'), ['workspace'], true, false)).toBe(HOST_KIND_LOCAL_PROCESS);
	});
});

describe('宿主选择器安装', () => {
	it('同时替换宿主服务与运行位置追踪器上的选择器（同一实例，避免两处语义分叉）', () => {
		const tracker: { _extensionHostKindPicker?: unknown } = {};
		const host: { _extensionHostKindPicker?: unknown; _runningLocations?: unknown } = {
			_extensionHostKindPicker: { pickExtensionHostKind: () => 0 },
			_runningLocations: tracker,
		};

		expect(installDesktopHostKindPicker(host)).toBe(true);
		expect(host._extensionHostKindPicker).toBe(tracker._extensionHostKindPicker);
		const installed = host._extensionHostKindPicker as DesktopExtHostKindPicker;
		expect(installed.pickExtensionHostKind({ value: 'm.m' }, ['workspace'], true, false)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
	});

	it('把宿主开关透传给选择器（服务与追踪器上的实例同源）', () => {
		const tracker: { _extensionHostKindPicker?: unknown } = {};
		const host: { _extensionHostKindPicker?: unknown; _runningLocations?: unknown } = { _runningLocations: tracker };

		expect(installDesktopHostKindPicker(host, undefined, { hasWebWorkerExtHost: false })).toBe(true);
		const installed = host._extensionHostKindPicker as DesktopExtHostKindPicker;
		expect(installed.pickExtensionHostKind({ value: 'n.n' }, ['ui', 'workspace', 'web'], true, false)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
	});

	it('追踪器缺失时不做任何替换并返回 false（调用方据此回退兼容路径）', () => {
		const original = { pickExtensionHostKind: () => 0 };
		const host: { _extensionHostKindPicker?: unknown } = { _extensionHostKindPicker: original };

		expect(installDesktopHostKindPicker(host)).toBe(false);
		expect(host._extensionHostKindPicker).toBe(original);
	});

	it('宿主不是对象时返回 false 且不抛错', () => {
		expect(installDesktopHostKindPicker(undefined)).toBe(false);
		expect(installDesktopHostKindPicker(null)).toBe(false);
		expect(installDesktopHostKindPicker('not-an-object')).toBe(false);
	});
});

describe('宿主选择器语义前移（服务构造前改写原型）', () => {
	/** 替身原型形态：改写前返回标记值，改写后由桌面语义实现填充（故返回值类型保持宽松） */
	type FakePickerPrototype = Record<string, unknown> & {
		pickExtensionHostKind(
			extensionId: { value: string },
			extensionKinds: string[],
			isInstalledLocally: boolean,
			isInstalledRemotely: boolean,
			preference?: number
		): unknown;
	};

	/** 构造官方浏览器版选择器模块替身：原型方法返回绝不可能与桌面判定混淆的值 */
	function createFakePickerModule(): { module: unknown; prototype: FakePickerPrototype } {
		const prototype: FakePickerPrototype = { pickExtensionHostKind: () => 'browser-semantics' };
		return { module: { BrowserExtensionHostKindPicker: { prototype } }, prototype };
	}

	beforeEach(() => {
		// info 幂等守卫是模块级状态：逐用例复位，避免前一个用例的改写影响后续断言
		resetHostKindPickerPatchForTest();
	});

	it('改写后父类原型方法即为桌面语义（构造出的实例无需再替换字段）', async () => {
		const { module, prototype } = createFakePickerModule();

		expect(await patchBrowserHostKindPicker(undefined, {}, async () => module)).toBe(true);
		// info 官方浏览器版对「本地安装且只声明 main」判定为 null（会被静默丢弃），桌面语义判为本地进程宿主
		expect(prototype.pickExtensionHostKind({ value: 'x.x' }, ['workspace'], true, false, 0)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
		expect(prototype.pickExtensionHostKind({ value: 'x.x' }, ['ui', 'workspace', 'web'], true, false, 0)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
	});

	it('改写幂等：已改写时不再加载模块', async () => {
		const { module } = createFakePickerModule();
		const loadModule = jest.fn(async () => module);

		expect(await patchBrowserHostKindPicker(undefined, {}, loadModule)).toBe(true);
		expect(await patchBrowserHostKindPicker(undefined, {}, loadModule)).toBe(true);
		expect(loadModule).toHaveBeenCalledTimes(1);
	});

	it('模块加载失败返回 false（调用方回退实例替换）', async () => {
		expect(
			await patchBrowserHostKindPicker(undefined, {}, async () => {
				throw new Error('模块不可解析');
			})
		).toBe(false);
	});

	it('模块缺少选择器类 / 原型 / 原型方法时返回 false', async () => {
		expect(await patchBrowserHostKindPicker(undefined, {}, async () => ({}))).toBe(false);
		expect(await patchBrowserHostKindPicker(undefined, {}, async () => ({ BrowserExtensionHostKindPicker: {} }))).toBe(
			false
		);
		expect(await patchBrowserHostKindPicker(undefined, {}, async () => ({ BrowserExtensionHostKindPicker: { prototype: {} } }))).toBe(
			false
		);
	});

	it('把宿主开关与强制宿主覆盖一并透传给改写后的原型方法', async () => {
		const { module, prototype } = createFakePickerModule();

		expect(
			await patchBrowserHostKindPicker(
				(value) => (value === 'forced.x' ? HOST_KIND_REMOTE : undefined),
				{ hasWebWorkerExtHost: false },
				async () => module
			)
		).toBe(true);
		expect(prototype.pickExtensionHostKind({ value: 'forced.x' }, ['workspace'], true, false, 0)).toBe(
			HOST_KIND_REMOTE
		);
		// info 浏览器宿主不存在时 web 分支不可达：声明式扩展回到本地进程宿主
		expect(prototype.pickExtensionHostKind({ value: 'other.y' }, ['ui', 'workspace', 'web'], true, false, 0)).toBe(
			HOST_KIND_LOCAL_PROCESS
		);
		expect(prototype.pickExtensionHostKind({ value: 'other.y' }, ['web'], true, false, 0)).toBeNull();
	});

	it('原型不可用时 applyDesktopPickerToPrototype 返回 false', () => {
		expect(applyDesktopPickerToPrototype(undefined)).toBe(false);
		expect(applyDesktopPickerToPrototype({})).toBe(false);
		expect(applyDesktopPickerToPrototype({ pickExtensionHostKind: 'not-a-function' })).toBe(false);
	});
});
