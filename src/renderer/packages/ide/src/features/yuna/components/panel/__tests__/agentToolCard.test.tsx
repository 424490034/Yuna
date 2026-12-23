/**
 * 工具卡失败展开测试：失败结果默认展开并显示错误预览，成功结果保持默认折叠。
 */
import { fireEvent, render } from '@testing-library/react';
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

/** 成功结果保持默认折叠 */
it('成功工具结果默认折叠结果区', () => {
	const { root } = renderCard(makeSegment({ result: '全部通过', success: true }));
	expect(root.querySelector('.ref-tool-card-header')?.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('.ref-tool-card-body')).toBeNull();
	expect(root.querySelector('.ref-tool-card-error-preview')).toBeNull();
});

/** 失败结果默认展开并显示错误预览 */
it('失败工具结果默认展开结果区并显示错误预览', () => {
	const error = '命令执行失败：退出码 1';
	const { root } = renderCard(makeSegment({ result: error, success: false }));
	expect(root.querySelector('.ref-tool-card-header')?.getAttribute('aria-expanded')).toBe('true');
	expect(root.querySelector('.ref-tool-card-body')?.textContent).toContain(error);
	expect(root.querySelector('.ref-tool-card-error-preview')?.textContent).toBe(error);
});

/** 流式 pending 落定为失败时自动展开 */
it('pending 落定为失败时自动展开结果区', () => {
	const { root, rerender } = renderCard(makeSegment());
	expect(root.querySelector('.ref-tool-card-header')?.getAttribute('aria-expanded')).toBe('false');
	rerender(
		<I18nProvider>
			<AgentToolCard segment={makeSegment({ result: '执行失败', success: false })} />
		</I18nProvider>,
	);
	expect(root.querySelector('.ref-tool-card-header')?.getAttribute('aria-expanded')).toBe('true');
	expect(root.querySelector('.ref-tool-card-body')?.textContent).toContain('执行失败');
});

/** 失败卡手动收起后错误预览仍常驻 */
it('失败卡收起后仍保留错误预览', () => {
	const { root } = renderCard(makeSegment({ result: '执行失败', success: false }));
	const head = root.querySelector<HTMLButtonElement>('.ref-tool-card-header');
	if (!head) {
		throw new Error('标题行未渲染');
	}
	fireEvent.click(head);
	expect(head.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('.ref-tool-card-body')).toBeNull();
	expect(root.querySelector('.ref-tool-card-error-preview')?.textContent).toBe('执行失败');
});

/** bash 执行结果 footer 展示状态、耗时与退出码 */
it('bash 卡展示执行结果 footer', () => {
	const { root } = renderCard(
		makeSegment({ result: 'ok', success: true, exitCode: 0, durationMs: 1500 }),
	);
	const footer = root.querySelector('.ref-tool-card-footer');
	expect(footer?.textContent).toContain('成功');
	expect(footer?.textContent).toContain('耗时 1.5s');
	expect(footer?.textContent).toContain('退出码 0');
});

/** 非 shell 工具不展示 footer */
it('非 shell 工具不渲染 footer', () => {
	const { root } = renderCard({
		type: 'tool_call',
		name: 'read_file',
		args: { path: 'a.ts' },
		result: 'ok',
		success: true,
		exitCode: 0,
		durationMs: 1500,
	});
	expect(root.querySelector('.ref-tool-card-footer')).toBeNull();
});
