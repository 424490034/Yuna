/**
 * SettingsPhase7WebkitInstallCard.test — WebKit 安装卡片契约测试。
 *
 * 覆盖：按钮禁用规则、安装/更新/回滚/状态载荷、加载态、成功提示与错误提示。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
	DEFAULT_PHASE7_CAPABILITY_SETTINGS,
	type Phase7CapabilitySettings,
} from '../../../../../../../../agent-chat/src/vendor/shared/ide/capabilityPhase7Settings';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';

/** Hook 模拟 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
	usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

import { SettingsPhase7WebkitInstallCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7WebkitInstallCard';

/** 测试运行时响应 */
interface TestResponse {
	/** 能力域标识 */
	domain: string;
	/** 操作标识 */
	operation?: string;
}

/** 构造卡片设置 */
function createSettings(
	overrides: Partial<Phase7CapabilitySettings['webkit']> = {},
): Phase7CapabilitySettings {
	return {
		...DEFAULT_PHASE7_CAPABILITY_SETTINGS,
		webkit: {
			...DEFAULT_PHASE7_CAPABILITY_SETTINGS.webkit,
			...overrides,
		},
	};
}

/** 构造 Hook 返回值 */
function createState(
	overrides: Partial<UsePhase7RuntimeState<TestResponse>> = {},
): UsePhase7RuntimeState<TestResponse> {
	/** 默认成功数据 */
	const data: TestResponse = { domain: 'webkit', operation: 'status' };
	/** 默认成功结果 */
	const success = { ok: true as const, data };
	return {
		result: success,
		data,
		error: null,
		loading: false,
		refresh: jest.fn(async () => success),
		run: jest.fn(async () => success),
		...overrides,
	};
}

/** 渲染卡片 */
function renderCard(
	state: UsePhase7RuntimeState<TestResponse>,
	settings: Phase7CapabilitySettings = createSettings(),
) {
	mockUsePhase7Runtime.mockReturnValue(state);
	return render(<SettingsPhase7WebkitInstallCard settings={settings} />);
}

/** 填写安装与来源目录 */
function fillPaths(installDir = '/opt/webkit', sourceDir = '/src/webkit') {
	fireEvent.change(screen.getByLabelText('安装目录'), { target: { value: installDir } });
	fireEvent.change(screen.getByLabelText('来源目录'), { target: { value: sourceDir } });
}

beforeEach(() => {
	mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7WebkitInstallCard 状态', () => {
	it('以 webkit/status/auto 调用 Hook 并展示标题、描述与手动策略提示', () => {
		renderCard(createState());
		expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
			domain: 'webkit',
			action: 'status',
			auto: true,
		});
		expect(screen.getByText('WebKit 安装与更新')).toBeInTheDocument();
		expect(
			screen.getByText('从本地来源目录安装、更新或回滚 WebKit/ABKit；所有路径必须是绝对路径。'),
		).toBeInTheDocument();
		expect(screen.getByText('当前安装策略为手动，点击操作即表示显式确认。')).toBeInTheDocument();
	});

	it('未填写路径时安装、更新、回滚禁用而刷新可用', () => {
		renderCard(createState());
		expect(screen.getByRole('button', { name: '安装' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '更新' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '回滚' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '刷新状态' })).toBeEnabled();
	});

	it('只填写安装目录时全部操作禁用，补全来源目录后安装、更新与回滚可用', () => {
		renderCard(createState());
		fireEvent.change(screen.getByLabelText('安装目录'), { target: { value: '/opt/webkit' } });
		expect(screen.getByRole('button', { name: '回滚' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '安装' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '更新' })).toBeDisabled();

		fireEvent.change(screen.getByLabelText('来源目录'), { target: { value: '/src/webkit' } });
		expect(screen.getByRole('button', { name: '安装' })).toBeEnabled();
		expect(screen.getByRole('button', { name: '更新' })).toBeEnabled();
		expect(screen.getByRole('button', { name: '回滚' })).toBeEnabled();
	});

	it('加载时展示执行中并禁用全部按钮', () => {
		renderCard(createState({ loading: true }));
		expect(screen.getByText('执行中...')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '安装' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '更新' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '回滚' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '刷新状态' })).toBeDisabled();
	});

	it('RPC 错误以 alert 展示', () => {
		renderCard(
			createState({
				error: { ok: false, code: 'transport-error', error: '连接失败' },
			}),
		);
		expect(screen.getByRole('alert')).toHaveTextContent('操作失败：连接失败');
	});
});

