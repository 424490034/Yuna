/**
 * ModelsGlobalDefaultSelect.test — 全局默认模型选择组件测试
 * 覆盖：「无」选项、本地/平台模型合并选项、供应商前缀标签、选中值与写回
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { ModelsGlobalDefaultSelect } from '../../../../../../../../agent-chat/src/components/settings/models/ModelsGlobalDefaultSelect';
import type { UserLlmProvider, UserModelEntry } from '../../../../../../../../agent-chat/src/utils/modelCatalog';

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

/** 验证下拉选项合并与写回行为 */
describe('ModelsGlobalDefaultSelect', () => {
	const providers = [makeProvider('p-local', '本地供应商'), makeProvider('ocp-acc1', '平台供应商')];
	const modelEntries = [
		makeEntry('m-1', 'p-local', '本地模型', 'local-model'),
		makeEntry('ocm-acc1-gpt', 'ocp-acc1', '', 'platform-gpt'),
	];

	it('选中「无」时触发器展示不设置文案，且提示语可达', () => {
		renderWithI18n(
			<ModelsGlobalDefaultSelect modelEntries={modelEntries} providers={providers} value="" onChange={() => undefined} />,
		);
		expect(screen.getByRole('button')).toHaveTextContent('不设置');
		expect(screen.getByText('不设置（新建会话需手动选择）')).toBeInTheDocument();
	});

	it('平台模型选项带供应商前缀标签，displayName 缺省回退请求名', () => {
		renderWithI18n(
			<ModelsGlobalDefaultSelect
				modelEntries={modelEntries}
				providers={providers}
				value="ocm-acc1-gpt"
				onChange={() => undefined}
			/>,
		);
		expect(screen.getByRole('button')).toHaveTextContent('平台供应商 · platform-gpt');
	});

	it('点击选项后以该模型 id 写回默认模型', () => {
		const onChange = jest.fn();
		renderWithI18n(
			<ModelsGlobalDefaultSelect modelEntries={modelEntries} providers={providers} value="" onChange={onChange} />,
		);
		fireEvent.click(screen.getByRole('button'));
		fireEvent.click(screen.getByRole('option', { name: '本地供应商 · 本地模型' }));
		expect(onChange).toHaveBeenCalledWith('m-1');
	});
});
