/**
 * SettingsUsageStatsPanel 可观测性接线测试 — 用量账本与审批回放卡挂载。
 */

import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';

/** 会话缓存指标替身 */
jest.mock('../../../../../../../agent-chat/src/hooks/useThreadCacheMetrics', () => ({
  useThreadCacheMetrics: () => null,
}));

/** 成本看板替身（避免图表与网络依赖） */
jest.mock('../../../../../../../agent-chat/src/components/settings/cost/CostDashboardPanel', () => ({
  CostDashboardPanel: () => null,
}));

/** 可观测性 Hook 替身 */
jest.mock('../../../../../../../agent-chat/src/hooks/useObservabilityRpc', () => ({
  useObservabilityRpc: () => ({
    result: null,
    data: null,
    error: null,
    loading: false,
    refresh: jest.fn(),
    run: jest.fn(),
  }),
}));

import { SettingsUsageStatsPanel } from '../../../../../../../agent-chat/src/components/settings/SettingsUsageStatsPanel';

/** 构造 shell 替身 */
function createShell() {
  return {
    invoke: jest.fn(async (channel: string) => {
      if (channel === 'settings:get') {
        return { usageStats: { enabled: false, dataDir: '' } };
      }
      if (channel === 'usageStats:get' || channel === 'usageStats:range') {
        return { ok: false };
      }
      return {};
    }),
    subscribeUsageStatsChanged: jest.fn(() => jest.fn()),
  } as unknown as NonNullable<Window['yunaShell']>;
}

describe('SettingsUsageStatsPanel 可观测性接线', () => {
  it('在统计面板内挂载用量账本与审批回放卡', async () => {
    await act(async () => {
      render(
        <I18nProvider>
          <SettingsUsageStatsPanel
            shell={createShell()}
            threadId="thread-1"
            modelEntries={[]}
            modelProviders={[]}
          />
        </I18nProvider>,
      );
      await Promise.resolve();
    });

    expect(screen.getByTestId('settings-usage-ledger-card')).toBeInTheDocument();
    expect(screen.getByTestId('settings-approval-records-card')).toBeInTheDocument();
    expect(screen.getAllByText('用量账本范围统计')).toHaveLength(1);
    expect(screen.getAllByText('审批记录回放')).toHaveLength(1);
  });
});
