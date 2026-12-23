/**
 * SettingsApprovalRecordsCard 测试 — 回放查询、空态、错误态与条目展示。
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider, useI18n } from '../../../../../../../../agent-chat/src/i18n';
import type { UseObservabilityRpcState } from '../../../../../../../../agent-chat/src/hooks/useObservabilityRpc';
import type { ApprovalReplayData } from '../../../../../../../../agent-chat/src/utils/observabilityService';
import type { ToolApprovalReplayEntry } from '../../../../../../../../../../main/utils/aiRuntime/ide/session/toolApprovalRecordsCore';

/** Hook 替身 */
const mockUseObservabilityRpc = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/useObservabilityRpc', () => ({
  useObservabilityRpc: (options: unknown) => mockUseObservabilityRpc(options),
}));

import { SettingsApprovalRecordsCard } from '../../../../../../../../agent-chat/src/components/settings/observability/SettingsApprovalRecordsCard';

/** 回放条目测试数据 */
function entry(overrides: Partial<ToolApprovalReplayEntry> = {}): ToolApprovalReplayEntry {
  return {
    approvalId: 'a1',
    threadId: 't1',
    toolName: 'shell',
    requestedAt: 1000,
    resolvedAt: 2000,
    approved: false,
    status: 'denied',
    reason: '用户拒绝',
    duplicateRequests: 0,
    duplicateResolutions: 0,
    stale: false,
    ...overrides,
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UseObservabilityRpcState<ApprovalReplayData>> = {},
): UseObservabilityRpcState<ApprovalReplayData> {
  return {
    result: null,
    data: null,
    error: null,
    loading: false,
    refresh: jest.fn(async () => ({ ok: true as const, data: { entries: [] } })),
    run: jest.fn(async () => ({ ok: true as const, data: { entries: [] } })),
    ...overrides,
  };
}

/** 切换英文语言 */
function SwitchToEnglish() {
  const { setLocale } = useI18n();
  React.useEffect(() => {
    setLocale('en');
  }, [setLocale]);
  return null;
}

/** 渲染卡片 */
function renderCard(
  state: UseObservabilityRpcState<ApprovalReplayData>,
  defaultThreadId = 't1',
  english = false,
) {
  mockUseObservabilityRpc.mockReturnValue(state);
  return render(
    <I18nProvider>
      {english ? <SwitchToEnglish /> : null}
      <SettingsApprovalRecordsCard defaultThreadId={defaultThreadId} />
    </I18nProvider>,
  );
}

beforeEach(() => {
  mockUseObservabilityRpc.mockReset();
});

describe('SettingsApprovalRecordsCard', () => {
  it('按 approvalReplay 动作初始化 Hook 并展示标题', () => {
    renderCard(createState());
    expect(mockUseObservabilityRpc).toHaveBeenCalledWith({ action: 'approvalReplay' });
    expect(screen.getByText('审批记录回放')).toBeInTheDocument();
  });

  it('缺少线程 id 时禁用加载并提示', () => {
    renderCard(createState(), '');
    expect(screen.getByRole('button', { name: '加载审批记录' })).toBeDisabled();
    expect(screen.getByText('请先填写会话线程 id。')).toBeInTheDocument();
  });

  it('加载记录时携带线程 id 与工具名过滤', async () => {
    const run = jest.fn(async () => ({ ok: true as const, data: { entries: [] } }));
    renderCard(createState({ run }));

    fireEvent.change(screen.getByRole('textbox', { name: '工具名过滤' }), {
      target: { value: 'shell' },
    });
    fireEvent.click(screen.getByRole('button', { name: '加载审批记录' }));

    await waitFor(() => expect(run).toHaveBeenCalledWith({ threadId: 't1', toolName: 'shell' }));
  });

  it('无记录时展示空态', () => {
    renderCard(createState({ data: { entries: [] } }));
    expect(screen.getByText('该会话暂无审批记录')).toBeInTheDocument();
  });

  it('渲染状态、原因、陈旧与重复记录', () => {
    renderCard(
      createState({
        data: {
          entries: [
            entry({ stale: true, duplicateRequests: 1, duplicateResolutions: 1 }),
          ],
        },
      }),
    );

    expect(screen.getByText('shell')).toBeInTheDocument();
    expect(screen.getByText('已拒绝')).toBeInTheDocument();
    expect(screen.getByText(/用户拒绝/)).toBeInTheDocument();
    expect(screen.getByText(/陈旧记录/)).toHaveTextContent('重复记录: 2');
  });

  it('加载失败时展示错误告警', () => {
    renderCard(
      createState({
        error: { ok: false, code: 'session-unavailable', error: 'session is unavailable' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('加载失败: session is unavailable');
  });

  it('加载中禁用按钮并展示加载文案', () => {
    renderCard(createState({ loading: true }));
    expect(screen.getByRole('button', { name: '正在加载记录' })).toBeDisabled();
  });

  it('长工具名带 title 且加载中标记 aria-busy', () => {
    const longTool = `shell-${'x'.repeat(80)}`;
    const { container } = renderCard(
      createState({ loading: true, data: { entries: [entry({ toolName: longTool })] } }),
    );
    expect(screen.getByText(longTool)).toHaveAttribute('title', longTool);
    expect(
      container.querySelector('[data-testid="settings-approval-records-card"]'),
    ).toHaveAttribute('aria-busy', 'true');
  });

  it('线程 id 输入框回车触发加载', async () => {
    const run = jest.fn(async () => ({ ok: true as const, data: { entries: [] } }));
    renderCard(createState({ run }));

    fireEvent.keyDown(screen.getByRole('textbox', { name: '会话线程 id' }), {
      key: 'Enter',
    });

    await waitFor(() => expect(run).toHaveBeenCalledWith({ threadId: 't1' }));
  });

  it('审批记录列表具备可访问名称与条目语义', () => {
    renderCard(createState({ data: { entries: [entry()] } }));

    expect(screen.getByRole('list', { name: '审批记录列表' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('英文语言下渲染英文标题与加载按钮', async () => {
    renderCard(createState(), 't1', true);

    expect(await screen.findByText('Approval replay')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load approval records' })).toBeInTheDocument();
  });
});
