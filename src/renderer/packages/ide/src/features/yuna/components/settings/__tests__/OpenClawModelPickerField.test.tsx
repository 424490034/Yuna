/**
 * OpenClawModelPickerField.test — 平台提供商模型搜索下拉组件测试
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { UseOpenClawModelDiscoveryResult } from '../../../../../../../agent-chat/src/hooks/useOpenClawModelDiscovery';
import { OpenClawModelPickerField } from '../../../../../../../agent-chat/src/components/settings/OpenClawModelPickerField';

/** 构造模型发现桩（默认包含两个候选模型） */
function makeDiscovery(
	overrides: Partial<UseOpenClawModelDiscoveryResult> = {},
): UseOpenClawModelDiscoveryResult {
	return {
		models: [{ id: 'gpt-4o' }, { id: 'claude-sonnet', displayName: 'Claude Sonnet' }],
		loading: false,
		error: null,
		stale: false,
		loaded: true,
		notice: null,
		load: jest.fn().mockResolvedValue(undefined),
		...overrides,
	};
}

/** 带 i18n 上下文的渲染包装 */
function renderWithI18n(ui: React.ReactElement): ReturnType<typeof render> {
	return render(<I18nProvider>{ui}</I18nProvider>);
}

/** 多选宿主：初始含一个已有但不在拉取列表中的模型 */
function MultiHarness({ discovery }: { discovery: UseOpenClawModelDiscoveryResult }) {
	const [values, setValues] = useState<string[]>(['legacy-model']);
	return (
		<>
			<OpenClawModelPickerField
				label="多模型列表"
				hint="hint"
				testId="multi"
				discovery={discovery}
				selection={{ mode: 'multiple', values, onChange: setValues }}
			/>
			<output data-testid="multi-values">{values.join(',')}</output>
		</>
	);
}

/** 单选宿主 */
function SingleHarness({ discovery }: { discovery: UseOpenClawModelDiscoveryResult }) {
	const [value, setValue] = useState('');
	return (
		<>
			<OpenClawModelPickerField
				label="模型 ID"
				testId="single"
				discovery={discovery}
				selection={{ mode: 'single', value, onChange: setValue }}
			/>
			<output data-testid="single-value">{value}</output>
		</>
	);
}

describe('OpenClawModelPickerField', () => {
	it('多选下拉打开即拉取，支持搜索、勾选且选择后保持展开', async () => {
		const discovery = makeDiscovery();
		renderWithI18n(<MultiHarness discovery={discovery} />);

		fireEvent.click(screen.getByTestId('multi-trigger'));
		expect(discovery.load).toHaveBeenCalledTimes(1);
		const listbox = await screen.findByRole('listbox');
		expect(within(listbox).getByText('gpt-4o')).toBeInTheDocument();
		expect(within(listbox).getByText('legacy-model')).toBeInTheDocument();

		const search = screen.getByPlaceholderText('搜索模型名，回车添加');
		fireEvent.change(search, { target: { value: 'claude' } });
		expect(within(listbox).getByText('claude-sonnet')).toBeInTheDocument();
		expect(within(listbox).queryByText('gpt-4o')).toBeNull();

		fireEvent.click(within(listbox).getByRole('option', { name: /claude-sonnet/ }));
		expect(screen.getByTestId('multi-values')).toHaveTextContent('legacy-model,claude-sonnet');
		expect(screen.getByRole('listbox')).toBeInTheDocument();

		fireEvent.change(search, { target: { value: 'my-custom' } });
		fireEvent.keyDown(search, { key: 'Enter' });
		expect(screen.getByTestId('multi-values')).toHaveTextContent(
			'legacy-model,claude-sonnet,my-custom',
		);
	});

	it('单选下拉选中后关闭并写回主模型', async () => {
		const discovery = makeDiscovery();
		renderWithI18n(<SingleHarness discovery={discovery} />);

		fireEvent.click(screen.getByTestId('single-trigger'));
		const listbox = await screen.findByRole('listbox');
		fireEvent.click(within(listbox).getByRole('option', { name: /gpt-4o/ }));

		expect(screen.getByTestId('single-value')).toHaveTextContent('gpt-4o');
		expect(screen.queryByRole('listbox')).toBeNull();
	});

	it('已选模型展示为可移除标签，来源变更时提示重新拉取', () => {
		const discovery = makeDiscovery({ stale: true });
		renderWithI18n(<MultiHarness discovery={discovery} />);

		expect(screen.getByText(/请重新拉取/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: '移除 legacy-model' }));
		expect(screen.getByTestId('multi-values')).toHaveTextContent('');
	});

	it('缺少 URL 时展示明确错误提示', () => {
		const discovery = makeDiscovery({ error: { kind: 'missing-url' }, loaded: false, models: [] });
		renderWithI18n(<MultiHarness discovery={discovery} />);
		expect(screen.getByText('请先填写 Base URL 后再拉取模型列表')).toBeInTheDocument();
	});
});
