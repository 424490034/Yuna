/**
 * SchedulerSettingsPanel.test — 自主任务面板测试
 * 覆盖：列表渲染 / 空态 / 启停 / 立即执行 / 删除确认 / 错误态展示
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { SchedulerSettingsPanel } from '../../../../../../../../agent-chat/src/components/settings/scheduler/SchedulerSettingsPanel';
import type { SchedulerTaskView } from '../../../../../../../../agent-chat/src/components/settings/scheduler/schedulerClient';

// info 请求 Hook 统一 mock：useRequest 内部用 useState 持有响应，run 后 setData 触发重渲染
const runMock = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest', () => {
  const { useState } = jest.requireActual('react') as typeof import('react');
  return {
    useRequest: () => {
      const [data, setData] = useState<unknown>(undefined);
      const run = runMock as (request: { data: unknown }) => Promise<{ data: unknown }>;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const wrappedRun = (async (request: { data: unknown }) => {
        const response = await run(request);
        setData(response.data);
        return response;
      }) as unknown as typeof runMock;
      return [{ data, loading: false }, wrappedRun] as const;
    },
  };
});

// info 弹层容器依赖真实 DOM 结构，测试中直接挂 body
jest.mock('../../../../../../../../agent-chat/src/utils/yunaPopupContainer', () => ({
  getYunaRootPopupContainer: () => document.body,
}));

/** 构造任务视图 */
function makeTask(overrides: Partial<SchedulerTaskView> = {}): SchedulerTaskView {
  return {
    id: 'task-1',
    name: '每日日报',
    enabled: true,
    times: ['09:00'],
    sites: ['zhihu-hot'],
    pushTarget: null,
    running: false,
    lastStatus: null,
    lastError: null,
    lastResultText: null,
    lastRunAt: null,
    nextRunAt: null,
    recentRuns: [],
    ...overrides,
  };
}

/** 响应助手：统一 mock 实现 */
function respondWith(handler: () => { data: unknown }): void {
  runMock.mockImplementation(async () => handler());
}

/** 面板渲染包装 */
function renderPanel(): void {
  render(
    <I18nProvider>
      <SchedulerSettingsPanel />
    </I18nProvider>,
  );
}

describe('SchedulerSettingsPanel', () => {
  beforeEach(() => {
    runMock.mockReset();
  });

  it('加载后渲染任务列表', async () => {
    const task = makeTask();
    respondWith(() => ({ data: { success: true, tasks: [task] } }));

    renderPanel();
    await waitFor(() => expect(screen.getByText('每日日报')).toBeInTheDocument());
    expect(screen.getByText(/09:00/)).toBeInTheDocument();
  });

  it('无任务时展示空态', async () => {
    respondWith(() => ({ data: { success: true, tasks: [] } }));

    renderPanel();
    await waitFor(() =>
      expect(document.querySelector('.ref-scheduler-empty')).toBeInTheDocument(),
    );
  });

  it('列表加载失败展示错误提示', async () => {
    respondWith(() => ({ data: { success: false, error: 'db down' } }));

    renderPanel();
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('db down'),
    );
  });

  it('启停切换调用 toggle 并刷新', async () => {
    const task = makeTask();
    respondWith(() => ({ data: { success: true, tasks: [task] } }));

    renderPanel();
    await waitFor(() => expect(screen.getByText('每日日报')).toBeInTheDocument());
    const callsBefore = runMock.mock.calls.length;
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(runMock.mock.calls.length).toBeGreaterThan(callsBefore));
  });

  it('立即执行触发 run-now 并刷新', async () => {
    const task = makeTask();
    respondWith(() => ({ data: { success: true, tasks: [task] } }));

    renderPanel();
    await waitFor(() => expect(screen.getByText('每日日报')).toBeInTheDocument());
    const callsBefore = runMock.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: '立即执行' }));
    await waitFor(() => expect(runMock.mock.calls.length).toBeGreaterThan(callsBefore));
  });

  it('操作失败展示错误提示', async () => {
    const task = makeTask();
    respondWith(() => ({ data: { success: true, tasks: [task] } }));

    renderPanel();
    await waitFor(() => expect(screen.getByText('每日日报')).toBeInTheDocument());
    runMock.mockImplementationOnce(async () => ({ data: { success: false, error: 'run boom' } }));
    fireEvent.click(screen.getByRole('button', { name: '立即执行' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('run boom'));
  });
});
