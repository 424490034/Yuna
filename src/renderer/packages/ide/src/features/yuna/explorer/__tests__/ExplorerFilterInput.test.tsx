/**
 * ExplorerFilterInput 测试 — 查找历史下拉：
 * 聚焦展示最近搜索、点击/Enter 回填并记录、清空按钮与 Esc 语义。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { ExplorerFilterInput } from '../../../../../../agent-chat/src/explorer/components/ExplorerFilterInput';
import { FIND_HISTORY_LS_KEY, readFindHistory } from '../../../../../../agent-chat/src/explorer/explorerFindHistory';
import { readLocal, resetLocalStoreForTests, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';

/** 注入历史并渲染输入框 */
function renderInput(over: { value?: string; onChange?: jest.Mock; onEscape?: jest.Mock } = {}) {
	const onChange = over.onChange ?? jest.fn();
	const onEscape = over.onEscape ?? jest.fn();
	render(
		<I18nProvider>
			<ExplorerFilterInput value={over.value ?? ''} onChange={onChange} onEscape={onEscape} />
		</I18nProvider>,
	);
	return { onChange, onEscape, input: screen.getByTestId('explorer-filter-input') as HTMLInputElement };
}

beforeEach(() => {
	resetLocalStoreForTests();
	writeLocal(FIND_HISTORY_LS_KEY, ['src', 'index']);
});

describe('ExplorerFilterInput 查找历史', () => {
	it('聚焦时展示最近搜索下拉', () => {
		const { input } = renderInput();
		fireEvent.focus(input);
		expect(screen.getByRole('listbox')).toBeTruthy();
		expect(screen.getByText('src')).toBeTruthy();
		expect(screen.getByText('index')).toBeTruthy();
	});

	it('点击历史项回填并触发过滤，同时置顶历史', () => {
		const { input, onChange } = renderInput();
		fireEvent.focus(input);
		fireEvent.mouseDown(screen.getByText('index'));
		fireEvent.click(screen.getByText('index'));
		expect(onChange).toHaveBeenCalledWith('index');
		expect(readFindHistory()).toEqual(['index', 'src']);
		expect(screen.queryByRole('listbox')).toBeNull();
	});

	it('ArrowDown 展开并用 Enter 选中首项', () => {
		const { input, onChange } = renderInput();
		fireEvent.keyDown(input, { key: 'ArrowDown' });
		expect(screen.getByRole('listbox')).toBeTruthy();
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChange).toHaveBeenCalledWith('src');
	});

	it('输入后 Enter 记录当前搜索词', () => {
		const { input } = renderInput({ value: 'app' });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(readLocal(FIND_HISTORY_LS_KEY)).toEqual(['app', 'src', 'index']);
	});

	it('Esc 在有下拉时仅收起下拉，不触发清空', () => {
		const { input, onEscape } = renderInput();
		fireEvent.focus(input);
		fireEvent.keyDown(input, { key: 'Escape' });
		expect(onEscape).not.toHaveBeenCalled();
		expect(screen.queryByRole('listbox')).toBeNull();
		fireEvent.keyDown(input, { key: 'Escape' });
		expect(onEscape).toHaveBeenCalledTimes(1);
	});

	it('有值时显示清空按钮，点击执行清空回调', () => {
		const { onEscape } = renderInput({ value: 'abc' });
		fireEvent.click(screen.getByLabelText('清空过滤'));
		expect(onEscape).toHaveBeenCalledTimes(1);
	});
});
