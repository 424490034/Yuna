/**
 * Coding 模式工作区：用本地模型进行代码问答，使用 coding 模式的加载 / 采样 / 提示词设置。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Select } from 'antd';
import { ClearOutlined, SendOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { ModeReloadBar } from '../ModeReloadBar';
import { localLlmApi } from '../../apis/localLlmApi';
import {
  builtinValues,
  fillPrompt,
  matchPrompts,
  slashQuery,
  type SavedPrompt,
} from '../../../../../../../../shared/localLlm/prompts';
import { PromptLibraryDialog } from '../prompts/PromptLibraryDialog';
import { useVoiceAutoRead } from '../../hooks/useVoiceAutoRead';
import type { RagChatSource } from '../../../../../../../../shared/localLlm/rag';

// 一条消息
interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  sources?: RagChatSource[];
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
  height: 48px;
  padding: 0 20px;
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
  padding: 0 24px;
`;

// 消息居中列
const MessageColumn = styled.div`
  width: 100%;
  max-width: 768px;
  margin: 0 auto;
  padding: 24px 0 8px;
  display: flex;
  flex-direction: column;
  gap: 18px;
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
  margin: 72px auto;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  text-align: center;
  line-height: 1.7;
`;

// 输入区
const Composer = styled.div`
  padding: 12px 24px;
  border-top: 1px solid ${theme.borderSoft};
`;

// 输入居中列
const ComposerColumn = styled.div`
  width: 100%;
  max-width: 768px;
  margin: 0 auto;
  display: flex;
  align-items: flex-end;
  gap: 8px;
`;

// 提示词匹配列表
const PromptMatches = styled.div`
  width: 100%;
  max-width: 768px;
  margin: 0 auto 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

// 错误
const ErrorText = styled.div`
  color: ${theme.danger};
  font-size: var(--void-font-size-xs);
  padding: 0 24px;
`;

// 引用来源
const Sources = styled.div`
  margin-top: 6px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// Coding 工作区
export function CodingWorkspace(): ReactElement {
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
  // 文档文件夹
  const [ragFolders, setRagFolders] = useState<{ id: string; name: string }[]>([]);
  // 附加的文档文件夹
  const [folderIds, setFolderIds] = useState<string[]>([]);
  // 底部锚点
  const bottomRef = useRef<HTMLDivElement | null>(null);
  // 提示词库
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  // 提示词库窗口
  const [promptOpen, setPromptOpen] = useState(false);
  // 自动朗读
  const autoSpeak = useVoiceAutoRead();

  // 读取提示词库
  const refreshPrompts = useCallback(async () => {
    try {
      setPrompts(await localLlmApi.promptsList());
    } catch {
      setPrompts([]);
    }
  }, []);

  useEffect(() => {
    void refreshPrompts();
  }, [refreshPrompts]);

  // 读取文档文件夹
  useEffect(() => {
    void localLlmApi
      .ragList()
      .then((folders) => setRagFolders(folders.map((folder) => ({ id: folder.id, name: folder.name }))))
      .catch(() => undefined);
  }, []);

  // “/” 命令匹配
  const matches = useMemo(() => {
    const query = slashQuery(input);
    return query === null ? [] : matchPrompts(prompts, query);
  }, [input, prompts]);

  // 选择一条提示词
  const pickPrompt = useCallback((prompt: SavedPrompt) => {
    setInput(fillPrompt(prompt.text, builtinValues(new Date(), '')));
    void localLlmApi.promptsUsed(prompt.id).catch(() => undefined);
  }, []);

  // 读取模型列表
  useEffect(() => {
void Promise.all([
     localLlmApi.adventureModels().catch(() => []),
     localLlmApi
       .cloudState()
       .then((state) =>
         state.models.map((model) => ({
           id: `openrouter/${model.slug}`,
           name: `${model.info.name || model.slug}（OpenRouter）`,
           loaded: true,
         })),
       )
       .catch(() => []),
      localLlmApi
        .remoteTunnelList()
        .then((list) =>
          list
            .filter((tunnel) => tunnel.status === 'ready')
            .map((tunnel) => ({
              id: `vast/${tunnel.name}`,
              name: `${tunnel.name}（租用实例）`,
              loaded: true,
            })),
        )
        .catch(() => []),
    ]).then(([local, cloud, remote]) => setModels([...local, ...cloud, ...remote]));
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
      const result = await localLlmApi.codingChat({
        modelId,
        messages: nextMessages,
        folderIds,
      });
      setMessages([
        ...nextMessages,
        { role: 'assistant', content: result.text, sources: result.sources },
      ]);
      autoSpeak(result.text);
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    } finally {
      setSending(false);
    }
  }, [autoSpeak, folderIds, input, messages, modelId, sending]);

  // 清空对话
  const clear = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return (
    <Wrap>
      <Header>
        <Title>Coding</Title>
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
        {ragFolders.length > 0 ? (
          <Select
            mode="multiple"
            size="small"
            value={folderIds}
            placeholder="引用文档"
            maxTagCount="responsive"
            options={ragFolders.map((folder) => ({ value: folder.id, label: folder.name }))}
            onChange={(value: string[]) => setFolderIds(value)}
          />
        ) : null}
        <Button
          size="small"
          icon={<ClearOutlined />}
          disabled={messages.length === 0 || sending}
          onClick={clear}
        >
          清空
        </Button>
        <Button size="small" onClick={() => setPromptOpen(true)}>
          提示词
        </Button>
      </Header>
      <ModeReloadBar mode="coding" modelId={modelId} />
      <Messages aria-label="Coding 对话">
        <MessageColumn>
          {messages.length === 0 ? (
            <Empty>
              向本地模型提问代码问题。对话使用“按模式设置”中 Coding 模式的加载、采样与附加提示词设置。
            </Empty>
          ) : (
            messages.map((message, index) => (
              <div key={`${message.role}-${index}`}>
                <Bubble $user={message.role === 'user'}>{message.content}</Bubble>
                {message.sources && message.sources.length > 0 ? (
                  <Sources>
                    参考：
                    {message.sources
                      .map(
                        (source) =>
                          `${source.folder}/${source.file}${source.page ? ` p.${source.page}` : source.lines ? ` L${source.lines[0]}-${source.lines[1]}` : ''}`,
                      )
                      .join('、')}
                  </Sources>
                ) : null}
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </MessageColumn>
      </Messages>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Composer>
        {matches.length > 0 ? (
          <PromptMatches role="listbox" aria-label="提示词匹配">
            {matches.map((prompt) => (
              <Button key={prompt.id} size="small" onClick={() => pickPrompt(prompt)}>
                {prompt.title}
              </Button>
            ))}
          </PromptMatches>
        ) : null}
        <ComposerColumn>
          <Input.TextArea
            rows={3}
            value={input}
            placeholder="输入代码问题…（Ctrl+Enter 发送）"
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
        </ComposerColumn>
      </Composer>
      {promptOpen ? (
        <PromptLibraryDialog
          open={promptOpen}
          onClose={() => {
            setPromptOpen(false);
            void refreshPrompts();
          }}
        />
      ) : null}
    </Wrap>
  );
}
