/**
 * SettingsPhase7EvalCard.test — 七期沙箱执行卡片契约测试。
 *
 * 覆盖：禁用提示、语言与代码输入、运行调用、加载态、错误告警与响应展示。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
	DEFAULT_PHASE7_CAPABILITY_SETTINGS,
	type Phase7CapabilitySettings,
} from '../../../../../../../../agent-chat/src/vendor/shared/ide/capabilityPhase7Settings';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
	usePhase7Runtime: (options: { domain: string }) => mockUsePhase7Runtime(options),
}));

import { SettingsPhase7EvalCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7EvalCard';

/** 构造 Hook 返回值 */
function createState(
	overrides: Partial<UsePhase7RuntimeState<Record<string, unknown>>> = {},
): UsePhase7RuntimeState<Record<string, unknown>> {
	/** 默认成功结果 */
	const success = { ok: true as const, data: {} };
	return {
		result: success,
		data: null,
		error: null,
		loading: false,
		refresh: jest.fn(async () => success),
		run: jest.fn(async () => success),
		...overrides,
	};
}

/** 构造七期设置 */
function createSettings(enabled: boolean, language: 'js' | 'python' = 'js'): Phase7CapabilitySettings {
	return {
		...DEFAULT_PHASE7_CAPABILITY_SETTINGS,
		eval: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.eval, enabled, language },
	};
}

/** 渲染卡片 */
function renderCard(settings: Phase7CapabilitySettings) {
	return render(<SettingsPhase7EvalCard settings={settings} />);
}

describe('SettingsPhase7EvalCard', () => {
	beforeEach(() => {
		mockUsePhase7Runtime.mockReset();
	});

	it('未启用时展示禁用提示并禁用运行与重置', () => {
		mockUsePhase7Runtime.mockReturnValue(createState());
		renderCard(createSettings(false));
		expect(mockUsePhase7Runtime).toHaveBeenCalledWith({ domain: 'eval' });
		expect(screen.getByText('沙箱执行')).toBeInTheDocument();
		expect(screen.getByText('未启用 Eval，请先在设置中开启。')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '运行' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '重置会话' })).toBeDisabled();
	});

	it('启用时渲染语言、代码输入框与操作按钮', () => {
		mockUsePhase7Runtime.mockReturnValue(createState());
		renderCard(createSettings(true, 'python'));
		expect(screen.getByText('语言')).toBeInTheDocument();
		expect(screen.getByText('Python')).toBeInTheDocument();
		expect(screen.getByRole('textbox', { name: '代码' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '刷新审批' })).toBeEnabled();
	});

	it('输入代码后运行会携带设置与代码调用 run', () => {
		const state = createState();
		mockUsePhase7Runtime.mockReturnValue(state);
		const settings = createSettings(true);
		renderCard(settings);
		fireEvent.change(screen.getByRole('textbox', { name: '代码' }), {
			target: { value: '1 + 1' },
		});
		fireEvent.click(screen.getByRole('button', { name: '运行' }));
		expect(state.run).toHaveBeenCalledWith('run', { settings: settings.eval, code: '1 + 1' });
	});

	it('加载中禁用运行并显示执行中', () => {
		mockUsePhase7Runtime.mockReturnValue(createState({ loading: true }));
		renderCard(createSettings(true));
		expect(screen.getByRole('button', { name: '执行中...' })).toBeDisabled();
		expect(screen.getAllByText('执行中...').length).toBeGreaterThan(0);
	});

	it('失败时展示错误告警', () => {
		mockUsePhase7Runtime.mockReturnValue(
			createState({ error: { ok: false, code: 'domain-error', error: 'sandbox exploded' } }),
		);
		renderCard(createSettings(true));
		expect(screen.getByRole('alert')).toHaveTextContent('sandbox exploded');
		expect(screen.getByText('运行失败')).toBeInTheDocument();
	});

	it('展示响应 JSON 与审批审计数量', () => {
		mockUsePhase7Runtime.mockReturnValue(
			createState({
				data: {
					domain: 'eval',
					result: { value: 42 },
					pending: [{ id: 'a' }],
					audit: [{ id: 'b' }, { id: 'c' }],
				},
			}),
		);
		renderCard(createSettings(true));
		expect(screen.getByText(/"value": 42/)).toBeInTheDocument();
		expect(screen.getByText('运行成功')).toBeInTheDocument();
		expect(screen.getByText('1')).toBeInTheDocument();
		expect(screen.getByText('2')).toBeInTheDocument();
	});
});
