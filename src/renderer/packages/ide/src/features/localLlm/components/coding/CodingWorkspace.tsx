/**
 * Coding 模式工作区：用本地模型进行代码问答，使用 coding 模式的加载 / 采样 / 提示词设置。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Select, Switch } from 'antd';
import { ClearOutlined, CodeOutlined, CommentOutlined, SearchOutlined, SendOutlined } from '@ant-design/icons';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../../shared/localLlm/contracts';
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
import {
  Bubble,
  BodySplit,
  ChatCard,
  Composer,
  ComposerColumn,
  ComposerFooter,
  ComposerSend,
  ComposerTools,
  Empty,
  EmptySteps,
  ErrorText,
  Header,
  HeadBlock,
  MessageColumn,
  Messages,
  PromptMatches,
  SelectBox,
  Sources,
  Title,
  Wrap,
} from './codingWorkspaceStyled';
import { ChipPill, Eyebrow } from '../../theme/plinthShell.styles';
import { CodingSideColumn } from './CodingSideColumn';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 一条消息
interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  sources?: RagChatSource[];
  webSources?: Array<{ title: string; url: string }>;
}

// Coding 工作区
export function CodingWorkspace(): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 对话消息
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // 输入文本
  const [input, setInput] = useState('');
  // 联网搜索预搜索开关
  const [webSearch, setWebSearch] = useState(false);
  // 发送中
  const [sending, setSending] = useState(false);
  // 错误
  const [error, setError] = useState<string | null>(null);
  // 已附加待发送给模型的文档文本
  const [docs, setDocs] = useState<Array<{ name: string; text: string }>>([]);
  // 文档选择中
  const [pickingDoc, setPickingDoc] = useState(false);
  // 选择并提取一个本地文档附加到当前对话
  const addDoc = useCallback(async () => {
    if (pickingDoc || sending) return;
    setPickingDoc(true);
    try {
      const res = await localLlmApi.documentPickText();
      if (res.ok && res.text) {
        setDocs((prev) =>
          prev.length >= 5 ? prev : [...prev, { name: res.fileName || t('llm.文档'), text: res.text ?? '' }],
        );
      } else if (!res.ok && res.error) {
        setError(res.error);
      }
    } catch {
      setError(t('llm.选择文档失败'));
    } finally {
      setPickingDoc(false);
    }
  }, [pickingDoc, sending, t]);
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
      localLlmApi.adventureModels({ includeRemote: true }).catch(() => []),
     localLlmApi
       .cloudState()
        .then((state) =>
          state.providers.flatMap((provider) =>
            provider.models
              .filter((model) => model.selected && model.available)
              .map((model) => ({
                id: model.key,
                name: `${model.displayName}（${provider.name}）`,
                loaded: true,
              })),
          ),
        )
       .catch(() => []),
      localLlmApi
        .remoteTunnelList()
        .then((list) =>
          list
            .filter((tunnel) => tunnel.status === 'ready')
            .map((tunnel) => ({
              id: `vast/${tunnel.name}`,
              name: t('llm.{{p0}}（租用实例）', { p0: tunnel.name }),
              loaded: true,
            })),
        )
        .catch(() => []),
    ]).then(([local, cloud, remote]) =>
      setModels([
        ...local,
        ...cloud.filter((c) => !local.some((l) => l.id === c.id)),
        ...remote.filter((r) => !local.some((l) => l.id === r.id)),
      ]),
    );
  }, [t]);

  // 滚动到底部
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, sending]);

  // 发送消息
  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;
    const docContext = docs.length > 0
      ? docs.map((d) => `【附加文档：${d.name}】\n${d.text}`).join('\n\n')
      : '';
    const composedUser = docContext ? `${docContext}\n\n【用户提问】\n${text}` : text;
    const displayUser: ChatMessage = {
      role: 'user',
      content:
        docs.length > 0
          ? `${text}\n${t('llm.（已附文档：{{p0}}）', { p0: docs.map((d) => d.name).join(t('llm.、')) })}`
          : text,
    };
    const nextMessages: ChatMessage[] = [...messages, displayUser];
    setMessages(nextMessages);
    setInput('');
    setDocs([]);
    setSending(true);
    setError(null);
    try {
      const history = messages.map((m) => ({ role: m.role, content: m.content }));
      const apiMessages = [...history, { role: 'user' as const, content: composedUser }];
      const result = await localLlmApi.codingChat({
        modelId,
        messages: apiMessages,
        folderIds,
        webSearch,
      });
      setMessages([
        ...nextMessages,
        { role: 'assistant', content: result.text, sources: result.sources, webSources: result.webSources },
      ]);
      autoSpeak(result.text);
    } catch {
      setError(t('llm.' + LOCAL_LLM_UNAVAILABLE_MESSAGE));
    } finally {
      setSending(false);
    }
  }, [autoSpeak, docs, folderIds, input, messages, modelId, sending, t, webSearch]);

  // 清空对话
  const clear = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return (
    <Wrap>
      <Header>
        <HeadBlock>
          <Eyebrow>{t('llm.对话 · 本机模型')}</Eyebrow>
          <Title>{t('llm.对话')}</Title>
        </HeadBlock>
        {modelId ? (
          <ChipPill $tone="accent">{models.find((m) => m.id === modelId)?.name ?? modelId}</ChipPill>
        ) : (
          <ChipPill>{t('llm.当前已加载模型')}</ChipPill>
        )}
        <SelectBox>
          <Select
            size="small"
            value={modelId ?? ''}
            options={[
              { value: '', label: t('llm.使用当前已加载的模型') },
              ...models.map((item) => ({
                value: item.id,
                label: `${item.name}${item.loaded ? t('llm.（已加载）') : ''}`,
              })),
            ]}
            onChange={(value: string) => setModelId(value || null)}
          />
        </SelectBox>
        {ragFolders.length > 0 ? (
          <Select
            mode="multiple"
            size="small"
            value={folderIds}
            placeholder={t('llm.引用文档')}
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
          {t('llm.清空')}
        </Button>
        <Button size="small" onClick={() => setPromptOpen(true)}>
          {t('llm.提示词')}
        </Button>
      </Header>
      <ModeReloadBar mode="coding" modelId={modelId} />
      <BodySplit>
        <ChatCard>
          <Messages aria-label={t('llm.Coding 对话')}>
            <MessageColumn>
              {messages.length === 0 ? (
                <Empty>
                  <div>
                    <strong>{t('llm.和模型开始对话')}</strong>
                    <div>{t('llm.发送后自动带上对话历史；点右侧示例可以直接填入')}</div>
                  </div>
                  <EmptySteps>
                    <div onClick={() => setInput(t('llm.你好，请简单介绍一下你自己。'))}>
                      <CommentOutlined />
                      <span>{t('llm.选个模型，直接聊')}</span>
                    </div>
                    <div onClick={() => setInput(t('llm.帮我写一个 Python 快排函数'))}>
                      <SearchOutlined />
                      <span>{t('llm.挑一句提示试试')}</span>
                    </div>
                    <div onClick={() => setInput(t('llm.解释一下闭包是什么'))}>
                      <CodeOutlined />
                      <span>{t('llm.内置提示词示例')}</span>
                    </div>
                  </EmptySteps>
                </Empty>
              ) : (
                messages.map((message, index) => (
                  <div key={`${message.role}-${index}`}>
                    <Bubble $user={message.role === 'user'}>{message.content}</Bubble>
                    {message.webSources && message.webSources.length > 0 ? (
                      <Sources>
                        {t('llm.联网参考：')}{' '}
                        {message.webSources
                          .map((s) => t('llm.{{p0}}（{{p1}}）', { p0: s.title, p1: s.url }))
                          .join(t('llm.、'))}
                      </Sources>
                    ) : null}
                    {message.sources && message.sources.length > 0 ? (
                      <Sources>
                        {t('llm.参考：')}{' '}
                        {message.sources
                          .map(
                            (source) =>
                              `${source.folder}/${source.file}${source.page ? ` p.${source.page}` : source.lines ? ` L${source.lines[0]}-${source.lines[1]}` : ''}`,
                          )
                          .join(t('llm.、'))}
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
            {docs.length > 0 ? (
              <PromptMatches aria-label={t('llm.已附加文档')}>
                {docs.map((doc, index) => (
                  <Button
                    key={`${doc.name}-${index}`}
                    size="small"
                    onClick={() => setDocs((prev) => prev.filter((_, i) => i !== index))}
                    title={t('llm.点击移除该文档')}
                  >
                    📄 {doc.name} ×
                  </Button>
                ))}
              </PromptMatches>
            ) : null}
            {matches.length > 0 ? (
              <PromptMatches role="listbox" aria-label={t('llm.提示词匹配')}>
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
                placeholder={t('llm.问点什么…（Ctrl+Enter 发送）')}
                disabled={sending}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    void send();
                  }
                }}
              />
              <ComposerFooter>
                <ComposerTools>
                  <label>
                    <Switch size="small" checked={webSearch} disabled={sending} onChange={setWebSearch} />
                    {t('llm.联网搜索（预检索网页资料辅助回答）')}
                  </label>
                  <Button
                    size="small"
                    disabled={sending || pickingDoc || docs.length >= 5}
                    loading={pickingDoc}
                    onClick={() => void addDoc()}
                  >
                    {t('llm.附加文档')}
                  </Button>
                </ComposerTools>
                <ComposerSend>
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    loading={sending}
                    disabled={sending || !input.trim()}
                    onClick={() => {
                      void send();
                    }}
                  >
                    {t('llm.发送')}
                  </Button>
                </ComposerSend>
              </ComposerFooter>
            </ComposerColumn>
          </Composer>
        </ChatCard>
        <CodingSideColumn
          modelId={modelId}
          models={models}
          onSelectModel={setModelId}
          onPickExample={(text) => setInput(text)}
        />
      </BodySplit>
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
