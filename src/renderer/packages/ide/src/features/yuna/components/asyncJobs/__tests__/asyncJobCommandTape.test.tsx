/** 后台命令步骤列表测试：当前步骤、程序名、慢调用与状态标记。 */

import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { AsyncJobCommandTape } from '../../../../../../../agent-chat/src/components/asyncJobs/AsyncJobCommandTape';

describe('AsyncJobCommandTape', () => {
  it('渲染当前步骤、程序名与耗时', () => {
    const { container, getByText } = render(
      <I18nProvider>
        <AsyncJobCommandTape
          step="npm"
          stepKind="current"
          commands={[
            { name: 'npm', label: 'npm test', state: 'run', t0: 1000 },
          ]}
        />
      </I18nProvider>,
    );
    expect(getByText('当前步骤')).not.toBeNull();
    expect(container.querySelector('.ref-async-job-cmd-name')?.textContent).toBe('npm');
    expect(container.querySelector('.ref-async-job-cmd')?.getAttribute('data-state')).toBe('run');
  });

  it('慢调用与结算耗时展示', () => {
    const { container } = render(
      <I18nProvider>
        <AsyncJobCommandTape
          step="pnpm"
          stepKind="last"
          commands={[
            { name: 'pnpm', label: 'pnpm build', state: 'ok', t0: 1000, t1: 7000, slow: true },
          ]}
        />
      </I18nProvider>,
    );
    expect(container.querySelector('.ref-async-job-cmd')?.classList.contains('is-slow')).toBe(true);
    expect(container.querySelector('.ref-async-job-cmd-slow')?.textContent).toBe('慢');
    expect(container.querySelector('.ref-async-job-cmd-dur')?.textContent).toBe('6.0s');
  });

  it('无步骤时不渲染', () => {
    const { container } = render(
      <I18nProvider>
        <AsyncJobCommandTape commands={[]} />
      </I18nProvider>,
    );
    expect(container.querySelector('.ref-async-job-tape')).toBeNull();
  });
});
