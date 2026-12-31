/**
 * ModelsGlobalDefaultSelect 停用过滤 — 全局默认模型下拉停用场景测试
 * 覆盖：停用提供商模型从候选剔除、当前值命中停用项时补置灰回显防裸 id
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../i18n';
import { ModelsGlobalDefaultSelect } from '../ModelsGlobalDefaultSelect';
import type { ProviderPoliciesSettings } from '../../../../types/providerPolicyTypes';
import type { UserLlmProvider, UserModelEntry } from '../../../../utils/modelCatalog';

/** 提供 i18n 上下文的渲染包装 */
function renderWithI18n(ui: React.ReactElement): ReturnType<typeof render> {
	return render(<I18nProvider>{ui}</I18nProvider>);
}

/** 构造测试用提供商 */
function makeProvider(id: string, displayName: string): UserLlmProvider {
	return { id, displayName, paradigm: 'openai-compatible' };
}

/** 构造测试用模型条目 */
function makeEntry(id: string, providerId: string, displayName: string, requestName: string): UserModelEntry {
	return { id, providerId, displayName, requestName };
}

/** 验证停用场景下的候选与回显行为 */
describe('ModelsGlobalDefaultSelect 停用过滤', () => {
	const providers = [makeProvider('p-local', '本地供应商'), makeProvider('ocp-acc1', '平台供应商')];
	const modelEntries = [
		makeEntry('m-1', 'p-local', '本地模型', 'local-model'),
		makeEntry('ocm-acc1-gpt', 'ocp-acc1', '', 'platform-gpt'),
	];

	it('停用本地提供商后其模型从候选剔除，平台模型仍可选', () => {
		const policies: ProviderPoliciesSettings = { 'p-local': { disabledReason: '停用' } };
		renderWithI18n(
			<ModelsGlobalDefaultSelect
				modelEntries={modelEntries}
				providers={providers}
				value=""
				onChange={() => undefined}
				providerPolicies={policies}
			/>,
		);
		fireEvent.click(screen.getByRole('button'));
		expect(screen.queryByRole('option', { name: '本地供应商 · 本地模型' })).not.toBeInTheDocument();
		expect(screen.getByRole('option', { name: '平台供应商 · platform-gpt' })).toBeInTheDocument();
	});

	it('当前默认模型属于停用提供商时，补置灰回显项（含已停用后缀）', () => {
		const policies: ProviderPoliciesSettings = { 'p-local': { disabledReason: '停用' } };
		renderWithI18n(
			<ModelsGlobalDefaultSelect
				modelEntries={modelEntries}
				providers={providers}
				value="m-1"
				onChange={() => undefined}
				providerPolicies={policies}
			/>,
		);
		expect(screen.getByRole('button')).toHaveTextContent('本地供应商 · 本地模型（已停用）');
		fireEvent.click(screen.getByRole('button'));
		const echo = screen.getByRole('option', { name: '本地供应商 · 本地模型（已停用）' });
		expect(echo).toBeDisabled();
	});

	it('登录风险不算停用：策略仅含 loginWarning 时模型仍在候选中', () => {
		const policies: ProviderPoliciesSettings = { 'p-local': { loginWarning: '风险提示' } };
		renderWithI18n(
			<ModelsGlobalDefaultSelect
				modelEntries={modelEntries}
				providers={providers}
				value=""
				onChange={() => undefined}
				providerPolicies={policies}
			/>,
		);
		fireEvent.click(screen.getByRole('button'));
		expect(screen.getByRole('option', { name: '本地供应商 · 本地模型' })).toBeInTheDocument();
	});
});
