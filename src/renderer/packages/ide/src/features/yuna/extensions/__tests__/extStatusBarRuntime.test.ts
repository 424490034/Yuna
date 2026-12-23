import { ensureStatusBarPartElement, mountExtensionStatusBar } from '../../../../../../agent-chat/src/extensions/extStatusBarRuntime';
import { getService } from '@codingame/monaco-vscode-api';

jest.mock('@codingame/monaco-vscode-api', () => ({ getService: jest.fn() }));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/workbench/services/statusbar/browser/statusbar.service', () => ({
	IStatusbarService: { toString: () => 'statusbarService' },
}));

/** 状态栏部件替身（运行时为 Part 子类，带 create / getContainer） */
interface PartStub {
	/** 已挂载容器（未 create 时为 undefined） */
	container: HTMLElement | undefined;
	/** 记录 create 调用入参 */
	createCalls: Array<[HTMLElement, object]>;
	getContainer(): HTMLElement | undefined;
	create(parent: HTMLElement, options: object): void;
}

/** 构造状态栏部件替身 */
function createPartStub(): PartStub {
	const stub: PartStub = {
		container: undefined,
		createCalls: [],
		getContainer: () => stub.container,
		create: (parent, options) => {
			stub.createCalls.push([parent, options]);
			stub.container = parent;
		},
	};
	return stub;
}

const getServiceMock = getService as unknown as jest.Mock;

beforeEach(() => {
	getServiceMock.mockReset();
});

describe('ensureStatusBarPartElement', () => {
	it('容器内无外壳时创建 .part.statusbar 直接子元素', () => {
		const container = document.createElement('div');
		const partElement = ensureStatusBarPartElement(container);

		// info 官方状态栏 CSS（`.monaco-workbench .part.statusbar > .left-items`）要求外壳带该类名
		expect(partElement.classList.contains('part')).toBe(true);
		expect(partElement.classList.contains('statusbar')).toBe(true);
		expect(partElement.parentElement).toBe(container);
		expect(partElement.getAttribute('role')).toBe('status');
	});

	it('已有外壳时复用同一元素（幂等，不重复插入 DOM）', () => {
		const container = document.createElement('div');
		const first = ensureStatusBarPartElement(container);
		const second = ensureStatusBarPartElement(container);

		expect(second).toBe(first);
		expect(container.querySelectorAll('.part.statusbar')).toHaveLength(1);
	});
});

describe('mountExtensionStatusBar', () => {
	it('部件未创建时补一次 create，且 create 落在 .part.statusbar 外壳上并返回 true', async () => {
		const part = createPartStub();
		getServiceMock.mockResolvedValue({ getPart: () => part });
		const container = document.createElement('div');

		await expect(mountExtensionStatusBar(container)).resolves.toBe(true);
		expect(part.createCalls).toHaveLength(1);
		const [parent, options] = part.createCalls[0];
		// info 消费者视角：条目容器由官方部件挂到传入父元素上，父元素必须是带官方类名的外壳
		// info （否则官方状态栏 CSS 不命中、条目纵向堆叠并被 22px 高度裁切）
		expect(parent.classList.contains('part')).toBe(true);
		expect(parent.classList.contains('statusbar')).toBe(true);
		expect(parent.parentElement).toBe(container);
		expect(options).toEqual({});
	});

	it('部件已创建时不重复 create（避免重建 DOM 与重复绑定事件）', async () => {
		const part = createPartStub();
		part.container = document.createElement('div');
		getServiceMock.mockResolvedValue({ getPart: () => part });

		await expect(mountExtensionStatusBar(document.createElement('div'))).resolves.toBe(true);
		expect(part.createCalls).toEqual([]);
	});

	it('取不到可创建部件时返回 false 且不抛错', async () => {
		getServiceMock.mockResolvedValue({ getPart: () => undefined });
		await expect(mountExtensionStatusBar(document.createElement('div'))).resolves.toBe(false);

		// info 官方接口形态（只有条目容器能力、无 create）同样不可挂载
		getServiceMock.mockResolvedValue({ getPart: () => ({ addEntry: () => undefined }) });
		await expect(mountExtensionStatusBar(document.createElement('div'))).resolves.toBe(false);
	});

	it('服务获取失败时返回 false（状态栏缺失不影响 IDE 可用性）', async () => {
		getServiceMock.mockRejectedValue(new Error('services not initialized'));
		await expect(mountExtensionStatusBar(document.createElement('div'))).resolves.toBe(false);
	});
});
