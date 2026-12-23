/**
 * SettingsAgentSubagentExecutionCard.test — worker 线程设置默认显示与自动语义。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { defaultAgentCustomization } from '../../../../../../../agent-chat/src/types/agentSettingsTypes';
import { SettingsAgentSubagentExecutionCard } from '../../../../../../../agent-chat/src/components/settings/SettingsAgentSubagentExecutionCard';

/** 统计请求挂起（避免异步状态更新落在 act 之外） */
jest.mock('../../../../../../../agent-chat/src/apis/agentRuntime', () => ({
  useAgentWorkerStatsRpc: () => [{}, () => new Promise<never>(() => undefined)],
}));

describe('SettingsAgentSubagentExecutionCard', () => {
  it('开启后 maxWorkers=0 显示“自动”并保留 0 语义', () => {
    const onChange = jest.fn();
    render(
      <I18nProvider>
        <SettingsAgentSubagentExecutionCard
          value={{
            ...defaultAgentCustomization(),
            subagentWorker: { enabled: true, maxWorkers: 0, idleTimeoutMs: 60000 },
          }}
          onChange={onChange}
        />
      </I18nProvider>,
    );
    const trigger = screen.getByRole('button', { name: '最大 worker 数' });
    expect(trigger).toHaveTextContent('自动');
  });

  it('自动选项与 1-4 显式上限同时存在', () => {
    render(
      <I18nProvider>
        <SettingsAgentSubagentExecutionCard
          value={{
            ...defaultAgentCustomization(),
            subagentWorker: { enabled: true, maxWorkers: 2, idleTimeoutMs: 60000 },
          }}
          onChange={jest.fn()}
        />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '最大 worker 数' }));
    const options = screen.getAllByRole('option').map((item) => item.textContent);
    expect(options).toEqual(['自动', '1', '2', '3', '4']);
  });
});
