/**
 * MCP 添加向导阶段条与审查摘要组件测试
 * 覆盖：6 段阶段条三态渲染、右侧 n/6 计数、审查摘要真实值与密钥掩码。
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { McpWizardReview, McpWizardStageBar } from '../../../../../../../agent-chat/src/components/settings/McpWizardChrome';
import type { McpServerConfig } from '../../../../../../../agent-chat/src/types/mcpTypes';

/** 构造测试用 MCP 配置 */
function makeConfig(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
	return {
		id: 'ide.test-server',
		name: 'Filesystem',
		enabled: true,
		transport: 'stdio',
		command: 'npx',
		args: ['-y', 'pkg'],
		env: { API_KEY: 'super-secret' },
		...(overrides as Partial<McpServerConfig>),
	};
}

describe('McpWizardStageBar', () => {
	it('渲染 6 段阶段条并标记当前/完成/未开始', () => {
		const { container } = render(
			<I18nProvider>
				<McpWizardStageBar stepIndex={2} />
			</I18nProvider>,
		);

		expect(container.querySelectorAll('.ref-mcp-wizard-stage')).toHaveLength(6);
		expect(container.querySelectorAll('.ref-mcp-wizard-stage--completed')).toHaveLength(2);
		expect(container.querySelectorAll('.ref-mcp-wizard-stage--current')).toHaveLength(1);
		expect(container.querySelectorAll('.ref-mcp-wizard-stage--pending')).toHaveLength(3);
		expect(screen.getByText('3/6')).toBeInTheDocument();
	});
});

describe('McpWizardReview', () => {
	it('展示真实配置值并以掩码替代密钥', () => {
		render(
			<I18nProvider>
				<McpWizardReview config={makeConfig()} />
			</I18nProvider>,
		);

		expect(screen.getByText('Filesystem')).toBeInTheDocument();
		expect(screen.getByText('npx -y pkg')).toBeInTheDocument();
		expect(screen.getByText('API_KEY=••••••')).toBeInTheDocument();
		expect(screen.getByText('IDE 专属')).toBeInTheDocument();
		expect(screen.queryByText('super-secret')).toBeNull();
	});

	it('空字段回落到未设置占位', () => {
		render(
			<I18nProvider>
				<McpWizardReview config={makeConfig({ name: '', command: '', args: [], env: {} })} />
			</I18nProvider>,
		);

		// 名称、命令、鉴权三个空值均显示占位
		expect(screen.getAllByText('未设置').length).toBeGreaterThanOrEqual(3);
	});
});
