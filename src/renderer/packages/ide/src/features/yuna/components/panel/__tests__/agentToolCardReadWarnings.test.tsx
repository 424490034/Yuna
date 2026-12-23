/** AgentToolCard read 警告接线：真实 details 渲染、无警告不占位、失败态保持原样。 */

import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ToolCallSegment } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import { AgentToolCard } from '../../../../../../../agent-chat/src/components/panel/AgentToolCard';

/** 渲染 read 工具卡 */
function renderReadCard(overrides: Partial<ToolCallSegment> = {}) {
	return render(
		<I18nProvider>
			<AgentToolCard
				segment={{
					type: 'tool_call',
					name: 'read',
					args: { path: 'a.ts' },
					result: 'body',
					success: true,
					...overrides,
				}}
			/>
		</I18nProvider>,
	);
}

describe('AgentToolCard read 警告', () => {
	it('真实 details 渲染头部解析路径与尾部截断警告', () => {
		const { container } = renderReadCard({
			readDetails: {
				resolvedPath: '/repo/a.ts',
				truncated: true,
				truncatedBy: 'lines',
				totalLines: 500,
				outputLines: 100,
				nextOffset: 101,
			},
		});
		const notes = Array.from(container.querySelectorAll('.ref-tool-card-note')).map(
			(node) => node.textContent ?? '',
		);
		expect(notes).toEqual([
			'解析路径：/repo/a.ts',
			'结果已截断：显示 100/500 行',
			'从 :101- 继续读取',
		]);
	});

	it('多 warning 全部展示', () => {
		const { container } = renderReadCard({
			readDetails: {
				resolvedPath: '/repo/a.ts',
				firstLineExceedsLimit: true,
				outputBytes: 2048,
				notes: ['kernel note'],
			},
		});
		const notes = Array.from(container.querySelectorAll('.ref-tool-card-note')).map(
			(node) => node.textContent ?? '',
		);
		expect(notes).toEqual(['解析路径：/repo/a.ts', '首行超过 2 KB 上限', 'kernel note']);
	});

	it('无 details 时不渲染警告占位', () => {
		const { container } = renderReadCard();
		expect(container.querySelector('.ref-tool-card-note')).toBeNull();
		expect(container.querySelector('.ref-tool-card-notes')).toBeNull();
	});

	it('失败态保持原有错误预览且不叠加警告', () => {
		const { container } = renderReadCard({
			success: false,
			result: '读取失败',
			readDetails: { resolvedPath: '/repo/a.ts', truncated: true, truncatedBy: 'lines' },
		});
		expect(container.querySelector('.ref-tool-card-note')).toBeNull();
		expect(container.querySelector('.ref-tool-card-error-preview')?.textContent).toBe('读取失败');
	});
});
