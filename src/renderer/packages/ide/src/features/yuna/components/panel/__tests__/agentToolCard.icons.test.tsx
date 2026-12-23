/**
 * 工具卡类别图标与状态点测试。
 * 覆盖：类别图标文案、未知类别回退、状态点三态、aria/title、不渲染重复图标。
 */
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ToolCallSegment } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import { AgentToolCard } from '../../../../../../../agent-chat/src/components/panel/AgentToolCard';

/** 构造工具调用段（默认 Bash） */
function makeSegment(overrides: Partial<ToolCallSegment> = {}): ToolCallSegment {
	return {
		type: 'tool_call',
		name: 'Bash',
		args: { command: 'pnpm test' },
		...overrides,
	};
}

/** 渲染工具卡并返回根节点与查询函数 */
function renderCard(segment: ToolCallSegment) {
	const utils = render(
		<I18nProvider>
			<AgentToolCard segment={segment} />
		</I18nProvider>,
	);
	const root = utils.container.querySelector<HTMLElement>('.ref-tool-card');
	if (!root) {
		throw new Error('工具卡根节点未渲染');
	}
	return { ...utils, root };
}

/** 类别图标按工具名展示对应文案 */
it('工具卡头部展示类别图标与 aria-label', () => {
	const { root } = renderCard(makeSegment({ name: 'read_file', args: { path: 'a.ts' } }));
	const icons = root.querySelectorAll('.ref-tool-card-icon');
	expect(icons).toHaveLength(1);
	const icon = icons[0] as SVGElement;
	expect(icon.getAttribute('aria-label')).toBe('读取');
	expect(icon.querySelector('title')?.textContent).toBe('读取');
});

/** 未知工具回退默认类别图标 */
it('未知工具回退默认类别图标', () => {
	const { root } = renderCard(makeSegment({ name: 'future_tool', args: {} }));
	const icon = root.querySelector('.ref-tool-card-icon');
	expect(icon?.getAttribute('aria-label')).toBe('工具');
});

/** 同一工具卡只渲染一个类别图标 */
it('工具卡不重复渲染类别图标', () => {
	const { root } = renderCard(makeSegment({ result: 'ok', success: true }));
	expect(root.querySelectorAll('.ref-tool-card-icon')).toHaveLength(1);
});

/** 成功结果展示成功色状态点 */
it('成功结果展示成功状态点', () => {
	const { root } = renderCard(
		makeSegment({ result: 'ok', success: true, exitCode: 0, durationMs: 10 }),
	);
	const dot = root.querySelector('.ref-tool-card-status-dot--ok');
	expect(dot).not.toBeNull();
	expect(dot?.getAttribute('aria-label')).toBe('成功');
	expect(dot?.getAttribute('title')).toBe('成功');
});

/** 退出码非零展示失败色状态点 */
it('退出码非零展示失败状态点', () => {
	const { root } = renderCard(
		makeSegment({ result: 'boom', success: true, exitCode: 1, durationMs: 10 }),
	);
	const dot = root.querySelector('.ref-tool-card-status-dot--err');
	expect(dot).not.toBeNull();
	expect(dot?.getAttribute('aria-label')).toBe('失败');
});

/** 超时展示超时色状态点 */
it('超时展示超时状态点', () => {
	const { root } = renderCard(
		makeSegment({ result: 'timeout', success: false, exitCode: 0, timedOut: true }),
	);
	const dot = root.querySelector('.ref-tool-card-status-dot--timeout');
	expect(dot).not.toBeNull();
	expect(dot?.getAttribute('aria-label')).toBe('超时');
});

/** 等待中展示 spinner，不渲染状态点 */
it('等待中展示 spinner 而非状态点', () => {
	const { root } = renderCard(makeSegment());
	expect(root.querySelector('.ref-tool-card-spinner')).not.toBeNull();
	expect(root.querySelector('.ref-tool-card-status-dot')).toBeNull();
});
