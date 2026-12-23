/**
 * AgentBottomTodoPanel 测试：计划项匹配后的完成度 tally、未匹配项 pending 展示与无计划回退。
 */
import { render } from '@testing-library/react';
import React from 'react';
import { createTranslate } from '../../../../../../../agent-chat/src/i18n';
import { AgentBottomTodoPanel, type AgentTodoItem } from '../../../../../../../agent-chat/src/components/panel/AgentBottomTodoPanel';

/** 中文本地化翻译函数 */
const t = createTranslate('zh-CN');

/** 折叠面板默认参数 */
const baseProps = {
	t,
	onToggle: () => {},
	layoutMode: 'overlay' as const,
};

/** 构造执行态 todo */
const todo = (
	id: string,
	content: string,
	status: AgentTodoItem['status']
): AgentTodoItem => ({ id, content, status });

describe('AgentBottomTodoPanel 计划匹配', () => {
	it('传入计划项时头部显示计划完成度 tally', () => {
		const { getByText } = render(
			<AgentBottomTodoPanel
				{...baseProps}
				todos={[todo('t1', '步骤一', 'completed')]}
				planItems={[
					{ id: 'p1', content: '步骤一' },
					{ id: 'p2', content: '步骤二' },
				]}
				isCollapsed
			/>
		);

		expect(getByText('完成 1/2')).not.toBeNull();
	});

	it('未匹配计划项按 pending 展示，已匹配项沿用真实状态', () => {
		const { container } = render(
			<AgentBottomTodoPanel
				{...baseProps}
				todos={[todo('t1', '步骤一', 'completed')]}
				planItems={[
					{ id: 'p1', content: '步骤一' },
					{ id: 'p2', content: '步骤二' },
				]}
				isCollapsed={false}
			/>
		);

		const items = Array.from(container.querySelectorAll('.ref-bottom-todo-item'));
		expect(items).toHaveLength(2);
		expect(items[0]!.textContent).toBe('步骤一');
		expect(items[0]!.classList.contains('is-done')).toBe(true);
		expect(items[1]!.textContent).toBe('步骤二');
		expect(items[1]!.classList.contains('is-done')).toBe(false);
		expect(items[1]!.querySelector('.ref-bottom-todo-spinner')).toBeNull();
	});

	it('未传计划项时沿用原有 todo 摘要', () => {
		const { getByText } = render(
			<AgentBottomTodoPanel
				{...baseProps}
				todos={[todo('t1', '步骤一', 'pending')]}
				isCollapsed
			/>
		);

		expect(getByText('共 1 个任务，已经完成 0 个')).not.toBeNull();
	});
});
