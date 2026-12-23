/** 后台任务面板增强测试：日志来源、文件变更与父代理占位。 */

import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { AsyncJobSnapshot } from '../../../../../../../agent-chat/src/types/asyncJobTypes';
import { AsyncJobsPanel } from '../../../../../../../agent-chat/src/components/asyncJobs/AsyncJobsPanel';

/** 可变任务返回值 */
const mockUseAsyncJobs = jest.fn();

jest.mock('../../../../../../../agent-chat/src/hooks/useAsyncJobs', () => ({
  useAsyncJobs: () => mockUseAsyncJobs(),
}));

/** 构造任务快照 */
function makeJob(patch: Partial<AsyncJobSnapshot> & { id: string }): AsyncJobSnapshot {
  const base: AsyncJobSnapshot = {
    id: patch.id,
    type: 'bash',
    status: 'running',
    label: patch.id,
    startTime: 100,
    progressText: '',
    truncated: false,
    widgetInputs: [],
  };
  return { ...base, ...patch };
}

/** 设置任务列表 */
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

describe('AsyncJobsPanel 增强', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('渲染重定向文件日志来源与文件变更摘要', () => {
    useJobs([
      makeJob({
        id: 'j1',
        logSource: { kind: 'file', path: '/tmp/build.log' },
        fileChanges: { count: 2, files: ['/w/a.ts', '/w/b.ts'] },
      }),
    ]);
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel />
      </I18nProvider>,
    );
    const source = container.querySelector('.ref-async-job-log-source');
    expect(source?.textContent).toContain('重定向文件');
    expect(source?.textContent).toContain('/tmp/build.log');
    const changes = container.querySelector('.ref-async-job-file-changes');
    expect(changes?.textContent).toContain('文件变更');
    expect(changes?.textContent).toContain('a.ts');
  });

  it('父代理任务缺失时渲染暗占位行', () => {
    useJobs([makeJob({ id: 'j1', agentId: 'ta-gone' })]);
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel />
      </I18nProvider>,
    );
    const placeholder = container.querySelector('.ref-async-job-row--placeholder');
    expect(placeholder).not.toBeNull();
    expect(placeholder?.textContent).toContain('父代理已结束');
  });
});
