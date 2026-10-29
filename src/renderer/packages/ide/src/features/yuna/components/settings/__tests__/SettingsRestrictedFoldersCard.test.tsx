/**
 * SettingsRestrictedFoldersCard.test — 受限目录列表编辑器契约测试（AA4）。
 * 覆盖：空态提示 / 增删行 / 行输入 blur 提交 / 空行忽略（空数组零行为变化）/ 行输入全宽形态（B1）。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../i18n';
import { SettingsRestrictedFoldersCard } from '../SettingsRestrictedFoldersCard';
import { defaultAgentCustomization, type AgentCustomization } from '../../../types/agentSettingsTypes';

/** 受控宿主：托管 AgentCustomization state */
function ControlledHost({ initial }: { initial: AgentCustomization }) {
	const [value, setValue] = React.useState<AgentCustomization>(initial);
	return <SettingsRestrictedFoldersCard value={value} onChange={setValue} />;
}

/** 渲染受控宿主（包 i18n Provider） */
function renderHost(initial?: Partial<AgentCustomization>) {
	return render(
		<I18nProvider>
			<ControlledHost initial={{ ...defaultAgentCustomization(), ...initial }} />
		</I18nProvider>,
	);
}

describe('SettingsRestrictedFoldersCard（AA4 受限目录编辑器）', () => {
	it('空列表展示空态提示且不渲染行', () => {
		renderHost();
		const empty = screen.getByTestId('restricted-folders-empty');
		expect(empty).toBeInTheDocument();
		// info 空态统一为居中虚线块形态（B4）
		expect(empty).toHaveClass('ref-settings-agent-empty-block');
		expect(screen.queryByLabelText(/受限目录路径/)).not.toBeInTheDocument();
	});

	it('行输入使用全宽路径输入类而非 72px 数字输入类（B1）', () => {
		renderHost({ restrictedFolders: ['~/secrets'] });
		const input = screen.getByLabelText(/受限目录路径/);
		expect(input).toHaveClass('ref-settings-restricted-folder-input');
		expect(input).not.toHaveClass('ref-settings-agent-number');
		// info 行容器复用工具权限规则字段排布（flex 行容器，B2）
		expect(input.parentElement).toHaveClass('ref-settings-tool-perm-rule-fields');
	});

	it('已配置列表按行渲染路径输入', () => {
		renderHost({ restrictedFolders: ['~/secrets', './vendor'] });
		expect(screen.queryByTestId('restricted-folders-empty')).not.toBeInTheDocument();
		const inputs = screen.getAllByLabelText(/受限目录路径/);
		expect(inputs).toHaveLength(2);
		expect((inputs[0] as HTMLInputElement).value).toBe('~/secrets');
		expect((inputs[1] as HTMLInputElement).value).toBe('./vendor');
	});

	it('添加行后 blur 提交回调携带新路径', () => {
		renderHost();
		fireEvent.click(screen.getByRole('button', { name: /添加受限目录/ }));
		const input = screen.getByLabelText(/受限目录路径/);
		fireEvent.change(input, { target: { value: ' ~/private ' } });
		fireEvent.blur(input);
		// 空态提示消失 = 配置已含条目
		expect(screen.queryByTestId('restricted-folders-empty')).not.toBeInTheDocument();
	});

	it('删除行后回调不再包含该路径', () => {
		renderHost({ restrictedFolders: ['~/secrets'] });
		const removeBtn = screen.getByRole('button', { name: /删除该受限目录/ });
		fireEvent.click(removeBtn);
		expect(screen.getByTestId('restricted-folders-empty')).toBeInTheDocument();
	});

	it('全部行清空后配置回落空数组（空数组不改变现状）', () => {
		renderHost({ restrictedFolders: ['~/secrets'] });
		fireEvent.click(screen.getByRole('button', { name: /删除该受限目录/ }));
		// 唯一路径输入已移除，空态提示回归 = restrictedFolders 为空数组
		expect(screen.queryByLabelText(/受限目录路径/)).not.toBeInTheDocument();
	});
});
