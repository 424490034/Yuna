/**
 * editorSettingsSections.test — 编辑器设置面板分区拆分后的结构契约：
 * 分区标题与带 id 的控件锚点各出现一次（防止拆分后重复或遗漏渲染）。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { EditorSettingsPanel, defaultEditorSettings } from '../../../../../../../agent-chat/src/components/editor/EditorSettingsPanel';

/** 渲染完整面板（包 I18nProvider 提供可见文案） */
function renderPanel(): void {
	render(
		<I18nProvider>
			<EditorSettingsPanel value={defaultEditorSettings()} onChange={jest.fn()} />
		</I18nProvider>
	);
}

/** 标题出现次数 */
function headingCount(text: string): number {
	return screen.getAllByText(text).filter((el) => el.tagName === 'H2').length;
}

describe('EditorSettingsPanel — 分区结构', () => {
	it('五个分区标题各渲染一次', () => {
		renderPanel();
		for (const title of ['文本与格式', '字体', '编辑器分组', '资源管理器', '显示']) {
			expect(headingCount(title)).toBe(1);
		}
	});

	it('分区标题 id 各唯一（分区拆分未产生重复挂载点）', () => {
		renderPanel();
		for (const id of ['editor-text-h', 'editor-font-h', 'editor-groups-h', 'editor-explorer-h', 'editor-display-h']) {
			expect(document.querySelectorAll(`#${id}`)).toHaveLength(1);
		}
	});

	it('文本域锚点 id 各唯一（资源管理器设置整段抽取后无重复）', () => {
		renderPanel();
		for (const id of [
			'explorer-auto-reveal-exclude',
			'files-readonly-include',
			'files-readonly-exclude',
			'explorer-files-exclude',
			'explorer-nesting-patterns',
		]) {
			expect(document.querySelectorAll(`#${id}`)).toHaveLength(1);
		}
	});

	it('资源管理器关键控件各渲染一次', () => {
		renderPanel();
		for (const label of [
			'打开文件方式',
			'重名增量命名',
			'自动定位活动文件',
			'撤销确认级别',
			'树缩进（px）',
			'只读文件（readonlyInclude）',
			'只读豁免（readonlyExclude）',
		]) {
			expect(screen.getAllByLabelText(label)).toHaveLength(1);
		}
	});
});
