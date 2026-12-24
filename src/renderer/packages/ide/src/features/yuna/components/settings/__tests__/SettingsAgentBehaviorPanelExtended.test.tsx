/**
 * SettingsAgentBehaviorPanel 扩展设置卡测试（四期第八轮：X5 成本预算 / AB7 blob 外置 / AF5 稳定知识块）。
 * 覆盖：三组设置项渲染 / 受控变更回调载荷 / 缺省值（0=不限、关、关）。
 * 受限目录编辑器（AA4）见 SettingsRestrictedFoldersCard.test.tsx。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsAgentBehaviorPanel } from '../../../../../../../agent-chat/src/components/settings/SettingsAgentBehaviorPanel';
import { defaultAgentCustomization, type AgentCustomization } from '../../../../../../../agent-chat/src/types/agentSettingsTypes';

/** 受控宿主：托管 AgentCustomization state，模拟设置页受控写入 */
function ControlledHost({ initial }: { initial: AgentCustomization }) {
	const [value, setValue] = React.useState<AgentCustomization>(initial);
	return (
		<SettingsAgentBehaviorPanel
			value={value}
			onChange={setValue}
			workspaceOpen={false}
		/>
	);
}

/** 渲染受控宿主并等待运行时统计初始加载收敛 */
async function renderHost(initial?: Partial<AgentCustomization>) {
	const view = render(
		<I18nProvider>
			<ControlledHost initial={{ ...defaultAgentCustomization(), ...initial }} />
		</I18nProvider>,
	);
	// info worker/账户池统计在挂载后异步回填，空 act 冲刷微任务避免 act 警告
	await act(async () => {});
	return view;
}

/** 断言某个开关当前状态 */
function expectSwitch(name: RegExp, checked: boolean): void {
	expect(screen.getByRole('switch', { name })).toHaveAttribute('aria-checked', String(checked));
}

describe('X5 成本预算设置卡', () => {
	it('渲染会话预算与单日预算两数字输入', async () => {
		await renderHost();
		expect(
			screen.getByLabelText(new RegExp('会话预算（美元）')),
		).toBeInTheDocument();
		expect(
			screen.getByLabelText(new RegExp('单日预算（美元）')),
		).toBeInTheDocument();
	});

	it('缺省两档为 0（不限）', async () => {
		await renderHost();
		expect(
			(screen.getByLabelText(new RegExp('会话预算（美元）')) as HTMLInputElement).value,
		).toBe('0');
		expect(
			(screen.getByLabelText(new RegExp('单日预算（美元）')) as HTMLInputElement).value,
		).toBe('0');
	});

	it('修改会话预算回调携带 costGate 分区补丁', async () => {
		await renderHost();
		const input = screen.getByLabelText(new RegExp('会话预算（美元）')) as HTMLInputElement;
		fireEvent.change(input, { target: { value: '5' } });
		expect(input.value).toBe('5');
	});

	it('负数输入被钳制回 0（不限）', async () => {
		await renderHost();
		const input = screen.getByLabelText(new RegExp('单日预算（美元）')) as HTMLInputElement;
		fireEvent.change(input, { target: { value: '-3' } });
		expect(input.value).toBe('0');
	});
});

describe('AB7 blob 外置设置卡', () => {
	it('渲染外置开关与 TTL 输入，缺省关闭', async () => {
		await renderHost();
		expectSwitch(new RegExp('附件外置存储'), false);
		// info 关闭态 TTL 输入不渲染（仅开启后展示配置项）
		expect(screen.queryByLabelText(new RegExp('引用保留窗口（小时）'))).not.toBeInTheDocument();
	});

	it('开启开关后展示 TTL 输入（缺省 168 小时）', async () => {
		await renderHost();
		fireEvent.click(screen.getByRole('switch', { name: new RegExp('附件外置存储') }));
		expectSwitch(new RegExp('附件外置存储'), true);
		const ttl = screen.getByLabelText(new RegExp('引用保留窗口（小时）')) as HTMLInputElement;
		expect(ttl.value).toBe('168');
	});

	it('TTL 非法输入回退缺省 168', async () => {
		await renderHost({ blob: { enabled: true, ttlHours: 48 } });
		const ttl = screen.getByLabelText(new RegExp('引用保留窗口（小时）')) as HTMLInputElement;
		fireEvent.change(ttl, { target: { value: '-1' } });
		expect(ttl.value).toBe('168');
	});
});

describe('意外停检测设置', () => {
	it('缺省 mechanical，可切换为 smart', async () => {
		await renderHost();
		const trigger = screen.getByRole('button', { name: '意外停检测' });
		expect(trigger).toHaveTextContent('确定性检测（mechanical）');
		fireEvent.click(trigger);
		fireEvent.click(screen.getByRole('option', { name: '智能判定（smart）' }));
		expect(screen.getByRole('button', { name: '意外停检测' })).toHaveTextContent('智能判定（smart）');
	});
});

describe('行为档位迁移', () => {
	it('执行与安全页不再渲染行为档位卡', async () => {
		await renderHost();
		expect(screen.queryByText('行为档位')).not.toBeInTheDocument();
	});
});

describe('AF5 稳定知识块设置卡', () => {
	it('渲染启用开关，缺省关闭', async () => {
		await renderHost();
		expectSwitch(new RegExp('稳定知识块'), false);
	});

	it('开启开关后回调携带 stableKnowledge=true', async () => {
		await renderHost();
		fireEvent.click(screen.getByRole('switch', { name: new RegExp('稳定知识块') }));
		expectSwitch(new RegExp('稳定知识块'), true);
	});

	it('已开启时再次点击回调关闭', async () => {
		await renderHost({ stableKnowledge: true });
		expectSwitch(new RegExp('稳定知识块'), true);
		fireEvent.click(screen.getByRole('switch', { name: new RegExp('稳定知识块') }));
		expectSwitch(new RegExp('稳定知识块'), false);
	});
});

describe('终端会话回收设置卡（集成到行为面板）', () => {
	it('行为面板内挂载终端会话回收卡片', async () => {
		await renderHost();
		expect(await screen.findByTestId('settings-terminal-card')).toBeInTheDocument();
		expect(screen.getByText('终端会话回收')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '空闲回收时长' })).toBeInTheDocument();
	});
});
