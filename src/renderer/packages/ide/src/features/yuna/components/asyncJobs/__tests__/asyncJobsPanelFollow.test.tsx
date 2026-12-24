/**
 * 后台任务面板实时跟随与右键菜单用例：
 * 跟随开关切换、运行中任务右键菜单、单独取消任务。
 */

import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { AsyncJobsPanel } from '../../../../../../../agent-chat/src/components/asyncJobs/AsyncJobsPanel';
import type { AsyncJobSnapshot } from '../../../../../../../agent-chat/src/types/asyncJobTypes';

/** 取消动作桩 */
const cancelMock = jest.fn();

/** 运行中的任务快照 */
const runningJob: AsyncJobSnapshot = {
	id: 'job-1',
	type: 'bash',
	status: 'running',
	label: 'npm run build',
	startTime: 1_000,
	progressText: '运行中',
	truncated: false,
	widgetInputs: [],
};

jest.mock('../../../../../../../agent-chat/src/hooks/useAsyncJobs', () => ({
	useAsyncJobs: () => ({
		jobs: [runningJob],
		loading: false,
		error: null,
		notice: null,
		busyJobId: null,
		refresh: jest.fn(),
		cancel: cancelMock,
	}),
}));

describe('AsyncJobsPanel 实时跟随与右键菜单', () => {
	beforeEach(() => {
		cancelMock.mockClear();
	});

	it('实时跟随开关默认开启并可切换', () => {
		const { container } = render(
			<I18nProvider>
				<AsyncJobsPanel />
			</I18nProvider>,
		);
		const toggle = container.querySelector('.ref-async-job-follow');
		expect(toggle).not.toBeNull();
		expect(toggle?.getAttribute('aria-pressed')).toBe('true');
		fireEvent.click(toggle as Element);
		expect(toggle?.getAttribute('aria-pressed')).toBe('false');
	});

	it('右键运行中任务打开菜单并可单独取消', () => {
		const { container } = render(
			<I18nProvider>
				<AsyncJobsPanel />
			</I18nProvider>,
		);
		const row = container.querySelector('.ref-async-job-row');
		expect(row).not.toBeNull();
		fireEvent.contextMenu(row as Element);
		const menu = container.querySelector('.ref-async-job-ctxmenu');
		expect(menu).not.toBeNull();
		const items = menu?.querySelectorAll('.ref-async-job-ctxmenu-item');
		expect(items?.length).toBe(2);
		const cancelItem = items?.[1];
		fireEvent.click(cancelItem as Element);
		expect(cancelMock).toHaveBeenCalledWith('job-1');
		// 取消后菜单关闭
		expect(container.querySelector('.ref-async-job-ctxmenu')).toBeNull();
	});
});
