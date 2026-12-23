/** 后台任务面板测试：关闭按钮与刷新同排，并触发关闭回调。 */

import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { AsyncJobsPanel } from '../../../../../../../agent-chat/src/components/asyncJobs/AsyncJobsPanel';

jest.mock('../../../../../../../agent-chat/src/hooks/useAsyncJobs', () => ({
  useAsyncJobs: () => ({
    jobs: [],
    loading: false,
    error: null,
    notice: null,
    busyJobId: null,
    refresh: jest.fn(),
    cancel: jest.fn(),
  }),
}));

describe('AsyncJobsPanel 操作区', () => {
  it('刷新按钮与关闭按钮位于同一操作行', () => {
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel onClose={jest.fn()} />
      </I18nProvider>,
    );
    const actions = container.querySelector('.ref-async-jobs-head-actions');
    expect(actions?.children).toHaveLength(2);
    expect(actions?.children[0]?.textContent).toBe('刷新');
    expect(actions?.children[1]?.className).toContain('ref-async-jobs-close');
  });

  it('点击关闭按钮触发关闭回调', () => {
    const onClose = jest.fn();
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel onClose={onClose} />
      </I18nProvider>,
    );
    const close = container.querySelector('.ref-async-jobs-close');
    expect(close).not.toBeNull();
    fireEvent.click(close as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('未提供关闭回调时不渲染关闭按钮', () => {
    const { container } = render(
      <I18nProvider>
        <AsyncJobsPanel />
      </I18nProvider>,
    );
    expect(container.querySelector('.ref-async-jobs-close')).toBeNull();
  });
});
