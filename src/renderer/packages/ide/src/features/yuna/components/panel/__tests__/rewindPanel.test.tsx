/**
 * 回退面板组件测：定位高亮、点击切换、Enter 确认与 Esc 取消。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { RewindPanel } from '../RewindPanel';
import type { ChatMessage } from '../../../types/threadTypes';

/** 构造消息 */
function message(partial: Partial<ChatMessage> & Pick<ChatMessage, 'role'>): ChatMessage {
  return { content: 'text', ...partial };
}

/** 面板消息样例（含一条未落库消息） */
const messages: ChatMessage[] = [
  message({ role: 'user', id: 'u1', content: '  第一条   消息  ' }),
  message({ role: 'assistant', id: 'a1', content: '第二条回复' }),
  message({ role: 'user', content: '未落库消息' }),
  message({ role: 'user', id: 'u2', content: '第三条消息' }),
];

describe('RewindPanel', () => {
  it('初始定位消息高亮，并过滤未落库消息', () => {
    render(
      <RewindPanel
        messages={messages}
        startIndex={1}
        t={(key) => key}
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
      />
    );

    const active = document.querySelector('.ref-rewind-item.is-active');
    expect(active).not.toBeNull();
    expect(active?.getAttribute('data-rewind-index')).toBe('1');
    expect(screen.queryByText('未落库消息')).toBeNull();
  });

  it('点击切换定位，Enter 按当前定位确认', () => {
    const onConfirm = jest.fn();
    render(
      <RewindPanel
        messages={messages}
        startIndex={1}
        t={(key) => key}
        onConfirm={onConfirm}
        onCancel={jest.fn()}
      />
    );

    fireEvent.click(document.querySelector('[data-rewind-index="0"]') as HTMLElement);
    expect(
      document.querySelector('[data-rewind-index="0"]')?.classList.contains('is-active')
    ).toBe(true);

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter' });
    expect(onConfirm).toHaveBeenCalledWith(0);
  });

  it('Esc 触发取消', () => {
    const onCancel = jest.fn();
    render(
      <RewindPanel
        messages={messages}
        startIndex={1}
        t={(key) => key}
        onConfirm={jest.fn()}
        onCancel={onCancel}
      />
    );

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
