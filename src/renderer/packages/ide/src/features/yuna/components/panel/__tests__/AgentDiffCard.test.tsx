/**
 * AgentDiffCard 渲染测试：
 * hunk 内以 `---`/`+++` 开头的内容行（SQL 注释、Markdown 分隔线）必须按删除/新增着色，
 * 不能被误判成文件头元信息行。
 */
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';

// info 文件图标模块依赖 react-dom/server（当前测试环境缺 MessageChannel），与卡片契约无关，替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({ FileTypeIcon: () => null }));

// info 折叠预算依赖 pretext 排版测量，测试中直接返回全量行数（不折叠）
jest.mock('../../../../../../../agent-chat/src/utils/pretextLayout', () => ({
	countAgentDiffLinesForPreviewPx: jest.fn(() => 999),
}));

import { AgentDiffCard } from '../../../../../../../agent-chat/src/components/panel/AgentDiffCard';

/** 含 hunk 内 `---`/`+++` 内容行的 unified diff */
const DIFF_WITH_INNER_HEADER_LIKE_LINES = [
	'diff --git a/q.sql b/q.sql',
	'index 1..2 100644',
	'--- a/q.sql',
	'+++ b/q.sql',
	'@@ -1,3 +1,3 @@',
	' context',
	'--- old comment',
	'+++ new heading',
	'-select 1;',
	'+select 2;',
].join('\n');

describe('AgentDiffCard', () => {
	it('hunk 内 ---/+++ 内容行按删除/新增着色而非元信息', () => {
		const { container } = render(
			<I18nProvider>
				<AgentDiffCard diff={DIFF_WITH_INNER_HEADER_LIKE_LINES} />
			</I18nProvider>
		);
		const lineEls = Array.from(container.querySelectorAll('.ref-agent-diff-line'));
		const texts = lineEls.map((el) => el.textContent ?? '');
		const delIdx = texts.indexOf('--- old comment');
		const addIdx = texts.indexOf('+++ new heading');
		expect(delIdx).toBeGreaterThan(-1);
		expect(addIdx).toBeGreaterThan(-1);
		expect(lineEls[delIdx]?.className).toContain('is-del');
		expect(lineEls[delIdx]?.className).not.toContain('is-meta');
		expect(lineEls[addIdx]?.className).toContain('is-add');
		expect(lineEls[addIdx]?.className).not.toContain('is-meta');
	});

	it('文件头与 hunk 头保持元信息/徽标着色', () => {
		const { container } = render(
			<I18nProvider>
				<AgentDiffCard diff={DIFF_WITH_INNER_HEADER_LIKE_LINES} />
			</I18nProvider>
		);
		const lineEls = Array.from(container.querySelectorAll('.ref-agent-diff-line'));
		const texts = lineEls.map((el) => el.textContent ?? '');
		expect(lineEls[texts.indexOf('--- a/q.sql')]?.className).toContain('is-meta');
		expect(lineEls[texts.indexOf('+++ b/q.sql')]?.className).toContain('is-meta');
		expect(lineEls[texts.indexOf('@@ -1,3 +1,3 @@')]?.className).toContain('is-hunk');
	});
});
