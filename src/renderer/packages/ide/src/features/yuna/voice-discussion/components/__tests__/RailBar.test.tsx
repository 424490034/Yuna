/**
 * RailBar 测试：落盘芯片只在 persisted=true 时展示 ✓，未落盘/无 rail 不再误报失败。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import type { DiscussionRail } from '../../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { RailBar } from '../../../../../../../agent-chat/src/voice-discussion/components/RailBar';

/** 构造 Rail 数据 */
function makeRail(persisted: boolean): DiscussionRail {
  return {
    focus: '聚焦语音讨论',
    rootQuestion: '如何修复卡片串历史？',
    you: '用户已明确',
    understanding: '当前理解',
    advice: '下一步',
    persisted,
  };
}

describe('RailBar 落盘芯片', () => {
  it('无 rail 时不展示落盘失败告警', () => {
    render(
      <I18nProvider>
        <RailBar rail={null} depth={2} modelLabel="" pending={null} onConfirmPending={jest.fn()} />
      </I18nProvider>,
    );
    expect(screen.queryByTitle('落盘失败')).not.toBeInTheDocument();
  });

  it('未落盘时不展示失败告警', () => {
    render(
      <I18nProvider>
        <RailBar rail={makeRail(false)} depth={2} modelLabel="" pending={null} onConfirmPending={jest.fn()} />
      </I18nProvider>,
    );
    expect(screen.queryByTitle('落盘失败')).not.toBeInTheDocument();
    expect(screen.queryByText('✓')).not.toBeInTheDocument();
  });

  it('已落盘展示 ✓ 芯片', () => {
    render(
      <I18nProvider>
        <RailBar rail={makeRail(true)} depth={2} modelLabel="" pending={null} onConfirmPending={jest.fn()} />
      </I18nProvider>,
    );
    expect(screen.getByTitle('已落盘')).toHaveTextContent('✓');
  });
});
