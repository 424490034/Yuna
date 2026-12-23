// info ToolApprovalInlineCard 请求防重测试：审批回写 Promise 未完成期间禁用全部按钮
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ToolApprovalInlineCard, type ToolApprovalPayload } from '../../../../../../../agent-chat/src/components/panel/ToolApprovalCard';

// info jsdom 未实现 scrollIntoView，审批卡挂载 effect 需 stub
Element.prototype.scrollIntoView = () => {};

// info 审批卡基线载荷
const PAYLOAD: ToolApprovalPayload = { approvalId: 'ta:t1:1:0', toolName: 'Bash' };

describe('ToolApprovalInlineCard 请求防重', () => {
  it('审批回写未完成期间禁用全部按钮并阻止重复触发', async () => {
    let resolveAllow: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveAllow = resolve;
    });
    const onAllow = jest.fn(() => pending);
    const onDeny = jest.fn();

    render(
      <I18nProvider>
        <ToolApprovalInlineCard
          payload={PAYLOAD}
          title="允许执行此操作？"
          allowLabel="允许"
          denyLabel="拒绝"
          onAllow={onAllow}
          onDeny={onDeny}
        />
      </I18nProvider>,
    );

    const allowBtn = screen.getByText('允许');
    fireEvent.click(allowBtn);
    fireEvent.click(allowBtn);

    expect(onAllow).toHaveBeenCalledTimes(1);
    expect(allowBtn).toBeDisabled();
    expect(screen.getByText('拒绝')).toBeDisabled();

    resolveAllow();
    await waitFor(() => expect(allowBtn).not.toBeDisabled());
  });
});
