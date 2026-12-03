/**
 * BriefCard 测试：移除讨论按钮触发二次确认，确认后调用 onRemove。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { Modal } from 'antd';

import type { DesignBrief } from '../../../../../../../../../shared/ide/discussionSettings';
import { I18nProvider } from '../../../i18n';
import { BriefCard } from '../BriefCard';

/** 构造 Brief */
function makeBrief(): DesignBrief {
  return {
    sessionId: 'disc-1',
    markdown: '## Design Brief\n\n### 1. 目标与边界\n- 测试',
    rootQuestion: '如何移除讨论卡片？',
    changeCount: 0,
    injected: false,
    checkpointPath: '.yuna/discussions/disc-1',
  };
}

describe('BriefCard 移除讨论', () => {
  it('点击移除讨论弹确认，确认后调用 onRemove', async () => {
    let onOk: (() => Promise<void>) | undefined;
    const confirmSpy = jest.spyOn(Modal, 'confirm').mockImplementation((config) => {
      onOk = (config as { onOk?: () => Promise<void> }).onOk;
      return { destroy: jest.fn(), update: jest.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
    const onRemove = jest.fn().mockResolvedValue(true);
    render(
      <I18nProvider>
        <BriefCard brief={makeBrief()} onContinue={jest.fn()} onRemove={onRemove} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '移除讨论' }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(onOk).toBeDefined();

    await act(async () => {
      await onOk?.();
    });
    expect(onRemove).toHaveBeenCalledTimes(1);
    confirmSpy.mockRestore();
  });
});
