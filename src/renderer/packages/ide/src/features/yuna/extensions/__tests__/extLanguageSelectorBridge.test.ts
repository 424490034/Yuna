/**
 * 语言选择器桥测试：断言选择器口径归一的可见行为（别名展开、原值保留、非语言过滤器不动），
 * 以及装配编排本身——注册表被包装后注册动作收到归一选择器、幂等不重复包装、注册面缺失时降级。
 */
import {
	expandLanguageSelector,
	installExtLanguageSelectorBridge,
	isExtLanguageSelectorBridgeInstalled,
	resetExtLanguageSelectorBridgeForTest,
} from '../../../../../../agent-chat/src/extensions/extLanguageSelectorBridge';

/**
 * 官方注册表替身类（消费方视角：只看 register 收到的选择器）。
 * 与官方一致地把 register 放在原型上：桥包装的正是原型，故同一原型的新实例也应被覆盖。
 */
class RegistryStub {
	/** 收到的注册选择器 */
	readonly received: unknown[] = [];

	/** 官方注册入口 */
	register(selector: unknown, _provider: unknown): { dispose(): void } {
		this.received.push(selector);
		return { dispose: () => undefined };
	}
}

/** 可变官方面（各字段可按用例置空，模拟导出缺失） */
interface BridgeApiShape {
	getService?: (id: unknown) => Promise<unknown>;
	ILanguageFeaturesService?: object;
}

/** 可变官方面：各用例按需改写装配面（缺导出 / 服务取不到） */
const mockApiShape: { shape: BridgeApiShape } = { shape: {} };

jest.mock('@codingame/monaco-vscode-api', () => ({
	get getService() {
		return mockApiShape.shape.getService;
	},
	get ILanguageFeaturesService() {
		return mockApiShape.shape.ILanguageFeaturesService;
	},
}));

describe('expandLanguageSelector（语言口径归一）', () => {
	it('字符串选择器保留原值并追加本 IDE 口径别名', () => {
		expect(expandLanguageSelector('typescriptreact')).toEqual(['typescriptreact', 'typescript']);
		expect(expandLanguageSelector('javascriptreact')).toEqual(['javascriptreact', 'javascript']);
		expect(expandLanguageSelector('shellscript')).toEqual(['shellscript', 'shell']);
	});

	it('无别名语言与空值原样返回', () => {
		expect(expandLanguageSelector('python')).toBe('python');
		expect(expandLanguageSelector('')).toBe('');
	});

	it('文档过滤器数组逐项展开，不含 language 的过滤器原样保留', () => {
		expect(
			expandLanguageSelector([
				{ scheme: 'file', language: 'typescriptreact' },
				{ scheme: 'untitled' },
			])
		).toEqual([
			{ scheme: 'file', language: 'typescriptreact' },
			{ scheme: 'file', language: 'typescript' },
			{ scheme: 'untitled' },
		]);
	});

	it('字符串数组选择器逐项展开', () => {
		expect(expandLanguageSelector(['typescriptreact', 'css'])).toEqual([
			'typescriptreact',
			'typescript',
			'css',
		]);
	});
});

describe('installExtLanguageSelectorBridge（装配编排）', () => {
	beforeEach(() => {
		resetExtLanguageSelectorBridgeForTest();
		mockApiShape.shape = {};
	});

	it('装配后同一原型的全部注册表收到的选择器均含本 IDE 口径别名，且幂等不重复包装', async () => {
		const completion = new RegistryStub();
		mockApiShape.shape = {
			ILanguageFeaturesService: { toString: () => 'ILanguageFeaturesService' },
			// info 官方服务实例成员不可枚举，桥按注册表名取属性，故只暴露其中一个注册表名
			getService: async () => ({ completionProvider: completion, unrelated: 1 }),
		};

		await expect(installExtLanguageSelectorBridge()).resolves.toBe(true);
		completion.register([{ scheme: 'file', language: 'typescriptreact' }], {});
		expect(completion.received).toEqual([
			[{ scheme: 'file', language: 'typescriptreact' }, { scheme: 'file', language: 'typescript' }],
		]);

		// info 包装落在原型上：装配之后新建的注册表实例（如 hover）同样生效
		const hover = new RegistryStub();
		hover.register('javascriptreact', {});
		expect(hover.received).toEqual([['javascriptreact', 'javascript']]);

		// info 已装配时二次调用直接复用：包装层不叠加（选择器不会出现重复别名）
		await expect(installExtLanguageSelectorBridge()).resolves.toBe(true);
		completion.received.length = 0;
		completion.register('typescriptreact', {});
		expect(completion.received).toEqual([['typescriptreact', 'typescript']]);
		expect(isExtLanguageSelectorBridgeInstalled()).toBe(true);
	});

	it('官方 API 缺少服务注册面时跳过装配（不抛出、按未装配处理）', async () => {
		await expect(installExtLanguageSelectorBridge()).resolves.toBe(false);
		expect(isExtLanguageSelectorBridgeInstalled()).toBe(false);
	});

	it('服务取不到（服务集合未就绪）时降级为未装配（不抛出、不阻断调用方）', async () => {
		mockApiShape.shape = {
			ILanguageFeaturesService: { toString: () => 'ILanguageFeaturesService' },
			getService: async () => {
				throw new Error('services not initialized');
			},
		};
		await expect(installExtLanguageSelectorBridge()).resolves.toBe(false);
		expect(isExtLanguageSelectorBridgeInstalled()).toBe(false);
	});

	it('服务上没有任何可包装注册表时按未装配处理', async () => {
		mockApiShape.shape = {
			ILanguageFeaturesService: { toString: () => 'ILanguageFeaturesService' },
			getService: async () => ({ completionProvider: { register: () => undefined } }),
		};
		await expect(installExtLanguageSelectorBridge()).resolves.toBe(false);
	});
});
