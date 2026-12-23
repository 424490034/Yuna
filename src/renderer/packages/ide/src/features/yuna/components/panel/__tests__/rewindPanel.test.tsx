/**
 * 回退面板组件测：定位高亮、点击切换、Enter 确认与 Esc 取消。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { RewindPanel } from '../../../../../../../agent-chat/src/components/panel/RewindPanel';
import type { ChatMessage } from '../../../../../../../agent-chat/src/types/threadTypes';
import type { SessionGraphPayload } from '../../../../../../../agent-chat/src/types/sessionGraphTypes';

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

  /** 分叉图样例：b1 为侧分支，b2 为当前分支末端 */
  const branchGraph: SessionGraphPayload = {
    currentLeafId: 'b2',
    nodes: [
      { id: 'a', parentId: null, kind: 'message', role: 'user', text: '问题', branchCount: 2, timestamp: 1 },
      { id: 'b1', parentId: 'a', kind: 'message', role: 'assistant', text: '侧分支', branchCount: 1, timestamp: 2 },
      { id: 'b2', parentId: 'a', kind: 'message', role: 'assistant', text: '当前分支', branchCount: 1, timestamp: 3 },
    ],
  };

  it('分支图展示分支计数，Alt+B 切到列表视图仅保留当前分支', () => {
    render(
      <RewindPanel
        messages={[message({ role: 'user', id: 'a' }), message({ role: 'assistant', id: 'b2' })]}
        startIndex={1}
        graph={branchGraph}
        t={(key) => key}
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
      />
    );

    expect(screen.getByText('agent.sessionGraph.branchCount')).toBeInTheDocument();
    expect(document.querySelector('[data-node-id="b1"]')).not.toBeNull();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'b', altKey: true });
    expect(screen.getByRole('dialog').getAttribute('data-view')).toBe('list');
    expect(document.querySelector('[data-node-id="b1"]')).toBeNull();
    expect(document.querySelector('[data-node-id="b2"]')).not.toBeNull();
  });

  it('选中侧分支条目确认时以 messageId 下发回退目标', () => {
    const onConfirm = jest.fn();
    render(
      <RewindPanel
        messages={[message({ role: 'user', id: 'a' }), message({ role: 'assistant', id: 'b2' })]}
        startIndex={1}
        graph={branchGraph}
        t={(key) => key}
        onConfirm={onConfirm}
        onCancel={jest.fn()}
      />
    );

    fireEvent.click(document.querySelector('[data-node-id="b1"]') as HTMLElement);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter' });
    expect(onConfirm).toHaveBeenCalledWith(-1, 'b1');
  });
});