describe('SettingsPhase7WebkitInstallCard 操作', () => {
	it('安装携带安装目录、来源目录、期望版本与强制安装标记', async () => {
		/** 操作调用 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { domain: 'webkit', operation: 'install' },
		}));
		renderCard(createState({ run }));

		fillPaths('/opt/webkit', '/src/webkit');
		fireEvent.change(screen.getByLabelText('期望版本（可选）'), {
			target: { value: '2.0.0' },
		});
		fireEvent.click(screen.getByRole('switch', { name: '强制安装' }));
		fireEvent.click(screen.getByRole('button', { name: '安装' }));

		await waitFor(() =>
			expect(run).toHaveBeenCalledWith('install', {
				installDir: '/opt/webkit',
				sourceDir: '/src/webkit',
				expectedVersion: '2.0.0',
				force: true,
			}),
		);
	});

	it('更新携带强制安装与设置默认的允许降级', async () => {
		/** 操作调用 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { domain: 'webkit', operation: 'update' },
		}));
		renderCard(createState({ run }), createSettings({ allowDowngrade: true }));

		fillPaths('/opt/webkit', '/src/webkit');
		expect(screen.getByRole('switch', { name: '允许降级' })).toHaveAttribute(
			'aria-checked',
			'true',
		);
		fireEvent.click(screen.getByRole('button', { name: '更新' }));

		await waitFor(() =>
			expect(run).toHaveBeenCalledWith('update', {
				installDir: '/opt/webkit',
				sourceDir: '/src/webkit',
				force: false,
				allowDowngrade: true,
			}),
		);
	});

	it('回滚携带安装目录与来源目录', async () => {
		/** 操作调用 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { domain: 'webkit', operation: 'rollback' },
		}));
		renderCard(createState({ run }));

		fillPaths('/opt/webkit', '/src/webkit');
		fireEvent.click(screen.getByRole('button', { name: '回滚' }));

		await waitFor(() =>
			expect(run).toHaveBeenCalledWith('rollback', {
				installDir: '/opt/webkit',
				sourceDir: '/src/webkit',
			}),
		);
	});

	it('刷新状态在填写安装目录时携带 installDir', async () => {
		/** 操作调用 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { domain: 'webkit', operation: 'status' },
		}));
		renderCard(createState({ run }));

		fireEvent.change(screen.getByLabelText('安装目录'), { target: { value: '/opt/webkit' } });
		fireEvent.click(screen.getByRole('button', { name: '刷新状态' }));

		await waitFor(() =>
			expect(run).toHaveBeenCalledWith('status', { installDir: '/opt/webkit' }),
		);
	});

	it('刷新状态在未填写安装目录时使用空载荷', async () => {
		/** 操作调用 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { domain: 'webkit', operation: 'status' },
		}));
		renderCard(createState({ run }));

		fireEvent.click(screen.getByRole('button', { name: '刷新状态' }));

		await waitFor(() => expect(run).toHaveBeenCalledWith('status', {}));
	});

	it('操作成功后展示完成提示与结果 JSON', async () => {
		/** 操作调用 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { domain: 'webkit', operation: 'install', result: { status: 'ok' } },
		}));
		renderCard(createState({ run }));

		fillPaths('/opt/webkit', '/src/webkit');
		fireEvent.click(screen.getByRole('button', { name: '安装' }));

		expect(await screen.findByText('操作完成')).toBeInTheDocument();
		expect(screen.getByText(/"status": "ok"/)).toBeInTheDocument();
	});
});
