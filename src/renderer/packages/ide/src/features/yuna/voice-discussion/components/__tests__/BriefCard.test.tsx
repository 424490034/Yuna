/**
 * BriefCard 测试：移除讨论按钮触发二次确认，确认后调用 onRemove。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { Modal } from 'antd';

import type { DesignBrief } from '../../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { BriefCard } from '../../../../../../../agent-chat/src/voice-discussion/components/BriefCard';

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

describe('BriefCard 整卡收起', () => {
  it('默认展开，点击收起压缩为单行摘要，点击展开恢复', () => {
    const { container } = render(
      <I18nProvider>
        <BriefCard brief={makeBrief()} onContinue={jest.fn()} />
      </I18nProvider>,
    );

    // info 默认展开：分节可见，无收起态标记
    expect(container.querySelector('[data-collapsed="true"]')).toBeNull();
    expect(screen.getByText('目标与边界')).toBeInTheDocument();

    // info 点击收起：整卡压缩为单行摘要（标题 + 结束状态 + 展开按钮）
    fireEvent.click(screen.getByRole('button', { name: '收起卡片' }));
    const collapsed = container.querySelector('.ref-vb-card--collapsed');
    expect(collapsed).not.toBeNull();
    expect(collapsed?.getAttribute('data-collapsed')).toBe('true');
    expect(collapsed?.textContent).toContain('设计简报 Design Brief');
    expect(collapsed?.textContent).toContain('讨论已结束');
    expect(screen.queryByText('目标与边界')).not.toBeInTheDocument();

    // info 点击展开：恢复完整卡片
    fireEvent.click(screen.getByRole('button', { name: '展开卡片' }));
    expect(container.querySelector('.ref-vb-card--collapsed')).toBeNull();
    expect(screen.getByText('目标与边界')).toBeInTheDocument();
  });
});
