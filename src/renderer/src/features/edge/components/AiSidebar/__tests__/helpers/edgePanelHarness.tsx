// info edgePanelHarness — Edge 面板视图的 void 发送契约测试工具
// info send 返回 void：由视图内流式状态推进（与 Edge 原生等待态一致）
import React, { useCallback, useMemo, useState } from 'react';
import type { YunaPanelChatSource } from '../../../../../ai/yunaPanel/types';
import { Theme } from '../../../../../../consts/theme';
import { YunaI18nProvider } from '../../../../../ai/yunaScope/YunaI18nProvider';
import { EdgePanelView } from '../../adapters/EdgePanelView';
import type { EdgeYunaChatResult } from '../../types';
import { createEmbeddedChat, createNative } from './edgePanelFixtures';

// info 真实契约的发送 Props
export interface VoidSendHarnessProps {
  // info 记录实际发送次数
  onSend: () => void;
}

// info 真实契约测试工具
export const VoidSendHarness: React.FC<VoidSendHarnessProps> = ({ onSend }) => {
  // info 模拟内核流式状态
  const [isStreaming, setIsStreaming] = useState(false);

  // info void 发送：立即推进流式状态
  const sendMessage = useCallback(() => {
    onSend();
    setIsStreaming(true);
  }, [onSend]);

  // info 结束流式（模拟内核回合完成）
  const handleFinish = useCallback(() => {
    setIsStreaming(false);
  }, []);

  // info 组装真实形态的对话源
  const chat = useMemo<YunaPanelChatSource>(
    () => ({
      messages: [],
      isStreaming,
      sendMessage,
      stopGeneration: jest.fn(),
      activeSessionId: 'session-1',
      createSession: jest.fn(),
      sessions: [{ id: 'session-1', title: '会话一' }],
    }),
    [isStreaming, sendMessage],
  );

  // info 组装嵌入会话（原生运行态无消息，对话 Tab 栏复用线程域桩）
  const embedded = useMemo<EdgeYunaChatResult>(
    () => createEmbeddedChat({ source: chat, native: createNative() }),
    [chat],
  );

  return (
    <YunaI18nProvider>
      <button type="button" onClick={handleFinish}>
        结束流式
      </button>
      <EdgePanelView embedded={embedded} theme={Theme.Dark} />
    </YunaI18nProvider>
  );
};
