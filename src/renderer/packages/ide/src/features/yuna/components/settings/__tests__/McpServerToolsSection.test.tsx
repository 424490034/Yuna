/**
 * MCP 工具开关测试：工具列表渲染、自动批准切换与回滚、保存中禁用、只读 server、无工具不占位。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { McpServerToolsSection, type McpServerToolsSectionProps } from '../../../../../../../agent-chat/src/components/settings/McpServerToolsSection';
import type { McpToolDef } from '../../../../../../../agent-chat/src/types/mcpTypes';

/** 构造测试工具定义 */
function makeTool(name: string, description?: string): McpToolDef {
	return {
		name,
		description,
		inputSchema: { type: 'object', properties: {}, required: [] },
	};
}

/** 渲染工具区块 */
function renderSection(overrides: Partial<McpServerToolsSectionProps> = {}) {
	const props: McpServerToolsSectionProps = {
		tools: [makeTool('read_file', '读取文件'), makeTool('write_file', '写入文件')],
		autoApproveTools: ['read_file'],
		disabledTools: [],
		editable: true,
		onToggleTools: jest.fn().mockResolvedValue(undefined),
		...overrides,
	};
	return render(
		<I18nProvider>
			<McpServerToolsSection {...props} />
		</I18nProvider>,
	);
}

/** 展开工具列表 */
function expandTools(): void {
	fireEvent.click(screen.getByRole('button', { name: '2 个工具' }));
}

/** 获取指定工具的自动批准开关 */
function autoApproveSwitch(toolName: string): HTMLInputElement {
	return screen.getByLabelText(`${toolName} 自动批准`) as HTMLInputElement;
}

/** 获取指定工具的启用开关 */
function enableSwitch(toolName: string): HTMLInputElement {
	return screen.getByLabelText(`${toolName} 启用`) as HTMLInputElement;
}

describe('McpServerToolsSection', () => {
	it('无工具时不渲染占位区块', () => {
		const { container } = renderSection({ tools: [], autoApproveTools: [], disabledTools: [] });
		expect(container.querySelector('.ref-mcp-server-tools')).toBeNull();
		expect(screen.queryByText('0 个工具')).toBeNull();
	});

	it('展示真实工具数量与自动批准状态', () => {
		renderSection();
		expect(screen.getByRole('button', { name: '2 个工具' })).toBeInTheDocument();
		expandTools();

		expect(screen.getByText('read_file')).toBeInTheDocument();
		expect(screen.getByText('write_file')).toBeInTheDocument();
		expect(autoApproveSwitch('read_file')).toBeChecked();
		expect(autoApproveSwitch('write_file')).not.toBeChecked();
	});

	it('切换自动批准调用持久化回调并乐观更新', async () => {
		const onToggleTools = jest.fn().mockResolvedValue(undefined);
		renderSection({ onToggleTools });
		expandTools();

		fireEvent.click(autoApproveSwitch('write_file'));

		expect(onToggleTools).toHaveBeenCalledWith({ autoApproveTools: ['read_file', 'write_file'] });
		expect(autoApproveSwitch('write_file')).toBeChecked();
	});

	it('保存失败时回滚开关并展示错误提示', async () => {
		const onToggleTools = jest.fn().mockRejectedValue(new Error('update failed'));
		renderSection({ onToggleTools });
		expandTools();

		fireEvent.click(autoApproveSwitch('write_file'));
		expect(autoApproveSwitch('write_file')).toBeChecked();

		await waitFor(() => {
			expect(autoApproveSwitch('write_file')).not.toBeChecked();
		});
		expect(screen.getByText('工具设置更新失败，请重试。')).toBeInTheDocument();
	});

	it('保存进行中禁用开关，完成后恢复', async () => {
		let resolveSave: () => void = () => undefined;
		const onToggleTools = jest.fn(
			() =>
				new Promise<void>((resolve) => {
					resolveSave = resolve;
				}),
		);
		renderSection({ onToggleTools });
		expandTools();

		fireEvent.click(autoApproveSwitch('write_file'));
		await waitFor(() => {
			expect(autoApproveSwitch('write_file')).toBeDisabled();
		});

		resolveSave();
		await waitFor(() => {
			expect(autoApproveSwitch('write_file')).not.toBeDisabled();
		});
	});

	it('只读 server 的开关禁用且不触发回调', () => {
		const onToggleTools = jest.fn().mockResolvedValue(undefined);
		renderSection({ editable: false, onToggleTools });
		expandTools();

		expect(autoApproveSwitch('write_file')).toBeDisabled();
		expect(enableSwitch('read_file')).toBeDisabled();
		fireEvent.click(autoApproveSwitch('write_file'));
		expect(onToggleTools).not.toHaveBeenCalled();
	});

	it('切换工具启用状态调用持久化回调', async () => {
		const onToggleTools = jest.fn().mockResolvedValue(undefined);
		renderSection({ onToggleTools });
		expandTools();

		fireEvent.click(enableSwitch('read_file'));

		expect(onToggleTools).toHaveBeenCalledWith({ disabledTools: ['read_file'] });
		expect(enableSwitch('read_file')).not.toBeChecked();
	});
});
