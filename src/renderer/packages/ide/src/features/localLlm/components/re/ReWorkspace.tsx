/**
 * Reverse engineering 模式工作区：用本地模型分析用户提供的程序 / 代码 / 反汇编 / 字符串证据。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Select } from 'antd';
import { ClearOutlined, SendOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { ModeReloadBar } from '../ModeReloadBar';
import { localLlmApi } from '../../apis/localLlmApi';

// 一条消息
interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

// 容器
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶栏
const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid ${theme.borderSoft};
`;

// 标题
const Title = styled.div`
  flex: 1;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
`;

// 消息区
const Messages = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// 消息气泡
const Bubble = styled.div<{ $user: boolean }>`
  max-width: 820px;
  padding: 10px 14px;
  border-radius: var(--void-radius-md);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
  font-size: var(--void-font-size-sm);
  color: ${theme.textPrimary};
  background: ${(p) => (p.$user ? theme.selected : theme.panel)};
  border: 1px solid ${theme.borderSoft};
  align-self: ${(p) => (p.$user ? 'flex-end' : 'flex-start')};
`;

// 空状态
const Empty = styled.div`
  margin: auto;
  max-width: 560px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  text-align: center;
  line-height: 1.7;
`;

// 输入区
const Composer = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 12px 24px;
  border-top: 1px solid ${theme.borderSoft};
`;

// 错误
const ErrorText = styled.div`
  color: ${theme.danger};
  font-size: var(--void-font-size-xs);
  padding: 0 24px;
`;

// Reverse engineering 工作区
export function ReWorkspace(): ReactElement {
  // 对话消息
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // 输入文本
  const [input, setInput] = useState('');
  // 发送中
  const [sending, setSending] = useState(false);
  // 错误
  const [error, setError] = useState<string | null>(null);
  // 可用模型
  const [models, setModels] = useState<{ id: string; name: string; loaded: boolean }[]>([]);
  // 使用的模型；null 表示当前已加载的模型
  const [modelId, setModelId] = useState<string | null>(null);
  // 底部锚点
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // 读取模型列表
  useEffect(() => {
    void localLlmApi
      .adventureModels()
      .then(setModels)
      .catch(() => undefined);
  }, []);

  // 滚动到底部
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, sending]);

  // 发送消息
  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    setInput('');
    setSending(true);
    setError(null);
    try {
      const result = await localLlmApi.reChat({ modelId, messages: nextMessages });
      setMessages([...nextMessages, { role: 'assistant', content: result.text }]);
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    } finally {
      setSending(false);
    }
  }, [input, messages, modelId, sending]);

  // 清空对话
  const clear = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return (
    <Wrap>
      <Header>
        <Title>Reverse engineering</Title>
        <Select
          size="small"
          value={modelId ?? ''}
          options={[
            { value: '', label: '使用当前已加载的模型' },
            ...models.map((item) => ({
              value: item.id,
              label: `${item.name}${item.loaded ? '（已加载）' : ''}`,
            })),
          ]}
          onChange={(value: string) => setModelId(value || null)}
        />
        <Button
          size="small"
          icon={<ClearOutlined />}
          disabled={messages.length === 0 || sending}
          onClick={clear}
        >
          清空
        </Button>
      </Header>
      <ModeReloadBar mode="re" modelId={modelId} />
      <Messages aria-label="Reverse engineering 对话">
        {messages.length === 0 ? (
          <Empty>
            粘贴要分析的程序证据（代码、反汇编、字符串、文件列表或日志），让本地模型解释它的行为。
            对话使用“按模式设置”中 Reverse engineering 模式的加载、采样与附加提示词设置。
            当前没有可用的 REA 分析工具：请把需要的证据一并粘贴进来。
          </Empty>
        ) : (
          messages.map((message, index) => (
            <Bubble key={`${message.role}-${index}`} $user={message.role === 'user'}>
              {message.content}
            </Bubble>
          ))
        )}
        <div ref={bottomRef} />
      </Messages>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Composer>
        <Input.TextArea
          rows={4}
          value={input}
          placeholder="粘贴证据并描述你想分析什么…（Ctrl+Enter 发送）"
          disabled={sending}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <Button
          type="primary"
          icon={<SendOutlined />}
          loading={sending}
          disabled={sending || !input.trim()}
          onClick={() => {
            void send();
          }}
        >
          发送
        </Button>
      </Composer>
    </Wrap>
  );
}
