// info edgePanelHarness — 真实 void 发送契约的 Edge 面板测试挂载器
// info send 返回 void，由宿主状态推进流式，与 Edge 统一流内核形态一致
import React, { useCallback, useMemo, useState } from 'react';
import type { YunaPanelChatSource } from '../../../../../ai/yunaPanel/types';
import type { EdgeTabInfo } from '../../types';
import { EdgePanel } from '../../adapters/EdgePanel';

// info 测试用标签页上下文
const TAB_INFO: EdgeTabInfo = {
  id: 'tab-1',
  title: '示例页面',
  url: 'https://example.com/docs/page?q=1',
};

// info 真实契约挂载器 Props
export interface VoidSendHarnessProps {
  // info 记录实际发送次数
  onSend: () => void;
}

// info 真实契约挂载器
export const VoidSendHarness: React.FC<VoidSendHarnessProps> = ({ onSend }) => {
  // info 模拟内核流式状态
  const [isStreaming, setIsStreaming] = useState(false);

  // info void 发送：立即触发宿主流式状态
  const sendMessage = useCallback(() => {
    onSend();
    setIsStreaming(true);
  }, [onSend]);

  // info 结束流式（模拟内核输出完成；保留空消息以观察欢迎态门闩释放）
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

  return (
    <>
      <button type="button" onClick={handleFinish}>
        结束流式
      </button>
      <EdgePanel chat={chat} tabInfo={TAB_INFO} />
    </>
  );
};
