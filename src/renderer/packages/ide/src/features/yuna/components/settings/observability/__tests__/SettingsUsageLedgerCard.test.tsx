/**
 * SettingsUsageLedgerCard 测试 — 周期查询、配置原因、空态与聚合表展示。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { aggregateUsageJournal } from '../../../../../../../../../../main/utils/aiRuntime/ide/stats/usageJournalAggregate';
import { I18nProvider } from '../../../../i18n';
import type { UseObservabilityRpcState } from '../../../../../../../../../src/hooks/useObservabilityRpc';
import type { UsageJournalRangeData } from '../../../../../../../../../src/services/observabilityService';

/** Hook 替身 */
const mockUseObservabilityRpc = jest.fn();

jest.mock('../../../../../../../../../src/hooks/useObservabilityRpc', () => ({
  useObservabilityRpc: (options: unknown) => mockUseObservabilityRpc(options),
}));

import { SettingsUsageLedgerCard } from '../SettingsUsageLedgerCard';

/** 构造聚合结果 */
function createData(): UsageJournalRangeData {
  return {
    fromMs: 1,
    toMs: 2,
    aggregate: aggregateUsageJournal([
      {
        at: 1000,
        modelId: 'm1',
        purpose: 'title',
        input: 10,
        output: 5,
        costTotal: 0.01,
      },
      {
        at: 2000,
        modelId: 'm2',
        purpose: 'turn',
        input: 20,
        output: 10,
        costTotal: 0.02,
      },
    ]),
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UseObservabilityRpcState<UsageJournalRangeData>> = {},
): UseObservabilityRpcState<UsageJournalRangeData> {
  return {
    result: null,
    data: null,
    error: null,
    loading: false,
    refresh: jest.fn(async () => ({ ok: true as const, data: createData() })),
    run: jest.fn(async () => ({ ok: true as const, data: createData() })),
    ...overrides,
  };
}

/** 渲染卡片 */
function renderCard(state: UseObservabilityRpcState<UsageJournalRangeData>) {
  mockUseObservabilityRpc.mockReturnValue(state);
  return render(
    <I18nProvider>
      <SettingsUsageLedgerCard />
    </I18nProvider>,
  );
}

beforeEach(() => {
  mockUseObservabilityRpc.mockReset();
});

describe('SettingsUsageLedgerCard', () => {
  it('按 usageJournalRange 动作初始化 Hook 并展示标题', () => {
    renderCard(createState());
    expect(mockUseObservabilityRpc).toHaveBeenCalledWith({ action: 'usageJournalRange' });
    expect(screen.getByText('用量账本范围统计')).toBeInTheDocument();
  });

  it('加载当前周期时携带有限区间', async () => {
    const run = jest.fn(async () => ({ ok: true as const, data: createData() }));
    renderCard(createState({ run }));

    fireEvent.click(screen.getByRole('button', { name: '加载记录' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith({
        fromMs: expect.any(Number),
        toMs: expect.any(Number),
      }),
    );
  });

  it('统计关闭时展示配置原因', () => {
    renderCard(
      createState({
        error: {
          ok: false,
          code: 'usage-statistics-disabled',
          error: 'usage journal is unavailable: disabled',
        },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('用量统计未启用，请先在用量设置中开启。');
  });

  it('缺少数据目录时展示目录原因', () => {
    renderCard(
      createState({
        error: {
          ok: false,
          code: 'usage-directory-missing',
          error: 'usage journal is unavailable: no-directory',
        },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('用量统计缺少数据目录，请先选择目录。');
  });

  it('空聚合时展示空态', () => {
    renderCard(createState({ data: { fromMs: 1, toMs: 2, aggregate: aggregateUsageJournal([]) } }));
    expect(screen.getByText('当前周期没有账本记录')).toBeInTheDocument();
  });

  it('渲染合计、模型、用途与 side channel 行', () => {
    renderCard(createState({ data: createData() }));

    expect(screen.getByText('m1')).toBeInTheDocument();
    expect(screen.getByText('m2')).toBeInTheDocument();
    expect(screen.getAllByText('title').length).toBeGreaterThan(0);
    expect(screen.getByText('turn')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '按模型' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '按用途' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '按 side channel' })).toBeInTheDocument();
  });

  it('加载中禁用按钮并展示加载文案', () => {
    renderCard(createState({ loading: true }));
    expect(screen.getByRole('button', { name: '加载中...' })).toBeDisabled();
  });

  it('聚合表包裹横向滚动容器且 KPI 使用三列布局', () => {
    const { container } = renderCard(createState({ data: createData() }));
    expect(container.querySelectorAll('.ref-settings-observability-table-scroll').length).toBe(3);
    expect(container.querySelector('.ref-settings-usage-kpis')).toHaveClass(
      'ref-settings-usage-kpis--ledger',
    );
  });

  it('加载中标记 aria-busy', () => {
    const { container } = renderCard(createState({ loading: true }));
    expect(
      container.querySelector('[data-testid="settings-usage-ledger-card"]'),
    ).toHaveAttribute('aria-busy', 'true');
  });
});
