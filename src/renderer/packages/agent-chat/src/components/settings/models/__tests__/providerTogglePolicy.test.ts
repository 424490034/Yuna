/**
 * modelsPanel.helpers 启停策略 — toggleProviderEnabledPolicy 纯函数测试
 * 覆盖：停用写默认/保留自定义原因、启用清停用字段、登录风险保留、无需变更返回 undefined
 */
import { toggleProviderEnabledPolicy } from '../modelsPanel.helpers';
import type { ProviderPoliciesSettings } from '../../../../types/providerPolicyTypes';

/** 验证启停切换的策略表计算 */
describe('toggleProviderEnabledPolicy', () => {
	it('停用：无既有策略时写默认停用文案', () => {
		const next = toggleProviderEnabledPolicy({ policies: undefined, policyKey: 'p-1', enabled: false, fallbackDisabledReason: '已在设置中停用' });
		expect(next).toEqual({ 'p-1': { disabledReason: '已在设置中停用' } });
	});

	it('停用：已有自定义停用原因时保留原文案', () => {
		const policies: ProviderPoliciesSettings = { 'p-1': { disabledReason: '维护中' } };
		const next = toggleProviderEnabledPolicy({ policies, policyKey: 'p-1', enabled: false, fallbackDisabledReason: '已在设置中停用' });
		expect(next).toEqual({ 'p-1': { disabledReason: '维护中' } });
	});

	it('停用：保留既有登录风险字段', () => {
		const policies: ProviderPoliciesSettings = { 'p-1': { loginWarning: '风险提示' } };
		const next = toggleProviderEnabledPolicy({ policies, policyKey: 'p-1', enabled: false, fallbackDisabledReason: '已在设置中停用' });
		expect(next).toEqual({ 'p-1': { disabledReason: '已在设置中停用', loginWarning: '风险提示' } });
	});

	it('启用：仅清除停用字段，登录风险保留', () => {
		const policies: ProviderPoliciesSettings = { 'p-1': { disabledReason: '停用', loginWarning: '风险提示' } };
		const next = toggleProviderEnabledPolicy({ policies, policyKey: 'p-1', enabled: true, fallbackDisabledReason: 'x' });
		expect(next).toEqual({ 'p-1': { loginWarning: '风险提示' } });
	});

	it('启用：条目仅剩停用字段时整体删键', () => {
		const policies: ProviderPoliciesSettings = { 'p-1': { disabledReason: '停用' }, 'p-2': { disabledReason: 'y' } };
		const next = toggleProviderEnabledPolicy({ policies, policyKey: 'p-1', enabled: true, fallbackDisabledReason: 'x' });
		expect(next).toEqual({ 'p-2': { disabledReason: 'y' } });
	});

	it('启用：本无停用字段时返回 undefined（无需写回）', () => {
		expect(toggleProviderEnabledPolicy({ policies: undefined, policyKey: 'p-1', enabled: true, fallbackDisabledReason: 'x' })).toBeUndefined();
		expect(toggleProviderEnabledPolicy({ policies: { 'p-1': { loginWarning: 'w' } }, policyKey: 'p-1', enabled: true, fallbackDisabledReason: 'x' })).toBeUndefined();
	});
});
