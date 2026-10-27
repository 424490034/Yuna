/**
 * mergePanelMessages 语义归并测试
 * 覆盖: 同内容不同 id 去重、不同内容保留、流式尾部保留、重复内容按出现顺序配对
 */
import { mergePanelMessages } from '../panelSource';
import type { YunaPanelChatMessage } from '../../../../yunaPanel/types';

// info 构造面板消息
function createMessage(
  id: string,
  role: 'user' | 'assistant',
  content: string,
): YunaPanelChatMessage {
  return { id, role, content };
}

describe('mergePanelMessages — 语义归并', () => {
  it('同内容不同 id 只保留一份，历史优先保留持久化 id', () => {
    const history = [
      createMessage('h1', 'user', '你好'),
      createMessage('h2', 'assistant', '回答'),
    ];
    const live = [
      createMessage('l1', 'user', '  你好 '),
      createMessage('l2', 'assistant', '回答\n'),
    ];

    const merged = mergePanelMessages(history, live);

    expect(merged).toHaveLength(2);
    expect(merged.map((message) => message.id)).toEqual(['h1', 'h2']);
  });

  it('不同内容的历史与 live 消息都保留', () => {
    const history = [createMessage('h1', 'user', '你好')];
    const live = [
      createMessage('l2', 'user', '新问题'),
      createMessage('l3', 'assistant', '回答中'),
    ];

    const merged = mergePanelMessages(history, live);

    expect(merged.map((message) => message.id)).toEqual(['h1', 'l2', 'l3']);
    expect(merged[2]?.content).toBe('回答中');
  });

  it('流式中未持久化的 assistant 尾部不会被误清', () => {
    const history = [createMessage('h1', 'user', '继续')];
    const live = [
      createMessage('l1', 'user', '继续'),
      createMessage('l2', 'assistant', '流式输出中'),
    ];

    const merged = mergePanelMessages(history, live);

    expect(merged.map((message) => message.id)).toEqual(['h1', 'l2']);
    expect(merged[1]?.role).toBe('assistant');
  });

  it('重复出现的相同内容按出现顺序配对', () => {
    const history = [createMessage('h1', 'user', '继续')];
    const live = [
      createMessage('l1', 'user', '继续'),
      createMessage('l2', 'user', '继续'),
    ];

    const merged = mergePanelMessages(history, live);

    expect(merged.map((message) => message.id)).toEqual(['h1', 'l2']);
  });
});
