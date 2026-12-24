/** AgentResultCard read 警告：真实 details 渲染、无警告不占位、非 read 不渲染。 */

import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ActivityResultLine } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import type { ToolReadDetails } from '../../../../../../../agent-chat/src/vendor/shared/ide/toolRenderDetails';
import { AgentResultCard } from '../../../../../../../agent-chat/src/components/panel/AgentResultCard';

// info 测试环境隔离 Monaco 与文本测量，专注警告行装配
jest.mock('../../../../../../../agent-chat/src/utils/agentResultMonaco', () => ({
	colorizeJoinedLines: async (lines: readonly string[]) => lines.map(() => null),
	languageIdFromPath: () => 'plaintext',
}));
jest.mock('@chenglou/pretext', () => ({
	prepare: () => ({}),
	layout: () => ({ height: 16 }),
}));
jest.mock('@tanstack/react-virtual', () => ({
	useVirtualizer: () => ({
		getTotalSize: () => 0,
		getVirtualItems: () => [],
		measureElement: () => undefined,
		scrollToIndex: () => undefined,
	}),
}));

/** read 结果行 */
const LINES: ActivityResultLine[] = [
	{ text: '1|const a = 1;', lineNo: 1, matchText: 'const a = 1;' },
	{ text: '2|const b = 2;', lineNo: 2, matchText: 'const b = 2;' },
];

/** 渲染结果卡 */
function renderCard(readDetails?: ToolReadDetails, kind: 'read' | 'plain' = 'read') {
	return render(
		<I18nProvider>
			<AgentResultCard lines={LINES} kind={kind} readDetails={readDetails} />
		</I18nProvider>,
	);
}

describe('AgentResultCard read 警告', () => {
	it('渲染解析路径与截断警告', () => {
		const { container } = renderCard({
			resolvedPath: '/repo/a.ts',
			truncated: true,
			truncatedBy: 'lines',
			totalLines: 500,
			outputLines: 2,
		});
		const notes = Array.from(container.querySelectorAll('.ref-tool-card-note')).map(
			(node) => node.textContent ?? '',
		);
		expect(notes).toEqual(['解析路径：/repo/a.ts', '结果已截断：显示 2/500 行']);
	});

	it('无 details 时不占位', () => {
		const { container } = renderCard(undefined);
		expect(container.querySelector('.ref-tool-card-note')).toBeNull();
		expect(container.querySelector('.ref-result-card')).not.toBeNull();
	});

	it('非 read 结果即使有 details 也不渲染警告', () => {
		const { container } = renderCard({ resolvedPath: '/repo/a.ts' }, 'plain');
		expect(container.querySelector('.ref-tool-card-note')).toBeNull();
	});
});
