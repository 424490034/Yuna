/**
 * SettingsCompactionThresholdsCard.test — 按模型压缩阈值覆盖设置卡契约测试（技术债 #9）。
 * 覆盖：空态提示 / 已配置条目渲染 / 增删行 / 开关切换 / 保存载荷（非法行剔除 + 数字钳制）/ 保存 loading。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../i18n';
import { SettingsCompactionThresholdsCard } from '../SettingsCompactionThresholdsCard';
import {
	defaultAgentCustomization,
	type AgentCompactionModelThresholdsSettings,
	type AgentCustomization,
} from '../../../types/agentSettingsTypes';

/** 受控宿主：托管 AgentCustomization state */
function ControlledHost({ initial }: { initial: AgentCustomization }) {
	const [value, setValue] = React.useState<AgentCustomization>(initial);
	return <SettingsCompactionThresholdsCard value={value} onChange={setValue} />;
}

/** 渲染受控宿主（包 i18n Provider） */
function renderHost(initial?: Partial<AgentCustomization>) {
	return render(
		<I18nProvider>
			<ControlledHost initial={{ ...defaultAgentCustomization(), ...initial }} />
		</I18nProvider>,
	);
}

/** 渲染 spy 宿主：捕获 onChange 载荷断言保存内容 */
function renderSpyHost(initial: AgentCustomization, onChange: (next: AgentCustomization) => void) {
	return render(
		<I18nProvider>
			<SettingsCompactionThresholdsCard value={initial} onChange={onChange} />
		</I18nProvider>,
	);
}

/** 构造覆盖分区（enabled 缺省 false） */
function thresholds(partial: Partial<AgentCompactionModelThresholdsSettings>): AgentCompactionModelThresholdsSettings {
	return { enabled: false, entries: [], ...partial };
}

describe('SettingsCompactionThresholdsCard（按模型压缩阈值覆盖）', () => {
	it('缺省渲染空态提示且不渲染条目输入', () => {
		renderHost();
		expect(screen.getByTestId('compaction-thresholds-empty')).toBeInTheDocument();
		expect(screen.queryByLabelText(/模型匹配键/)).not.toBeInTheDocument();
	});

	it('已配置条目按行渲染三个字段输入', () => {
		renderHost({
			compactionModelThresholds: thresholds({
				enabled: true,
				entries: [{ match: 'claude-sonnet-4', threshold: 128000, fixedTokens: 64000 }],
			}),
		});
		expect(screen.queryByTestId('compaction-thresholds-empty')).not.toBeInTheDocument();
		expect((screen.getByLabelText(/模型匹配键/) as HTMLInputElement).value).toBe('claude-sonnet-4');
		expect((screen.getByLabelText(/基础窗口（tokens）/) as HTMLInputElement).value).toBe('128000');
		expect((screen.getByLabelText(/固定阈值（tokens）/) as HTMLInputElement).value).toBe('64000');
	});

	it('覆盖开关切换即时更新受控状态', () => {
		renderHost();
		const toggle = screen.getByRole('switch', { name: /启用按模型阈值覆盖/ });
		expect(toggle).toHaveAttribute('aria-checked', 'false');
		fireEvent.click(toggle);
		expect(screen.getByRole('switch', { name: /启用按模型阈值覆盖/ })).toHaveAttribute('aria-checked', 'true');
	});

	it('添加行并填写后保存，载荷携带合法条目（数字向下取整）', async () => {
		const onChange = jest.fn();
		renderSpyHost(defaultAgentCustomization(), onChange);
		fireEvent.click(screen.getByRole('button', { name: /添加条目/ }));
		fireEvent.change(screen.getByLabelText(/模型匹配键/), { target: { value: ' anthropic/claude-* ' } });
		fireEvent.change(screen.getByLabelText(/基础窗口（tokens）/), { target: { value: '64000.7' } });
		fireEvent.change(screen.getByLabelText(/固定阈值（tokens）/), { target: { value: '32000' } });
		fireEvent.click(screen.getByRole('button', { name: /保存/ }));
		await waitFor(() => expect(onChange).toHaveBeenCalled());
		const payload = onChange.mock.calls[0][0] as AgentCustomization;
		expect(payload.compactionModelThresholds).toEqual(
			thresholds({ entries: [{ match: 'anthropic/claude-*', threshold: 64000, fixedTokens: 32000 }] }),
		);
	});

	it('保存剔除非法行（空匹配键与数字全空行）', async () => {
		const onChange = jest.fn();
		renderSpyHost(defaultAgentCustomization(), onChange);
		fireEvent.click(screen.getByRole('button', { name: /添加条目/ }));
		fireEvent.click(screen.getByRole('button', { name: /添加条目/ }));
		const matches = screen.getAllByLabelText(/模型匹配键/);
		fireEvent.change(matches[0]!, { target: { value: '  ' } });
		fireEvent.change(screen.getAllByLabelText(/基础窗口（tokens）/)[0]!, { target: { value: '64000' } });
		// info 第二行仅填匹配键、数字全空 → 保存时剔除
		fireEvent.change(matches[1]!, { target: { value: 'gpt-4o' } });
		fireEvent.click(screen.getByRole('button', { name: /保存/ }));
		await waitFor(() => expect(onChange).toHaveBeenCalled());
		const payload = onChange.mock.calls[0][0] as AgentCustomization;
		expect(payload.compactionModelThresholds).toEqual(thresholds({ entries: [] }));
	});

	it('负数与非有限数字段被钳制剔除（行非法则整行剔除）', async () => {
		const onChange = jest.fn();
		renderSpyHost(defaultAgentCustomization(), onChange);
		fireEvent.click(screen.getByRole('button', { name: /添加条目/ }));
		fireEvent.change(screen.getByLabelText(/模型匹配键/), { target: { value: 'gpt-4o' } });
		fireEvent.change(screen.getByLabelText(/基础窗口（tokens）/), { target: { value: '-5' } });
		fireEvent.change(screen.getByLabelText(/固定阈值（tokens）/), { target: { value: '0' } });
		fireEvent.click(screen.getByRole('button', { name: /保存/ }));
		await waitFor(() => expect(onChange).toHaveBeenCalled());
		const payload = onChange.mock.calls[0][0] as AgentCustomization;
		expect(payload.compactionModelThresholds).toEqual(thresholds({ entries: [] }));
	});

	it('删除行后空态提示回归（载荷不含该条目）', async () => {
		renderHost({
			compactionModelThresholds: thresholds({ entries: [{ match: 'claude-sonnet-4', threshold: 128000 }] }),
		});
		fireEvent.click(screen.getByRole('button', { name: /删除该条目/ }));
		expect(screen.getByTestId('compaction-thresholds-empty')).toBeInTheDocument();
		expect(screen.queryByLabelText(/模型匹配键/)).not.toBeInTheDocument();
	});

	it('保存期间按钮进入 loading 态并在反馈窗口后恢复', async () => {
		renderHost();
		const saveBtn = screen.getByRole('button', { name: /保存/ });
		fireEvent.click(saveBtn);
		expect(screen.getByRole('button', { name: /保存中…/ })).toBeDisabled();
		await waitFor(() => expect(screen.getByRole('button', { name: /^保存$/ })).toBeEnabled(), { timeout: 2000 });
	});
});
