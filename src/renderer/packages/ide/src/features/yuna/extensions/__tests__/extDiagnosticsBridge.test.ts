/**
 * 诊断桥测试：断言补链编排本身——官方面齐全时注册 UriIdentityService、
 * 注册面缺失（mock 环境口径）或注册抛错时降级不抛、已装配后幂等不重复注册。
 */
import {
	installExtDiagnosticsBridge,
	isExtDiagnosticsBridgeInstalled,
	resetExtDiagnosticsBridgeForTest,
} from '../../../../../../agent-chat/src/extensions/extDiagnosticsBridge';

/** registerSingleton 调用记录（消费者视角：注册动作是桥生效的唯一可观测面） */
const mockRegisterCalls: Array<{ id: unknown; impl: unknown; type: unknown }> = [];
/** 可变官方面类型（各字段可按用例置空，模拟导出缺失） */
interface BridgeApiShape {
	registerSingleton?: (id: unknown, impl: unknown, type: unknown) => void;
	InstantiationType?: { Delayed: number };
	IUriIdentityService?: object;
	UriIdentityService?: object;
}
/** 可变官方面：各用例按需改写装配面（缺导出 / 注册抛错） */
const mockApiShape: { shape: BridgeApiShape } = { shape: {} };

/** 构造完整官方面（服务标识 / 实现 / 注册函数齐全） */
function fullApiShape(): BridgeApiShape {
	return {
		registerSingleton: (id: unknown, impl: unknown, type: unknown) => {
			mockRegisterCalls.push({ id, impl, type });
		},
		InstantiationType: { Delayed: 1 },
		IUriIdentityService: { toString: () => 'IUriIdentityService' },
		UriIdentityService: class UriIdentityServiceMock {},
	};
}

jest.mock('@codingame/monaco-vscode-api', () => ({
	get registerSingleton() {
		return mockApiShape.shape.registerSingleton;
	},
	get InstantiationType() {
		return mockApiShape.shape.InstantiationType;
	},
	get IUriIdentityService() {
		return mockApiShape.shape.IUriIdentityService;
	},
	get UriIdentityService() {
		return mockApiShape.shape.UriIdentityService;
	},
}));

describe('installExtDiagnosticsBridge（扩展诊断桥补链）', () => {
	beforeEach(() => {
		resetExtDiagnosticsBridgeForTest();
		mockRegisterCalls.length = 0;
		mockApiShape.shape = fullApiShape();
	});

	it('官方面齐全时注册 UriIdentityService（Delayed），且幂等不重复注册', async () => {
		await expect(installExtDiagnosticsBridge()).resolves.toBe(true);
		expect(mockRegisterCalls).toEqual([
			{
				id: mockApiShape.shape.IUriIdentityService,
				impl: mockApiShape.shape.UriIdentityService,
				type: mockApiShape.shape.InstantiationType?.Delayed,
			},
		]);
		// info 桥已装配时二次调用直接复用，不再触发注册动作
		await expect(installExtDiagnosticsBridge()).resolves.toBe(true);
		expect(mockRegisterCalls).toHaveLength(1);
		expect(isExtDiagnosticsBridgeInstalled()).toBe(true);
	});

	it('官方 API 缺少服务注册面时跳过装配（不抛出、按未装配处理）', async () => {
		delete mockApiShape.shape.UriIdentityService;
		await expect(installExtDiagnosticsBridge()).resolves.toBe(false);
		expect(mockRegisterCalls).toHaveLength(0);
		expect(isExtDiagnosticsBridgeInstalled()).toBe(false);
	});

	it('注册抛错（如重复注册）时降级为未装配（不抛出、不阻断调用方）', async () => {
		mockApiShape.shape.registerSingleton = () => {
			throw new Error('registerSingleton already registered');
		};
		await expect(installExtDiagnosticsBridge()).resolves.toBe(false);
		expect(isExtDiagnosticsBridgeInstalled()).toBe(false);
	});
});
