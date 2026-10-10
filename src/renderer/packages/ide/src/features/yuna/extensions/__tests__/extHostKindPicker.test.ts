/**
 * 宿主类型分派测试：断言桌面语义（VS Code NodeExtensionHostKindPicker 口径）下的宿主选择结果。
 */
import {
	HOST_KIND_LOCAL_PROCESS,
	HOST_KIND_LOCAL_WEB_WORKER,
	HOST_KIND_REMOTE,
	createDesktopHostKindPicker,
	installDesktopHostKindPicker,
} from '../extHostKindPicker';
import type { DesktopExtHostKindPicker } from '../extHostKindPicker';

/** 构造扩展标识入参 */
function id(value: string): { value: string } {
	return { value };
}

describe('桌面语义宿主类型分派', () => {
	it('只声明 main（workspace 类型）的本地扩展进入本地进程宿主', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('a.a'), ['workspace'], true, false)).toBe(HOST_KIND_LOCAL_PROCESS);
	});

	it('只声明 browser（web 类型）的本地扩展进入 Web Worker 宿主（官方桌面语义）', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('b.b'), ['web'], true, false)).toBe(HOST_KIND_LOCAL_WEB_WORKER);
	});

	it('同时具备两种入口时按官方 pickRunningLocation 顺序语义：workspace 本地立即返回本地进程宿主', () => {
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

	it('无法运行（无入口点且不可远端执行）时返回 null', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('f.f'), [], true, false)).toBeNull();
		expect(picker.pickExtensionHostKind(id('f.f'), ['web'], false, false)).toBeNull();
		// info web 扩展无论本地/远端安装都可运行于 Worker 宿主
		expect(picker.pickExtensionHostKind(id('f2.f2'), ['web'], false, true)).toBe(HOST_KIND_LOCAL_WEB_WORKER);
	});

	it('web 与 workspace 组合按声明顺序生效：web 在前返回 Worker 宿主', () => {
		const picker = createDesktopHostKindPicker();

		expect(picker.pickExtensionHostKind(id('c2.c2'), ['web', 'workspace'], true, false)).toBe(
			HOST_KIND_LOCAL_WEB_WORKER
		);
	});

	it('显式指定的宿主类型优先于类型分派', () => {
		const picker = createDesktopHostKindPicker((extensionId) =>
			extensionId === 'g.g' ? HOST_KIND_REMOTE : undefined
		);

		// info 即使清单推导为 workspace 且本地安装（默认会判为本地进程宿主），强制值仍生效
		expect(picker.pickExtensionHostKind(id('g.g'), ['workspace'], true, false)).toBe(HOST_KIND_REMOTE);
		expect(picker.pickExtensionHostKind(id('h.h'), ['workspace'], true, false)).toBe(HOST_KIND_LOCAL_PROCESS);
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
		expect(installed.pickExtensionHostKind({ value: 'i.i' }, ['workspace'], true, false)).toBe(HOST_KIND_LOCAL_PROCESS);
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
