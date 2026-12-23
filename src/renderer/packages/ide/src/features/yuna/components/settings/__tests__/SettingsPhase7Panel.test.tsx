/**
 * SettingsPhase7Panel.test — 七期能力设置面板契约测试。
 *
 * 覆盖：分区与字段渲染、开关/数字/枚举编辑、保存/重置/恢复默认、
 *      脏状态、加载状态与错误反馈。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { UsePhase7SettingsState } from '../../../../../../../agent-chat/src/hooks/usePhase7Settings';
import {
	PHASE7_SETTINGS_DEFAULT_VALUES,
	PHASE7_SETTINGS_FIELDS,
	PHASE7_SETTINGS_SECTIONS,
	buildPhase7SettingsFromForm,
} from '../../../../../../../agent-chat/src/vendor/renderer/src/services/phase7SettingsModel';

/** Hook 替身 */
const mockUsePhase7Settings = jest.fn();

jest.mock('../../../../../../../agent-chat/src/hooks/usePhase7Settings', () => ({
	usePhase7Settings: (options?: { auto?: boolean }) => mockUsePhase7Settings(options),
}));

jest.mock('../../../../../../../agent-chat/src/utils/phase7RuntimeService', () => ({
	phase7RuntimeRequest: jest.fn(() => new Promise(() => undefined)),
}));

jest.mock('../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
	usePhase7Runtime: () => ({
		data: null,
		error: null,
		loading: false,
		refresh: jest.fn(),
		run: jest.fn(),
	}),
}));

import { SettingsPhase7Panel } from '../../../../../../../agent-chat/src/components/settings/SettingsPhase7Panel';

/** 构造 Hook 返回值 */
function createState(
	overrides: Partial<UsePhase7SettingsState> = {},
): UsePhase7SettingsState {
	// 扁平默认值
	const values = { ...PHASE7_SETTINGS_DEFAULT_VALUES };
	return {
		sections: PHASE7_SETTINGS_SECTIONS,
		fields: PHASE7_SETTINGS_FIELDS,
		values,
		normalized: buildPhase7SettingsFromForm(values),
		errors: {},
		dirty: false,
		loading: false,
		saving: false,
		loadError: null,
		saveError: null,
		lastSaveSucceeded: false,
		load: jest.fn(async () => ({ ok: true, values, error: null })),
		save: jest.fn(async () => ({ ok: true, error: null })),
		reset: jest.fn(),
		resetToDefaults: jest.fn(),
		setValue: jest.fn(),
		setValues: jest.fn(),
		validate: jest.fn(() => ({})),
		...overrides,
	};
}

/** 渲染面板（包 i18n Provider） */
function renderPanel(state: UsePhase7SettingsState = createState()) {
	mockUsePhase7Settings.mockReturnValue(state);
	return render(
		<I18nProvider>
			<SettingsPhase7Panel />
		</I18nProvider>,
	);
}

describe('SettingsPhase7Panel 渲染', () => {
	it('挂载时请求自动加载', () => {
		renderPanel();
		expect(mockUsePhase7Settings).toHaveBeenCalledWith({ auto: true });
	});

	it('渲染全部 8 个分区与 21 个字段', () => {
		renderPanel();
		expect(PHASE7_SETTINGS_SECTIONS).toHaveLength(8);
		expect(PHASE7_SETTINGS_FIELDS).toHaveLength(21);
		for (const section of PHASE7_SETTINGS_SECTIONS) {
			expect(screen.getAllByText(section.label).length).toBeGreaterThan(0);
		}
		for (const field of PHASE7_SETTINGS_FIELDS) {
			expect(screen.getByText(field.label)).toBeInTheDocument();
		}
	});

	it('渲染面板标题与三个操作按钮', () => {
		renderPanel();
		expect(screen.getByText('扩展能力')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '重置' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '恢复默认' })).toBeInTheDocument();
	});
});

