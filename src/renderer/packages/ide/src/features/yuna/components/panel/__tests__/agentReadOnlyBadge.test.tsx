/**
 * AgentReadOnlyBadge 只读会话徽标测试：渲染传入文案；纯展示组件随调用方条件挂载
 */
import { render } from '@testing-library/react';
import React from 'react';
import { AgentReadOnlyBadge } from '../../../../../../../agent-chat/src/components/panel/AgentReadOnlyBadge';

describe('AgentReadOnlyBadge', () => {
	it('渲染传入的徽标文案', () => {
		const { getByText } = render(<AgentReadOnlyBadge label="只读" />);
		expect(getByText('只读')).not.toBeNull();
	});

	it('文案为空串时不渲染可见文本', () => {
		const { container } = render(<AgentReadOnlyBadge label="" />);
		expect(container.textContent).toBe('');
	});
});
