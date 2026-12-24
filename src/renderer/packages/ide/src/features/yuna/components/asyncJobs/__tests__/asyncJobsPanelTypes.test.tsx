/** 后台任务面板测试：任务类型标签与标题同行展示。 */

import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { AsyncJobSnapshot } from '../../../../../../../agent-chat/src/types/asyncJobTypes';
import { AsyncJobsPanel } from '../../../../../../../agent-chat/src/components/asyncJobs/AsyncJobsPanel';

/** 可变的快照返回（供各用例注入任务行） */
const mockUseAsyncJobs = jest.fn();

jest.mock('../../../../../../../agent-chat/src/hooks/useAsyncJobs', () => ({
  useAsyncJobs: () => mockUseAsyncJobs(),
}));

/** 构造任务快照 */
function makeJob(patch: Partial<AsyncJobSnapshot>): AsyncJobSnapshot {
  return {
    id: 'job_1',
    type: 'bash',
    status: 'running',
    label: 'npm test',
    startTime: 100,
    progressText: '运行中',
    truncated: false,
    widgetInputs: [],
    ...patch,
  };
}

/** 设置快照返回值 */
function useJobs(jobs: AsyncJobSnapshot[]): void {
  mockUseAsyncJobs.mockReturnValue({
    jobs,
    loading: false,
    error: null,
    notice: null,
    busyJobId: null,
    refresh: jest.fn(),
    cancel: jest.fn(),
  });
}

describe('AsyncJobsPanel 任务类型', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('bash/eval/task 渲染为本地化中文标签', () => {
    useJobs([
      makeJob({ id: 'job_bash', type: 'bash', label: '命令任务' }),
      makeJob({ id: 'job_eval', type: 'eval', label: '求值任务', status: 'completed' }),
      makeJob({ id: 'job_task', type: 'task', label: '子代理任务', status: 'completed' }),
    ]);
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel />
      </I18nProvider>,
    );
    const labels = Array.from(container.querySelectorAll('.ref-async-job-type')).map(
      (node) => node.textContent,
    );
    expect(labels).toEqual(['命令', '求值', '子代理']);
  });

  it('未知类型原样展示', () => {
    useJobs([makeJob({ type: 'custom' })]);
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel />
      </I18nProvider>,
    );
    expect(container.querySelector('.ref-async-job-type')?.textContent).toBe('custom');
  });

  it('类型标签与标题位于同一标题行', () => {
    useJobs([makeJob({ type: 'eval' })]);
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel />
      </I18nProvider>,
    );
    const head = container.querySelector('.ref-async-job-row-head');
    const headMain = head?.querySelector('.ref-async-job-head-main');
    expect(headMain?.querySelector('.ref-async-job-type')?.textContent).toBe('求值');
    expect(headMain?.querySelector('.ref-async-job-title')?.textContent).toBe('npm test');
  });

  it('focusJobId 高亮并展开对应任务行', () => {
    useJobs([
      makeJob({ id: 'job_1', status: 'completed' }),
      makeJob({ id: 'job_2', status: 'completed', label: '目标任务' }),
    ]);
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel focusJobId="job_2" />
      </I18nProvider>,
    );
    const focused = container.querySelector('[data-job-id="job_2"]');
    expect(focused?.classList.contains('is-focused')).toBe(true);
    expect(container.querySelector('[data-job-id="job_1"]')?.classList.contains('is-focused')).toBe(false);
    expect(
      focused?.querySelector('.ref-async-job-action')?.getAttribute('aria-expanded'),
    ).toBe('true');
  });
});
