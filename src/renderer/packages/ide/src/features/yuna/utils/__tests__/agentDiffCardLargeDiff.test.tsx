/**
 * AgentDiffCard 大 diff 接入测试：超过 worker 阈值时先渲染解析占位，
 * 解析完成后（测试环境无 Worker 时走主线程回退）展示完整行内容。
 */
import { render, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';

// info 文件图标模块依赖 react-dom/server，与卡片契约无关，替换为占位
jest.mock('../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({ FileTypeIcon: () => null }));

// info 折叠预算依赖 pretext 排版测量，测试中返回全量行数（不折叠）
jest.mock('../../../../../../agent-chat/src/utils/pretextLayout', () => ({
	countAgentDiffLinesForPreviewPx: jest.fn(() => 999999),
}));

import { AgentDiffCard } from '../../../../../../agent-chat/src/components/panel/AgentDiffCard';

describe('AgentDiffCard 大 diff 解析', () => {
	it('超过阈值时先渲染占位，随后异步展示内容', async () => {
		const lines = [
			'diff --git a/big.ts b/big.ts',
			'--- a/big.ts',
			'+++ b/big.ts',
			'@@ -1,1 +1,1 @@',
			'-old-line',
			'+big-marker-line',
		];
		while (lines.join('\n').length < 100 * 1024) {
			lines.push(' context padding context padding context padding');
		}
		const { container, queryByText } = render(
			<I18nProvider>
				<AgentDiffCard diff={lines.join('\n')} />
			</I18nProvider>
		);
		expect(queryByText('正在解析 diff…')).not.toBeNull();
		await waitFor(() => {
			expect(container.textContent).toContain('big-marker-line');
		});
	});
});
