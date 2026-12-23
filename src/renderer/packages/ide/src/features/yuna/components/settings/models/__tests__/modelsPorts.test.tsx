/**
 * 模型区移植点回归测试
 * 覆盖：平台提供商身份覆盖层独立读取（防回显弹回）、删除平台账户清空指向其模型的默认选中
 */
import { act, renderHook } from '@testing-library/react';
import { useProviderEditActions } from '../../../../../../../../agent-chat/src/components/settings/models/useProviderEditActions';
import { useOpenClawBridge } from '../../../../../../../../agent-chat/src/components/settings/models/useOpenClawBridge';
import { resolveProviderIdentitySettings, type ProviderIdentitySettings } from '../../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { UserLlmProvider } from '../../../../../../../../agent-chat/src/utils/modelCatalog';

/** 平台账户桥 hook 的桩（隔离账户存储与网络） */
const accountsStub = {
	accounts: [],
	vendors: [],
	defaultAccountId: null as string | null,
	createAccount: jest.fn(),
	updateAccount: jest.fn(),
	deleteAccount: jest.fn(() => Promise.resolve({ ok: true })),
	validateKey: jest.fn(),
	setDefaultAccount: jest.fn(),
};

jest.mock('../../../../../../../../agent-chat/src/hooks/useOpenClawAccounts', () => ({
	useOpenClawAccounts: () => accountsStub,
}));

jest.mock('../../../../../../../../agent-chat/src/components/settings/openclawModelBridge', () => ({
	fetchOpenClawModelBridge: jest.fn(() => Promise.resolve(null)),
}));

/** 构造测试用提供商 */
function makeProvider(id: string, providerIdentity?: ProviderIdentitySettings): UserLlmProvider {
	return { id, displayName: id, paradigm: 'openai-compatible', providerIdentity };
}

/** 验证身份预设回显取值源 */
describe('useProviderEditActions.providerIdentityOverridePreset', () => {
	const noop = () => undefined;
	const baseProps = {
		modelProviders: [] as UserLlmProvider[],
		modelEntries: [],
		defaultModel: '',
		onChangeModelProviders: noop,
		onChangeModelEntries: noop,
		onPickDefaultModel: noop,
	};

	it('平台提供商读取独立覆盖层预设（覆盖层变更即时回显，不弹回跟随全局）', () => {
		const provider = makeProvider('ocp-acc1');
		const { result } = renderHook(() =>
			useProviderEditActions({ ...baseProps, providerIdentityOverrides: { 'ocp-acc1': { preset: 'claude-code' } } }),
		);
		expect(result.current.providerIdentityOverridePreset(provider)).toBe('claude-code');
	});

	it('平台提供商覆盖层无显式预设时按覆盖内容推导预设', () => {
		const provider = makeProvider('ocp-acc1');
		const override: ProviderIdentitySettings = { preset: 'custom', userAgentProduct: 'X-Test' };
		const { result } = renderHook(() =>
			useProviderEditActions({ ...baseProps, providerIdentityOverrides: { 'ocp-acc1': override } }),
		);
		expect(result.current.providerIdentityOverridePreset(provider)).toBe(
			resolveProviderIdentitySettings(override).preset,
		);
	});

	it('平台提供商无覆盖层时回退跟随全局', () => {
		const provider = makeProvider('ocp-acc1');
		const { result } = renderHook(() => useProviderEditActions(baseProps));
		expect(result.current.providerIdentityOverridePreset(provider)).toBe('inherit');
	});

	it('本地提供商仍读 provider 内嵌身份字段', () => {
		const provider = makeProvider('p-local', { preset: 'codex' });
		const { result } = renderHook(() => useProviderEditActions(baseProps));
		expect(result.current.providerIdentityOverridePreset(provider)).toBe('codex');
	});
});

/** 验证删除平台账户时的默认模型清空 */
describe('useOpenClawBridge.handleDeletePlatformProvider', () => {
	/** 挂载桥 hook 并返回动作句柄 */
	function setupBridge(defaultModel: string, onPickDefaultModel: jest.Mock) {
		return renderHook(() =>
			useOpenClawBridge({
				defaultModel,
				onPickDefaultModel,
				t: (key: string) => key,
			}),
		);
	}

	beforeEach(() => {
		jest.spyOn(window, 'confirm').mockReturnValue(true);
	});

	afterEach(() => {
		jest.restoreAllMocks();
		jest.clearAllMocks();
	});

	it('默认模型指向被删账户的平台模型时一并清空', async () => {
		const onPickDefaultModel = jest.fn();
		const { result } = setupBridge('ocm-acc1-gpt', onPickDefaultModel);
		act(() => {
			result.current.handleDeletePlatformProvider('acc1');
		});
		await act(async () => {
			await Promise.resolve();
		});
		expect(onPickDefaultModel).toHaveBeenCalledWith('');
		expect(accountsStub.deleteAccount).toHaveBeenCalledWith('acc1');
	});

	it('默认模型未指向被删账户时保持不变', async () => {
		const onPickDefaultModel = jest.fn();
		const { result } = setupBridge('m-1', onPickDefaultModel);
		act(() => {
			result.current.handleDeletePlatformProvider('acc1');
		});
		await act(async () => {
			await Promise.resolve();
		});
		expect(onPickDefaultModel).not.toHaveBeenCalled();
		expect(accountsStub.deleteAccount).toHaveBeenCalledWith('acc1');
	});
});
