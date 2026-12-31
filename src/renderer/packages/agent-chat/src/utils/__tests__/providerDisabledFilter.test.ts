/**
 * providerDisabledFilter — 提供商停用键集合解析测试
 * 覆盖：平台 ocp- 前缀、已迁移账户、本地 id 三种策略键口径与停用判定
 */
import { collectDisabledProviderKeys, providerDisabledPolicyKeyOf } from '../providerDisabledFilter';
import type { UserLlmProvider } from '../modelCatalog';

/** 构造测试用提供商 */
function makeProvider(id: string, migratedToAccountId?: string): UserLlmProvider {
	return { id, displayName: id, paradigm: 'openai-compatible', migratedToAccountId };
}

/** 验证策略键解析与停用集合收集 */
describe('providerDisabledFilter', () => {
	it('平台 ocp- 前缀提供商按账户 id 解析策略键', () => {
		expect(providerDisabledPolicyKeyOf(makeProvider('ocp-acc1'))).toBe('acc1');
	});

	it('已迁移提供商按迁移目标账户 id 解析策略键', () => {
		expect(providerDisabledPolicyKeyOf(makeProvider('p-local', 'acc9'))).toBe('acc9');
	});

	it('本地提供商按 provider id 解析策略键', () => {
		expect(providerDisabledPolicyKeyOf(makeProvider('p-local'))).toBe('p-local');
	});

	it('无策略表时返回空集合（零行为变化）', () => {
		expect(collectDisabledProviderKeys([makeProvider('p-local')], undefined)).toEqual(new Set());
	});

	it('仅收集 disabledReason 非空的提供商（loginWarning 不视为停用）', () => {
		const policies = {
			'acc1': { disabledReason: '维护中' },
			'p-local': { loginWarning: '风险提示' },
			'p-blank': { disabledReason: '   ' },
		};
		const providers = [makeProvider('ocp-acc1'), makeProvider('p-local'), makeProvider('p-blank')];
		expect(collectDisabledProviderKeys(providers, policies)).toEqual(new Set(['acc1']));
	});

	it('providers 缺省时按策略表键全量输出停用键', () => {
		const policies = {
			'acc1': { disabledReason: '停用' },
			'p-x': { loginWarning: 'x' },
		};
		expect(collectDisabledProviderKeys(undefined, policies)).toEqual(new Set(['acc1']));
	});
});
