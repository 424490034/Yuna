/**
 * ExplorerOpenEditorsRow 测试 — 预览态固定按钮渲染条件与未保存圆点：
 * 仅预览态且上层提供固定回调时渲染固定按钮；固定按钮位于关闭按钮左侧。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { ExplorerOpenEditorsRow } from '../../../../../../agent-chat/src/explorer/components/ExplorerOpenEditorsRow';
import type { UseOpenEditorsDragResult } from '../../../../../../agent-chat/src/explorer/useOpenEditorsDrag';
import type { EditorTab } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';

/** 行拖拽回调桩（行渲染只透传，不触发） */
function makeDrag(): UseOpenEditorsDragResult {
	return {
		dropTarget: null,
		handleDragStart: jest.fn(),
		handleDragOver: jest.fn(),
		handleDragLeave: jest.fn(),
		handleDrop: jest.fn(),
		handleDragEnd: jest.fn(),
	};
}

/** 构造标签（默认非预览、干净） */
function makeTab(overrides: Partial<EditorTab> = {}): EditorTab {
	return { id: 'tab:1', filePath: 'src/a.ts', dirty: false, ...overrides };
}

/** 渲染单行（useI18n 需要 Provider 包裹） */
function renderRow(overrides: { tab?: EditorTab; onUnpin?: (tabId: string) => void } = {}): void {
	const tab = overrides.tab ?? makeTab();
	render(
		<I18nProvider>
			<ExplorerOpenEditorsRow
				row={{ tab, name: 'a.ts', dir: 'src' }}
				active={false}
				dragEnabled={false}
				onClose={jest.fn()}
				onActivate={jest.fn()}
				onUnpin={overrides.onUnpin}
				drag={makeDrag()}
			/>
		</I18nProvider>,
	);
}

describe('固定按钮渲染条件', () => {
	it('预览态且提供固定回调时渲染固定按钮', () => {
		renderRow({ tab: makeTab({ preview: true }), onUnpin: jest.fn() });
		expect(screen.getByTitle('固定编辑器')).toBeInTheDocument();
	});

	it('非预览态不渲染固定按钮', () => {
		renderRow({ tab: makeTab({ preview: false }), onUnpin: jest.fn() });
		expect(screen.queryByTitle('固定编辑器')).toBeNull();
	});

	it('未提供固定回调时不渲染固定按钮', () => {
		renderRow({ tab: makeTab({ preview: true }) });
		expect(screen.queryByTitle('固定编辑器')).toBeNull();
	});

	it('点击固定按钮回传 tab id', () => {
		const onUnpin = jest.fn();
		renderRow({ tab: makeTab({ preview: true }), onUnpin });
		fireEvent.click(screen.getByTitle('固定编辑器'));
		expect(onUnpin).toHaveBeenCalledWith('tab:1');
	});

	it('关闭按钮恒在并位于固定按钮之后', () => {
		renderRow({ tab: makeTab({ preview: true }), onUnpin: jest.fn() });
		const pin = screen.getByTitle('固定编辑器');
		const close = screen.getByLabelText('关闭');
		// info DOM 顺序即视觉顺序：固定按钮在关闭按钮左侧
		expect(pin.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});
});

describe('未保存圆点', () => {
	it('脏标签渲染未保存圆点', () => {
		renderRow({ tab: makeTab({ dirty: true }) });
		expect(screen.getByTitle('未保存')).toBeInTheDocument();
	});

	it('干净标签不渲染未保存圆点', () => {
		renderRow({ tab: makeTab({ dirty: false }) });
		expect(screen.queryByTitle('未保存')).toBeNull();
	});
});
