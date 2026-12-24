/**
 * PendingCard 测试：确认请求期间双按钮禁用并显示 loading，完成后恢复可点。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import type { PendingFrameChange } from '../../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { PendingCard } from '../../../../../../../agent-chat/src/voice-discussion/components/PendingCard';

/** 构造待确认变更 */
function makePending(): PendingFrameChange {
  return { id: 'p1', oldQuestion: '旧问题', newQuestion: '新问题', status: 'pending' };
}

describe('PendingCard', () => {
  it('确认请求期间双按钮禁用，Promise 完成后恢复', async () => {
    let resolveConfirm!: () => void;
    const onConfirm = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    render(
      <I18nProvider>
        <PendingCard pending={makePending()} onConfirm={onConfirm} />
      </I18nProvider>,
    );

    const accept = screen.getByRole('button', { name: '接受' });
    const reject = screen.getByRole('button', { name: '拒绝' });
    fireEvent.click(accept);
    expect(onConfirm).toHaveBeenCalledWith('p1', true);
    expect(accept).toBeDisabled();
    expect(reject).toBeDisabled();

    await act(async () => {
      resolveConfirm();
    });
    expect(accept).not.toBeDisabled();
    expect(reject).not.toBeDisabled();
  });

  it('拒绝按钮透传 accept=false', async () => {
    const onConfirm = jest.fn();
    render(
      <I18nProvider>
        <PendingCard pending={makePending()} onConfirm={onConfirm} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }));
    expect(onConfirm).toHaveBeenCalledWith('p1', false);
    // info 冲刷 Promise 收尾的 setState，避免 act 警告
    await act(async () => {});
  });
});
