// info 面板发送桥单测：线程模型优先、无线程回落全局、锚点重生成同口径
import { renderHook } from '@testing-library/react';
import type { YunaPanelChatSource, YunaPanelProps } from '../types';

// info 模型桥桩：全局默认与真实桥同形
jest.mock('../modelBridge', () => ({
  useYunaModelBridge: () => ({
    modelPickerItems: [],
    defaultModel: 'global-model',
    selectedModelLabel: 'Global Model',
    hasUsableModel: true,
    status: 'ready',
    error: null,
    saving: false,
    onModelChange: jest.fn(),
  }),
  readSelectedModelId: () => 'global-model',
}));

import { useYunaPanelModelSend } from '../useYunaPanelModelSend';

// info 测试翻译函数
const t = ((key: string) => key) as YunaPanelProps['t'];

// info 构造对话源
function createChat(overrides: Partial<YunaPanelChatSource> = {}): YunaPanelChatSource {
  return {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    ...overrides,
  };
}

describe('useYunaPanelModelSend', () => {
  it('线程模型存在时发送注入线程模型', () => {
    // info 宿主发送回调
    const sendMessage = jest.fn();
    const { result } = renderHook(() =>
      useYunaPanelModelSend({
        chat: createChat({ sendMessage }),
        t,
        currentThreadModelId: 'thread-model',
      }),
    );

    result.current.bridgedChat.sendMessage('你好');

    expect(sendMessage).toHaveBeenCalledWith('你好', 'thread-model');
  });

  it('线程无模型覆盖时发送回落全局模型', () => {
    // info 宿主发送回调
    const sendMessage = jest.fn();
    const { result } = renderHook(() =>
      useYunaPanelModelSend({
        chat: createChat({ sendMessage }),
        t,
        currentThreadModelId: '',
      }),
    );

    result.current.bridgedChat.sendMessage('你好');

    expect(sendMessage).toHaveBeenCalledWith('你好', 'global-model');
  });

  it('编辑重发同样注入线程模型并透传结构化片段', () => {
    // info 编辑重发真实回写
    const editResend = jest.fn();
    const { result } = renderHook(() =>
      useYunaPanelModelSend({
        chat: createChat({ editResend }),
        t,
        currentThreadModelId: 'thread-model',
      }),
    );

    result.current.bridgedChat.editResend?.(2, '改后', undefined, [
      { id: 's1', kind: 'text', text: '改后' },
      { id: 's2', kind: 'file', path: 'docs/spec.md' },
    ]);

    expect(editResend).toHaveBeenCalledWith(
      2,
      '改后',
      'thread-model',
      expect.arrayContaining([expect.objectContaining({ kind: 'file', path: 'docs/spec.md' })]),
    );
  });

  it('锚点重生成同样线程模型优先', () => {
    // info 宿主重生成回调
    const regenerateFrom = jest.fn();
    const { result } = renderHook(() =>
      useYunaPanelModelSend({
        chat: createChat({ regenerateFrom }),
        t,
        currentThreadModelId: 'thread-model',
      }),
    );

    result.current.bridgedChat.regenerateFrom?.('message-1');

    expect(regenerateFrom).toHaveBeenCalledWith('message-1', 'thread-model');
  });
});
