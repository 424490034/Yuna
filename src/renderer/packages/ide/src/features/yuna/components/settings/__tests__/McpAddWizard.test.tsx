/**
 * MCP 添加向导集成测试（渲染真实编辑表单）
 * 覆盖：阶段推进与校验、审查摘要真实值/密钥掩码、返回上一步修改、保存 loading/禁用、取消。
 */

import { useCallback, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { McpServerEditForm } from '../../../../../../../agent-chat/src/components/settings/SettingsMcpPanel';
import type { McpServerConfig } from '../../../../../../../agent-chat/src/types/mcpTypes';

/** 构造测试用 MCP 配置 */
function makeConfig(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
	return {
		id: 'ide.test-server',
		name: '',
		enabled: true,
		transport: 'stdio',
		command: '',
		args: [],
		env: {},
		...(overrides as Partial<McpServerConfig>),
	};
}

/** 受控向导宿主：onSave 触发后模拟父级把 isSaving 置为真 */
function WizardHarness({
	initial,
	onSave,
	onCancel,
}: {
	initial: McpServerConfig;
	onSave: () => void;
	onCancel: () => void;
}) {
	const [config, setConfig] = useState<McpServerConfig>(initial);
	const [saving, setSaving] = useState(false);

	// 点击保存：进入保存中并通知父级
	const handleSave = useCallback(() => {
		setSaving(true);
		onSave();
	}, [onSave]);

	return (
		<McpServerEditForm
			config={config}
			onChange={setConfig}
			onSave={handleSave}
			onCancel={onCancel}
			isNew
			wizard
			isSaving={saving}
		/>
	);
}

/** 渲染向导 */
function renderWizard(initial: McpServerConfig, onSave = jest.fn(), onCancel = jest.fn()) {
	return render(
		<I18nProvider>
			<WizardHarness initial={initial} onSave={onSave} onCancel={onCancel} />
		</I18nProvider>,
	);
}

/** 点击当前步的“继续” */
function clickNext(): void {
	fireEvent.click(screen.getByRole('button', { name: '继续' }));
}

/** 从第一步连续前进到保存前审查 */
function advanceToReview(times: number): void {
	for (let i = 0; i < times; i += 1) {
		clickNext();
	}
}

describe('McpServerEditForm 添加向导', () => {
	it('阶段条随表单状态推进，名称未填时禁止继续', () => {
		const { container } = renderWizard(makeConfig({ name: '' }));
		const nameInput = screen.getByPlaceholderText('我的 MCP 服务器');

		expect(container.querySelectorAll('.ref-mcp-wizard-stage')).toHaveLength(6);
		expect(container.querySelector('.ref-mcp-wizard-stage--current')).toHaveTextContent('1');
		expect(screen.getByRole('button', { name: '继续' })).toBeDisabled();

		fireEvent.change(nameInput, { target: { value: 'Filesystem' } });
		expect(screen.getByRole('button', { name: '继续' })).not.toBeDisabled();

		clickNext();
		expect(container.querySelectorAll('.ref-mcp-wizard-stage--completed')).toHaveLength(1);
		expect(container.querySelector('.ref-mcp-wizard-stage--current')).toHaveTextContent('2');
	});

	it('审查摘要展示真实配置值、密钥掩码，并支持返回上一步修改', () => {
		renderWizard(
			makeConfig({
				name: 'Filesystem',
				command: 'npx',
				args: ['-y', 'pkg'],
				env: { API_KEY: 'super-secret' },
			}),
		);

		advanceToReview(5);

		expect(screen.getByText('保存前审查')).toBeInTheDocument();
		expect(screen.getByText('配置摘要')).toBeInTheDocument();
		expect(screen.getByText('Filesystem')).toBeInTheDocument();
		expect(screen.getByText('npx -y pkg')).toBeInTheDocument();
		expect(screen.getByText('API_KEY=••••••')).toBeInTheDocument();
		expect(screen.getByText('IDE 专属')).toBeInTheDocument();
		expect(screen.queryByText('super-secret')).toBeNull();

		// 返回上一步三步回到连接步
		fireEvent.click(screen.getByRole('button', { name: '上一步' }));
		fireEvent.click(screen.getByRole('button', { name: '上一步' }));
		fireEvent.click(screen.getByRole('button', { name: '上一步' }));

		const commandInput = screen.getByPlaceholderText('npx') as HTMLInputElement;
		expect(commandInput.value).toBe('npx');
		fireEvent.change(commandInput, { target: { value: 'node' } });

		// 再次前进到审查，命令已更新
		advanceToReview(3);
		expect(screen.getByText('node -y pkg')).toBeInTheDocument();
	});

	it('保存中按钮 loading/禁用，取消与上一步同步禁用', () => {
		const onSave = jest.fn();
		renderWizard(makeConfig({ name: 'Filesystem', command: 'npx' }), onSave);

		advanceToReview(5);
		fireEvent.click(screen.getByRole('button', { name: '保存' }));

		expect(onSave).toHaveBeenCalledTimes(1);
		expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '上一步' })).toBeDisabled();
	});

	it('取消触发父级回调', () => {
		const onCancel = jest.fn();
		renderWizard(makeConfig({ name: 'Filesystem' }), jest.fn(), onCancel);

		fireEvent.click(screen.getByRole('button', { name: '取消' }));
		expect(onCancel).toHaveBeenCalledTimes(1);
	});
});
