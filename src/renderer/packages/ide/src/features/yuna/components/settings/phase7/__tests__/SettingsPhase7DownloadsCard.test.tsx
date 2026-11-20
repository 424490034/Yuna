/**
 * SettingsPhase7DownloadsCard.test — 七期下载队列卡片契约测试。
 *
 * 覆盖：加载、空态、开始下载载荷、取消载荷、错误提示与任务渲染。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
	DEFAULT_PHASE7_CAPABILITY_SETTINGS,
	type Phase7CapabilitySettings,
} from '../../../../../../../../../../shared/ide/capabilityPhase7Settings';
import type { UsePhase7RuntimeState } from '../../../../../../../../../src/hooks/usePhase7Runtime';

/** Hook 模拟 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../../src/hooks/usePhase7Runtime', () => ({
	usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

import { SettingsPhase7DownloadsCard } from '../SettingsPhase7DownloadsCard';

/** 测试任务快照 */
interface TestTask {
	/** 任务标识 */
	id: string;
	/** 来源 URL */
	url: string;
	/** 目标文件路径 */
	destPath: string;
	/** 任务状态 */
	status: string;
	/** 已接收字节数 */
	receivedBytes: number;
	/** 总字节数（未知为 null） */
	totalBytes: number | null;
	/** 任务错误说明 */
	error?: string;
	/** 是否断点续传 */
	resumed?: boolean;
}

/** 测试下载响应 */
interface TestResponse {
	/** 下载根目录 */
	rootDir: string;
	/** 活跃任务数 */
	activeCount: number;
	/** 历史任务数 */
	historyCount: number;
	/** 活跃任务 */
	active: TestTask[];
	/** 历史任务 */
	history: TestTask[];
}

/** 构造任务快照 */
function createTask(overrides: Partial<TestTask> = {}): TestTask {
	return {
		id: 'task-1',
		url: 'https://example.com/file.bin',
		destPath: 'file.bin',
		status: 'downloading',
		receivedBytes: 10,
		totalBytes: null,
		...overrides,
	};
}

/** 构造下载响应 */
function createResponse(overrides: Partial<TestResponse> = {}): TestResponse {
	return {
		rootDir: '/tmp/downloads',
		activeCount: 0,
		historyCount: 0,
		active: [],
		history: [],
		...overrides,
	};
}

/** 构造 Hook 返回值 */
function createState(
	overrides: Partial<UsePhase7RuntimeState<TestResponse>> = {},
): UsePhase7RuntimeState<TestResponse> {
	/** 默认成功响应 */
	const data = createResponse();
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

/** 构造卡片设置 */
function createSettings(): Phase7CapabilitySettings {
	return {
		...DEFAULT_PHASE7_CAPABILITY_SETTINGS,
		downloads: {
			maxBytes: 4096,
			concurrency: 3,
			timeoutMs: 15_000,
		},
	};
}

/** 渲染卡片 */
function renderCard(state: UsePhase7RuntimeState<TestResponse>) {
	mockUsePhase7Runtime.mockReturnValue(state);
	return render(<SettingsPhase7DownloadsCard settings={createSettings()} />);
}

beforeEach(() => {
	mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7DownloadsCard 状态', () => {
	it('以 downloads/status/auto 调用 Hook 并展示读取中', () => {
		renderCard(createState({ data: null, result: null, loading: true }));
		expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
			domain: 'downloads',
			action: 'status',
			auto: true,
		});
		expect(screen.getByText('读取中...')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '开始下载' })).toBeDisabled();
		expect(screen.getByRole('button', { name: '刷新队列' })).toBeDisabled();
	});

	it('无任务时展示空态并支持刷新队列', () => {
		const refresh = jest.fn(async () => ({ ok: true as const, data: createResponse() }));
		renderCard(createState({ refresh }));
		expect(screen.getByText('暂无下载任务')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: '刷新队列' }));
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('失败时展示 RPC 错误提示', () => {
		renderCard(
			createState({
				data: null,
				result: null,
				error: { ok: false, code: 'domain-error', error: 'queue exploded' },
			}),
		);
		expect(screen.getByRole('alert')).toHaveTextContent('操作失败：queue exploded');
	});
});

