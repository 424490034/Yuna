/**
 * SettingsPhase7LaunchCard.test — 七期进程启动卡片契约测试。
 *
 * 覆盖：空列表/加载态、启动负载解析、停止负载、进程渲染与错误告警。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
	usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

import { SettingsPhase7LaunchCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7LaunchCard';

/** 进程快照 */
interface TestProcess {
	/** 启动标识 */
	id: string;
	/** 提供方标识 */
	providerId: string;
	/** 子进程 pid */
	pid?: number;
	/** 进程状态 */
	status: string;
	/** 是否仍在运行 */
	running: boolean;
	/** 可执行命令 */
	command: string;
	/** 参数列表 */
	args: string[];
	/** 标准输出 */
	stdout: string;
	/** 标准错误 */
	stderr: string;
	/** 运行时长毫秒 */
	durationMs: number;
}

/** 启动列表响应 */
interface TestResponse {
	/** 活跃进程数量 */
	activeCount?: number;
	/** 进程列表 */
	processes?: TestProcess[];
}

/** 构造 Hook 返回值 */
function createState(
	overrides: Partial<UsePhase7RuntimeState<TestResponse>> = {},
): UsePhase7RuntimeState<TestResponse> {
	/** 默认空列表数据 */
	const data: TestResponse = { activeCount: 0, processes: [] };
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
function renderCard(state: UsePhase7RuntimeState<TestResponse>) {
	mockUsePhase7Runtime.mockReturnValue(state);
	return render(<SettingsPhase7LaunchCard />);
}

/** 填写最小可启动字段 */
function fillLaunchFields() {
	fireEvent.change(screen.getByLabelText('提供方 ID'), { target: { value: 'node' } });
	fireEvent.change(screen.getByLabelText('可执行文件'), { target: { value: '/usr/bin/node' } });
	fireEvent.change(screen.getByLabelText('工作目录'), { target: { value: '/tmp/work' } });
	fireEvent.change(screen.getByLabelText('允许根目录（每行一个）'), {
		target: { value: ' /tmp/work \n /tmp/other \n\n' },
	});
	fireEvent.change(screen.getByLabelText('参数（每行一个）'), {
		target: { value: '--version\n  --verbose  \n' },
	});
}

describe('SettingsPhase7LaunchCard', () => {
	beforeEach(() => {
		mockUsePhase7Runtime.mockReset();
	});

	it('使用 launch/list/auto 拉取并展示空列表', () => {
		renderCard(createState());
		expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
			domain: 'launch',
			action: 'list',
			auto: true,
		});
		expect(screen.getByText('进程启动')).toBeInTheDocument();
		expect(screen.getByText('暂无启动记录')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '启动' })).toBeDisabled();
	});

	it('加载中展示读取中并禁用启动与刷新', () => {
		renderCard(createState({ loading: true }));
		expect(screen.getByText('读取中...')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '启动' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '刷新' })).toBeDisabled();
	});

	it('启动时按行解析根目录与参数并携带 owner', async () => {
		/** 运行替身 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { activeCount: 0, processes: [] },
		}));
		renderCard(createState({ run }));
		fillLaunchFields();
		fireEvent.change(screen.getByLabelText('超时毫秒'), { target: { value: '2000' } });
		fireEvent.click(screen.getByRole('button', { name: '启动' }));
		await waitFor(() =>
			expect(run).toHaveBeenCalledWith('start', {
				providerId: 'node',
				executable: '/usr/bin/node',
				cwd: '/tmp/work',
				allowedRoots: ['/tmp/work', '/tmp/other'],
				args: ['--version', '--verbose'],
				timeoutMs: 2000,
				owner: 'phase7-ui',
			}),
		);
		await waitFor(() => expect(run).toHaveBeenCalledWith('list'));
		expect(await screen.findByText('进程已启动')).toBeInTheDocument();
	});

	it('刷新调用 list', async () => {
		/** 运行替身 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { activeCount: 0, processes: [] },
		}));
		renderCard(createState({ run }));
		fireEvent.click(screen.getByRole('button', { name: '刷新' }));
		await waitFor(() => expect(run).toHaveBeenCalledWith('list'));
	});

	it('停止运行中的进程后刷新列表', async () => {
		/** 运行中进程 */
		const process: TestProcess = {
			id: 'launch-1',
			providerId: 'node',
			pid: 4321,
			status: 'running',
			running: true,
			command: '/usr/bin/node',
			args: ['--version'],
			stdout: '',
			stderr: '',
			durationMs: 12,
		};
		/** 运行替身 */
		const run = jest.fn(async () => ({
			ok: true as const,
			data: { activeCount: 1, processes: [process] },
		}));
		renderCard(createState({ run, data: { activeCount: 1, processes: [process] } }));
		fireEvent.click(screen.getByRole('button', { name: '停止' }));
		await waitFor(() => expect(run).toHaveBeenCalledWith('stop', { launchId: 'launch-1' }));
		await waitFor(() => expect(run).toHaveBeenCalledWith('list'));
	});

	it('渲染进程字段与 stdout/stderr', () => {
		/** 已结束进程 */
		const process: TestProcess = {
			id: 'launch-2',
			providerId: 'node',
			pid: 9876,
			status: 'exited',
			running: false,
			command: '/usr/bin/node',
			args: ['--version', '--json'],
			stdout: 'stdout-line',
			stderr: 'stderr-line',
			durationMs: 345,
		};
		renderCard(createState({ data: { activeCount: 0, processes: [process] } }));
		expect(screen.getByText('launch-2')).toBeInTheDocument();
		expect(screen.getByText('9876')).toBeInTheDocument();
		expect(screen.getByText('exited')).toBeInTheDocument();
		expect(screen.getByText('--version --json')).toBeInTheDocument();
		expect(screen.getByText('345 ms')).toBeInTheDocument();
		expect(screen.getByText('stdout-line')).toBeInTheDocument();
		expect(screen.getByText('stderr-line')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: '停止' })).not.toBeInTheDocument();
	});

	it('RPC 错误时展示告警', () => {
		renderCard(
			createState({
				data: null,
				error: { ok: false, code: 'transport-error', error: 'launch failed' },
			}),
		);
		expect(screen.getByRole('alert')).toHaveTextContent('launch failed');
	});
});
