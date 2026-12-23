// info DebugVariableTree 单测：递归渲染、预加载展开、惰性展开触发

import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { messagesZhCN } from '../../../../../../../agent-chat/src/i18n/messages.zh-CN';
import type { DapVariableNode } from '../../../../../../../agent-chat/src/apis/dap';
import { DebugVariableTree } from '../DebugVariableTree';

/** 渲染变量树 */
function renderTree(nodes: DapVariableNode[], onExpand: jest.Mock, expandingReference: number | null = null) {
	return render(
		<I18nProvider>
			<DebugVariableTree nodes={nodes} expandingReference={expandingReference} onExpand={onExpand} />
		</I18nProvider>,
	);
}

describe('DebugVariableTree', () => {
	it('渲染已有子节点（默认展开）', () => {
		const nodes: DapVariableNode[] = [
			{
				name: 'obj',
				value: '{...}',
				type: 'dict',
				variablesReference: 1,
				children: [{ name: 'x', value: '42', type: 'int', variablesReference: 0 }],
			},
		];
		const { getByText } = renderTree(nodes, jest.fn());
		expect(getByText('obj')).toBeTruthy();
		expect(getByText('x')).toBeTruthy();
		expect(getByText('42')).toBeTruthy();
	});

	it('无子节点时点击展开触发 onExpand', () => {
		const onExpand = jest.fn();
		const nodes: DapVariableNode[] = [{ name: 'obj', value: '{...}', variablesReference: 7 }];
		const { getByRole } = renderTree(nodes, onExpand);
		getByRole('button', { name: 'obj' }).click();
		expect(onExpand).toHaveBeenCalledWith(7);
	});

	it('空树展示空态', () => {
		const { getByText } = renderTree([], jest.fn());
		// info 文案取 zh-CN 词典真值（Provider 缺省 zh-CN）
		expect(getByText(messagesZhCN['agent.debug.noVariables'])).toBeTruthy();
	});
});