describe('SettingsPhase7Panel 编辑', () => {
	it('切换开关调用 setValue', () => {
		// Hook 状态
		const state = createState();
		renderPanel(state);
		fireEvent.click(screen.getByRole('switch', { name: '启用 Eval' }));
		expect(state.setValue).toHaveBeenCalledWith('eval.enabled', true);
	});

	it('修改数字输入调用 setValue', () => {
		// Hook 状态
		const state = createState();
		renderPanel(state);
		fireEvent.change(screen.getByLabelText('最大单元格数量'), {
			target: { value: '77' },
		});
		expect(state.setValue).toHaveBeenCalledWith('eval.maxCells', 77);
	});

	it('切换枚举选择调用 setValue', () => {
		// Hook 状态
		const state = createState();
		renderPanel(state);
		fireEvent.change(screen.getByLabelText('安装策略'), {
			target: { value: 'on-demand' },
		});
		expect(state.setValue).toHaveBeenCalledWith('webkit.installPolicy', 'on-demand');
	});

	it('数字输入展示边界与单位，枚举展示选项', () => {
		renderPanel();
		expect(screen.getAllByText(/600000/).length).toBeGreaterThan(0);
		expect(screen.getByRole('option', { name: '按需' })).toBeInTheDocument();
	});
});

describe('SettingsPhase7Panel 操作与状态', () => {
	it('未修改时保存与重置禁用，恢复默认可用', () => {
		renderPanel();
		expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '重置' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '恢复默认' })).toBeEnabled();
	});

	it('存在未保存修改时保存、重置与恢复默认均可触发回调', () => {
		// Hook 状态
		const state = createState({ dirty: true });
		renderPanel(state);
		fireEvent.click(screen.getByRole('button', { name: '保存' }));
		fireEvent.click(screen.getByRole('button', { name: '重置' }));
		fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
		expect(state.save).toHaveBeenCalledTimes(1);
		expect(state.reset).toHaveBeenCalledTimes(1);
		expect(state.resetToDefaults).toHaveBeenCalledTimes(1);
	});

	it('加载中展示加载文案并禁用全部操作', () => {
		renderPanel(createState({ loading: true, dirty: true }));
		expect(screen.getByText('加载中')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '重置' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '恢复默认' })).toBeDisabled();
	});

	it('保存中禁用保存按钮并保留加载文案', () => {
		renderPanel(createState({ saving: true, dirty: true }));
		expect(screen.getByRole('button', { name: '加载中' })).toBeDisabled();
	});

	it('保存失败时展示错误反馈', () => {
		renderPanel(createState({ saveError: '服务不可用' }));
		expect(screen.getByRole('alert')).toHaveTextContent('保存失败');
		expect(screen.getByRole('alert')).toHaveTextContent('服务不可用');
	});

	it('保存成功时展示成功反馈', () => {
		renderPanel(createState({ lastSaveSucceeded: true }));
		expect(screen.getByRole('status')).toHaveTextContent('已保存');
	});

	it('字段校验错误就地展示', () => {
		renderPanel(createState({ errors: { 'eval.maxCells': '不能大于 1000' } }));
		expect(screen.getByText('不能大于 1000')).toBeInTheDocument();
	});

	it('展开扩展工具后挂载扩展卡片', () => {
		renderPanel(createState());
		fireEvent.click(screen.getByRole('button', { name: '展开' }));
		expect(screen.getByText('沙箱执行')).toBeInTheDocument();
		expect(screen.getAllByText('Tiny 模型').length).toBeGreaterThan(1);
		expect(screen.getByText('WebKit 宿主')).toBeInTheDocument();
		expect(screen.getByText('下载队列')).toBeInTheDocument();
		expect(screen.getByText('Spotlight 搜索')).toBeInTheDocument();
		expect(screen.getByText('OVNFS 工作区')).toBeInTheDocument();
		expect(screen.getAllByText('本地预测').length).toBeGreaterThan(1);
		expect(screen.getAllByText('专业工具').length).toBeGreaterThan(1);
		expect(screen.getByText('WebKit 安装与更新')).toBeInTheDocument();
		expect(screen.getByText('进程启动')).toBeInTheDocument();
		expect(screen.getByText('PTY 终端')).toBeInTheDocument();
		expect(screen.getByText('OVNFS 准备任务')).toBeInTheDocument();
		expect(screen.getByText('运行时健康')).toBeInTheDocument();
	});
});
