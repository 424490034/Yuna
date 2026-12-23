import { useMemo, useState, type ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Select } from 'antd';
import { getYunaPopupContainer } from '../../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { YunaScopedPortal } from '../../../../../../../agent-chat/src/utils/YunaScopedPortal';
import { createTranslate, I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { AgentCommandPermissionDropdown } from '../../../../../../../agent-chat/src/components/panel/AgentCommandPermissionDropdown';
import { AgentFirstChunkGateDialog } from '../../../../../../../agent-chat/src/components/panel/AgentFirstChunkGateDialog';

// 作用域包裹器：模拟主应用 YunaScope 的类名容器
function ScopeHarness({ children }: { children: ReactNode }) {
	return <div className="yuna-scope">{children}</div>;
}

// 受控 Select 探针：打开下拉后由 helper 决定挂载容器
function SelectProbe() {
	const options = useMemo(() => [{ value: 'a', label: '选项 A' }], []);
	return <Select open options={options} getPopupContainer={getYunaPopupContainer} />;
}

// 命令权限下拉受控探针
function PermissionProbe() {
	const [value, setValue] = useState<'always' | 'rules' | 'ask_every_time'>('rules');
	return (
		<AgentCommandPermissionDropdown
			value={value}
			onChange={setValue}
			alwaysLabel="始终允许"
			rulesLabel="按规则"
			askEveryTimeLabel="每次询问"
			ariaLabel="命令权限"
		/>
	);
}

describe('YunaScopedPortal', () => {
	// 作用域内渲染时 portal 内容挂载到 .yuna-scope
	it('挂载到最近的 .yuna-scope 容器', () => {
		render(
			<ScopeHarness>
				<YunaScopedPortal>
					<div data-testid="portal-child" />
				</YunaScopedPortal>
			</ScopeHarness>
		);

		const child = screen.getByTestId('portal-child');
		expect(child.closest('.yuna-scope')).not.toBeNull();
	});

	// 无作用域时保持原有 body 挂载行为
	it('找不到作用域时回退 body', () => {
		render(
			<YunaScopedPortal>
				<div data-testid="portal-child-outside" />
			</YunaScopedPortal>
		);

		const child = screen.getByTestId('portal-child-outside');
		expect(child.parentElement).toBe(document.body);
	});
});

describe('面板弹层作用域挂载', () => {
	// antd Select 走 getPopupContainer，弹层父链命中 .yuna-scope
	it('Select 下拉挂载到 .yuna-scope', () => {
		render(
			<ScopeHarness>
				<SelectProbe />
			</ScopeHarness>
		);

		const dropdown = document.querySelector('.ant-select-dropdown');
		expect(dropdown).not.toBeNull();
		expect(dropdown?.closest('.yuna-scope')).not.toBeNull();
	});

	// 面板内命令权限下拉弹层挂载到 .yuna-scope
	it('命令权限下拉挂载到 .yuna-scope', () => {
		const { container } = render(
			<ScopeHarness>
				<PermissionProbe />
			</ScopeHarness>
		);

		fireEvent.click(screen.getByRole('button', { name: '命令权限' }));

		const menu = container.querySelector('.ref-command-permission-menu');
		expect(menu).not.toBeNull();
		expect(menu?.closest('.yuna-scope')).not.toBeNull();
	});

	// 首包预警弹窗挂载到 .yuna-scope
	it('首包预警弹窗挂载到 .yuna-scope', () => {
		const t = createTranslate('zh-CN');
		render(
			<ScopeHarness>
				<I18nProvider>
					<AgentFirstChunkGateDialog
						open
						payload={{ gateId: 'gate-1', warnMs: 30000, terminateMs: 120000 }}
						onContinue={jest.fn()}
						onStop={jest.fn()}
						title={t('agent.firstChunkGate.title')}
						body={t('agent.firstChunkGate.body')}
						continueLabel={t('agent.firstChunkGate.continue')}
						stopLabel={t('agent.firstChunkGate.stop')}
					/>
				</I18nProvider>
			</ScopeHarness>
		);

		const overlay = document.querySelector('.ref-tool-approval-overlay');
		expect(overlay).not.toBeNull();
		expect(overlay?.closest('.yuna-scope')).not.toBeNull();
	});
});
