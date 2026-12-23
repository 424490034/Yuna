/**
 * AgentDiffCard 增强测试：逐词高亮与未变更上下文折叠。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';

// info 文件图标模块依赖 react-dom/server，与卡片契约无关，替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({ FileTypeIcon: () => null }));

// info 折叠预算依赖 pretext 排版测量，测试中返回全量行数（不触发预览截断）
jest.mock('../../../../../../../agent-chat/src/utils/pretextLayout', () => ({
	countAgentDiffLinesForPreviewPx: jest.fn(() => 999999),
}));

import { AgentDiffCard } from '../../../../../../../agent-chat/src/components/panel/AgentDiffCard';

/** 含成对删除/新增行的最小 diff */
const WORD_DIFF = [
	'diff --git a/f.ts b/f.ts',
	'--- a/f.ts',
	'+++ b/f.ts',
	'@@ -1 +1 @@',
	'-const value = 1;',
	'+const value = 2;',
].join('\n');

/** 含长段未变更上下文的 diff */
const CONTEXT_DIFF = [
	'diff --git a/f.ts b/f.ts',
	'--- a/f.ts',
	'+++ b/f.ts',
	'@@ -1,14 +1,14 @@',
	...Array.from({ length: 14 }, (_, i) => ` ctx line ${i}`),
].join('\n');

describe('AgentDiffCard 增强', () => {
	it('add/del 行按 token 渲染逐词高亮', () => {
		const { container } = render(
			<I18nProvider>
				<AgentDiffCard diff={WORD_DIFF} />
			</I18nProvider>
		);
		const deleteLine = container.querySelector('.ref-agent-diff-line.is-del');
		const addLine = container.querySelector('.ref-agent-diff-line.is-add');
		expect(deleteLine).not.toBeNull();
		expect(addLine).not.toBeNull();
		expect(deleteLine?.querySelector('.ref-agent-diff-word.is-del')?.textContent).toBe('1');
		expect(addLine?.querySelector('.ref-agent-diff-word.is-add')?.textContent).toBe('2');
	});

	it('长段未变更上下文折叠为可展开提示，展开后显示全部行', () => {
		const { container, queryByText } = render(
			<I18nProvider>
				<AgentDiffCard diff={CONTEXT_DIFF} />
			</I18nProvider>
		);
		expect(queryByText('ctx line 0')).not.toBeNull();
		expect(queryByText('ctx line 3')).toBeNull();
		const foldButton = container.querySelector('.ref-agent-diff-fold');
		expect(foldButton).not.toBeNull();
		expect(foldButton?.textContent).toContain('展开 8 行上下文');
		fireEvent.click(foldButton as HTMLElement);
		expect(queryByText('ctx line 3')).not.toBeNull();
	});
});
