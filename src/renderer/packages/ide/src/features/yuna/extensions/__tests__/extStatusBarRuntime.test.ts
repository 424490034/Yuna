import { mountExtensionStatusBar } from '../extStatusBarRuntime';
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

describe('mountExtensionStatusBar', () => {
	it('部件未创建时补一次 create 并返回 true', async () => {
		const part = createPartStub();
		getServiceMock.mockResolvedValue({ getPart: () => part });
		const container = document.createElement('div');

		await expect(mountExtensionStatusBar(container)).resolves.toBe(true);
		expect(part.createCalls).toEqual([[container, {}]]);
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