describe('SettingsPhase7DownloadsCard 开始下载', () => {
	it('携带输入与设置默认值调用 start 并刷新队列', async () => {
		/** start 调用 */
		const run = jest.fn(async () => ({ ok: true as const, data: createResponse() }));
		/** 刷新调用 */
		const refresh = jest.fn(async () => ({ ok: true as const, data: createResponse() }));
		renderCard(createState({ run, refresh }));

		fireEvent.change(screen.getByLabelText('下载地址'), {
			target: { value: 'https://example.com/file.bin' },
		});
		fireEvent.change(screen.getByLabelText('目标文件'), { target: { value: 'file.bin' } });
		fireEvent.change(screen.getByLabelText('根目录（可选）'), {
			target: { value: '/tmp/custom' },
		});
		fireEvent.change(screen.getByLabelText('最大字节数'), { target: { value: '2048' } });
		fireEvent.change(screen.getByLabelText('超时毫秒'), { target: { value: '5000' } });
		fireEvent.click(screen.getByRole('button', { name: '开始下载' }));

		await waitFor(() =>
			expect(run).toHaveBeenCalledWith('start', {
				url: 'https://example.com/file.bin',
				destPath: 'file.bin',
				rootDir: '/tmp/custom',
				maxBytes: 2048,
				timeoutMs: 5000,
			}),
		);
		await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
		expect(await screen.findByText('已开始下载')).toBeInTheDocument();
	});

	it('根目录为空时省略 rootDir 并使用设置默认字节与超时', async () => {
		/** start 调用 */
		const run = jest.fn(async () => ({ ok: true as const, data: createResponse() }));
		renderCard(createState({ run }));

		fireEvent.change(screen.getByLabelText('下载地址'), {
			target: { value: 'https://example.com/other.bin' },
		});
		fireEvent.change(screen.getByLabelText('目标文件'), { target: { value: 'other.bin' } });
		fireEvent.click(screen.getByRole('button', { name: '开始下载' }));

		await waitFor(() =>
			expect(run).toHaveBeenCalledWith('start', {
				url: 'https://example.com/other.bin',
				destPath: 'other.bin',
				maxBytes: 4096,
				timeoutMs: 15_000,
			}),
		);
	});

	it('下载地址或目标文件为空时禁用开始按钮', () => {
		renderCard(createState());
		expect(screen.getByRole('button', { name: '开始下载' })).toBeDisabled();
		fireEvent.change(screen.getByLabelText('下载地址'), {
			target: { value: 'https://example.com/file.bin' },
		});
		expect(screen.getByRole('button', { name: '开始下载' })).toBeDisabled();
		fireEvent.change(screen.getByLabelText('目标文件'), { target: { value: 'file.bin' } });
		expect(screen.getByRole('button', { name: '开始下载' })).toBeEnabled();
	});
});

describe('SettingsPhase7DownloadsCard 任务', () => {
	it('渲染活动与历史任务并允许取消活动任务', async () => {
		/** 活跃任务 */
		const active = createTask({ id: 'active-1', status: 'downloading', resumed: true });
		/** 历史任务 */
		const history = createTask({
			id: 'history-1',
			url: 'https://example.com/done.bin',
			destPath: 'done.bin',
			status: 'failed',
			receivedBytes: 20,
			totalBytes: 100,
			error: 'network down',
		});
		/** 响应数据 */
		const response = createResponse({
			activeCount: 1,
			historyCount: 1,
			active: [active],
			history: [history],
		});
		/** 取消调用 */
		const run = jest.fn(async () => ({ ok: true as const, data: response }));
		/** 刷新调用 */
		const refresh = jest.fn(async () => ({ ok: true as const, data: response }));
		renderCard(createState({ data: response, result: { ok: true, data: response }, run, refresh }));

		expect(screen.getByText('active-1')).toBeInTheDocument();
		expect(screen.getByText('https://example.com/file.bin')).toBeInTheDocument();
		expect(screen.getByText('已接收 10 / 未知 字节')).toBeInTheDocument();
		expect(screen.getByText('断点续传')).toBeInTheDocument();
		expect(screen.getByText('history-1')).toBeInTheDocument();
		expect(screen.getByText('https://example.com/done.bin')).toBeInTheDocument();
		expect(screen.getByText('已接收 20 / 100 字节')).toBeInTheDocument();
		expect(screen.getByText('network down')).toBeInTheDocument();
		expect(screen.getByText('下载根目录：/tmp/downloads')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: '取消' }));
		await waitFor(() => expect(run).toHaveBeenCalledWith('cancel', { id: 'active-1' }));
		await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
	});
});
