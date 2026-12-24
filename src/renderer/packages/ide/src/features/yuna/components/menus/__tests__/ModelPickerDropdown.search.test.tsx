/**
 * @jest-environment jsdom
 */
/**
 * ModelPickerDropdown 底部快捷搜索框：输入即时过滤模型列表、无匹配提示、
 * Enter 选中首个可见项；胶囊标签与列表均不展示 plm- 路由前缀由调用侧保证。
 */
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('../../../../../../../agent-chat/src/i18n', () => ({
	useI18n: () => ({ t: (key: string) => key, locale: 'zh-CN' }),
}));

import { ModelPickerDropdown, type ModelPickerItem } from '../../../../../../../agent-chat/src/components/menus/ModelPickerDropdown';
import { PLUGIN_MODEL_GROUP } from '../../../../../../../agent-chat/src/utils/modelSelectorIndex';

/** 测试条目：用户模型 + 插件模型各一条 */
const ITEMS: ModelPickerItem[] = [
	{ id: 'm-alpha', label: 'Alpha Model', description: 'openai-compatible · req-alpha', providerLabel: '996-ai平台' },
	{
		id: 'plm-workbuddy-global:deepseek-v4.1-flash',
		label: 'deepseek-v4.1-flash',
		description: '',
		providerLabel: 'WorkBuddy',
		group: PLUGIN_MODEL_GROUP,
	},
];

/** 构造浮层必填 props（回调按用例可替换） */
function buildProps(overrides: Partial<Parameters<typeof ModelPickerDropdown>[0]> = {}) {
	return {
		open: true,
		onClose: jest.fn(),
		anchorRef: createRef<HTMLElement>(),
		items: ITEMS,
		selectedId: 'm-alpha',
		onSelectModel: jest.fn(),
		onNavigateToSettings: jest.fn(),
		onAddModels: jest.fn(),
		getThinkingLevel: jest.fn(() => 'off' as const),
		onThinkingLevelChange: jest.fn(),
		getMaxContext: jest.fn(() => false),
		onMaxContextChange: jest.fn(),
		getMultimodal: jest.fn(() => false),
		onMultimodalChange: jest.fn(),
		...overrides,
	};
}

beforeEach(() => {
	// info Portal 挂载在 document.body；每个用例前清空，避免跨用例串扰
	document.body.innerHTML = '';
});

describe('ModelPickerDropdown 快捷搜索框', () => {
	it('列表底部渲染搜索框，输入即时过滤可见条目', () => {
		render(<ModelPickerDropdown {...buildProps()} />);
		const input = screen.getByPlaceholderText('modelPicker.searchPlaceholder');
		expect(input).toBeTruthy();
		expect(screen.getByText('Alpha Model')).toBeTruthy();
		expect(screen.getByText('deepseek-v4.1-flash')).toBeTruthy();

		fireEvent.change(input, { target: { value: 'deep' } });
		expect(screen.queryByText('Alpha Model')).toBeNull();
		expect(screen.getByText('deepseek-v4.1-flash')).toBeTruthy();

		fireEvent.change(input, { target: { value: 'workbuddy' } });
		// info 提供商名也可命中（WorkBuddy 行）
		expect(screen.getByText('deepseek-v4.1-flash')).toBeTruthy();
	});

	it('无匹配时展示搜索空态提示', () => {
		render(<ModelPickerDropdown {...buildProps()} />);
		const input = screen.getByPlaceholderText('modelPicker.searchPlaceholder');
		fireEvent.change(input, { target: { value: '不存在的模型' } });
		expect(screen.getByText('modelPicker.searchEmpty')).toBeTruthy();
		expect(screen.queryByText('Alpha Model')).toBeNull();
	});

	it('搜索后 Enter 选中首个可见条目并关闭浮层', () => {
		const onSelectModel = jest.fn();
		const onClose = jest.fn();
		render(<ModelPickerDropdown {...buildProps({ onSelectModel, onClose })} />);
		const input = screen.getByPlaceholderText('modelPicker.searchPlaceholder');
		fireEvent.change(input, { target: { value: 'deep' } });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onSelectModel).toHaveBeenCalledWith('plm-workbuddy-global:deepseek-v4.1-flash');
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('清空关键词后恢复完整列表', () => {
		render(<ModelPickerDropdown {...buildProps()} />);
		const input = screen.getByPlaceholderText('modelPicker.searchPlaceholder');
		fireEvent.change(input, { target: { value: 'deep' } });
		expect(screen.queryByText('Alpha Model')).toBeNull();
		fireEvent.change(input, { target: { value: '' } });
		expect(screen.getByText('Alpha Model')).toBeTruthy();
		expect(screen.getByText('deepseek-v4.1-flash')).toBeTruthy();
	});

	it('快捷搜索框位于列表滚动区之外并固定为列表列最底部', () => {
		render(<ModelPickerDropdown {...buildProps()} />);
		const column = document.body.querySelector('.ref-model-dd-col--list');
		const inner = column?.querySelector('.ref-model-dd-inner');
		const input = screen.getByPlaceholderText('modelPicker.searchPlaceholder');
		const searchBox = input.closest('.ref-model-dd-search');
		expect(column).toBeTruthy();
		expect(inner?.contains(input)).toBe(false);
		expect(searchBox).toBeTruthy();
		expect(column?.lastElementChild).toBe(searchBox);
	});
});
