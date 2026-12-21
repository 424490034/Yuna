/**
 * Reverse engineering 工作区：会话列表、带 REA MCP 工具调用的对话。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Popconfirm, Select } from 'antd';
import { ArrowLeftOutlined, DeleteOutlined, PlusOutlined, SendOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../../shared/localLlm/contracts';
import type { ReSession, ReSessionSummary } from '../../../../../../../../shared/localLlm/re';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';
import { RePracticeDialog } from './RePracticeDialog';
import { ReSettingsDialog } from './ReSettingsDialog';
import type { RePracticeTask } from '../../../../../../../../shared/localLlm/rePractice';

// 结果选项
const OUTCOME_OPTIONS = [
  { value: 'unrated', label: '未评定' },
  { value: 'solved', label: '已解决' },
  { value: 'partial', label: '部分解决' },
  { value: 'failed', label: '失败' },
];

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
  min-width: 0;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
const Bubble = styled.div<{ $role: string }>`
  max-width: 820px;
  padding: 10px 14px;
  border-radius: var(--void-radius-md);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
  font-size: var(--void-font-size-sm);
  color: ${theme.textPrimary};
  background: ${(p) => (p.$role === 'user' ? theme.selected : theme.panel)};
  border: 1px solid ${theme.borderSoft};
  align-self: ${(p) => (p.$role === 'user' ? 'flex-end' : 'flex-start')};
`;

// 工具调用
const ToolBox = styled.div`
  max-width: 820px;
  padding: 6px 10px;
  border-radius: var(--void-radius-sm);
  border: 1px dashed ${theme.border};
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 200px;
  overflow-y: auto;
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

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  padding: 0 24px;
`;

// 会话列表
const List = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 24px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 会话行
const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
`;

// Reverse engineering 工作区
export function ReWorkspace(): ReactElement {
  // 会话列表
  const [sessions, setSessions] = useState<ReSessionSummary[]>([]);
  // 当前会话
  const [session, setSession] = useState<ReSession | null>(null);
  // 可用工具数量
  const [toolCount, setToolCount] = useState<number | null>(null);
  // 输入
  const [input, setInput] = useState('');
  // 发送中
  const [sending, setSending] = useState(false);
  // 错误
  const [error, setError] = useState<string | null>(null);
  // 新建会话窗口
  const [creating, setCreating] = useState(false);
  // 练习窗口
  const [practiceOpen, setPracticeOpen] = useState(false);
  // 导出提示
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  // 设置窗口
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 新会话标题
  const [newTitle, setNewTitle] = useState('');
  // 编辑中的目标
  const [targetText, setTargetText] = useState('');
  // 编辑中的目标说明
  const [goalText, setGoalText] = useState('');
  // 底部锚点
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // 读取会话列表与工具
  const refresh = useCallback(async () => {
    try {
      setSessions(await localLlmApi.reSessions());
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    }
    try {
      setToolCount((await localLlmApi.reTools()).length);
    } catch {
      setToolCount(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 会话切换时同步目标字段
  useEffect(() => {
    setTargetText(session?.target ?? '');
    setGoalText(session?.goal ?? '');
  }, [session]);

  // 滚动到底部
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [session, sending]);

  // 打开会话
  const open = useCallback(async (id: string) => {
    try {
      setSession(await localLlmApi.reSessionGet(id));
      setError(null);
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    }
  }, []);

  // 新建会话
  const create = useCallback(async () => {
    try {
      const created = await localLlmApi.reSessionCreate(newTitle.trim() || '新的逆向会话');
      setCreating(false);
      setNewTitle('');
      setSession(created);
      await refresh();
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    }
  }, [newTitle, refresh]);

  // 删除会话
  const remove = useCallback(
    async (id: string) => {
      try {
        await localLlmApi.reSessionDelete(id);
        if (session?.id === id) setSession(null);
        await refresh();
      } catch {
        setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
      }
    },
    [refresh, session],
  );

  // 从练习任务开始会话
  const startTask = useCallback(
    async (task: RePracticeTask, target: string) => {
      try {
        const created = await localLlmApi.reSessionCreate(task.id);
        const updated = await localLlmApi.reSessionUpdate(created.id, {
          target,
          goal: task.prompt,
        });
        setPracticeOpen(false);
        setSession(updated ?? created);
        await refresh();
      } catch {
        setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
      }
    },
    [refresh],
  );

  // 导出轨迹
  const exportTraces = useCallback(async () => {
    try {
      const result = await localLlmApi.reTracesExport();
      setExportMessage(`已导出 ${result.count} 个会话到 ${result.path}`);
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    }
  }, []);

  // 更新会话字段
  const patchSession = useCallback(
    async (patch: Parameters<typeof localLlmApi.reSessionUpdate>[1]) => {
      if (!session) return;
      try {
        const updated = await localLlmApi.reSessionUpdate(session.id, patch);
        if (updated) setSession(updated);
        await refresh();
      } catch {
        setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
      }
    },
    [refresh, session],
  );

  // 发送消息
  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending || !session) return;
    setInput('');
    setSending(true);
    setError(null);
    try {
      const result = await localLlmApi.reTurn(session.id, text);
      setSession(result.session);
      await refresh();
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    } finally {
      setSending(false);
    }
  }, [input, refresh, sending, session]);

  if (!session) {
    return (
      <Wrap>
        <Header>
          <Title>Reverse engineering</Title>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            新建会话
          </Button>
          <Button onClick={() => setPracticeOpen(true)}>练习</Button>
          <Button onClick={() => void exportTraces()}>导出轨迹</Button>
          <Button onClick={() => setSettingsOpen(true)}>设置</Button>
        </Header>
        <Hint>
          {toolCount === null
            ? '正在读取 REA MCP 工具…'
            : toolCount > 0
              ? `REA 工具：${toolCount} 个可用`
              : '未检测到 REA MCP 工具：请在 MCP 设置中配置 REA 服务器（工具名以 rea__ 开头）。'}
        </Hint>
        {error ? <ErrorText>{error}</ErrorText> : null}
        {exportMessage ? <Hint>{exportMessage}</Hint> : null}
        <List>
          {sessions.length === 0 ? (
            <Empty>还没有逆向会话。点击“新建会话”开始。</Empty>
          ) : (
            sessions.map((item) => (
              <Row key={item.id}>
                <Title>{item.title}</Title>
                <Hint>{item.messageCount} 条消息</Hint>
                <Button size="small" onClick={() => void open(item.id)}>
                  打开
                </Button>
                <Popconfirm
                  title="删除这个会话？"
                  okText="删除"
                  cancelText="取消"
                  onConfirm={() => void remove(item.id)}
                >
                  <Button
                    type="text"
                    shape="circle"
                    size="small"
                    icon={<DeleteOutlined />}
                    title="删除会话"
                    aria-label={`删除会话 ${item.title}`}
                  />
                </Popconfirm>
              </Row>
            ))
          )}
        </List>
        {creating ? (
          <Modal
            open={creating}
            title="新建逆向会话"
            okText="创建"
            cancelText="取消"
            onOk={() => void create()}
            onCancel={() => setCreating(false)}
            getContainer={getYunaRootPopupContainer}
          >
            <Input
              value={newTitle}
              placeholder="会话标题"
              onChange={(event) => setNewTitle(event.target.value)}
            />
          </Modal>
        ) : null}
        {practiceOpen ? (
          <RePracticeDialog
            open={practiceOpen}
            onClose={() => setPracticeOpen(false)}
            onStartTask={(task, target) => void startTask(task, target)}
          />
        ) : null}
        {settingsOpen ? (
          <ReSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        ) : null}
      </Wrap>
    );
  }

  return (
    <Wrap>
      <Header>
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ArrowLeftOutlined />}
          title="返回会话列表"
          aria-label="返回会话列表"
          onClick={() => {
            setSession(null);
            void refresh();
          }}
        />
        <Title>{session.title}</Title>
        <Hint>
          {toolCount === null
            ? ''
            : toolCount > 0
              ? `${toolCount} 个 REA 工具`
              : '无 REA 工具'}
        </Hint>
        <Input
          size="small"
          value={targetText}
          placeholder="目标文件/文件夹"
          onChange={(event) => setTargetText(event.target.value)}
          onBlur={() => {
            if (targetText !== session.target) void patchSession({ target: targetText });
          }}
        />
        <Input
          size="small"
          value={goalText}
          placeholder="目标说明"
          onChange={(event) => setGoalText(event.target.value)}
          onBlur={() => {
            if (goalText !== session.goal) void patchSession({ goal: goalText });
          }}
        />
        <Select
          size="small"
          value={session.outcome}
          options={OUTCOME_OPTIONS}
          onChange={(value: string) => void patchSession({ outcome: value as ReSession['outcome'] })}
        />
      </Header>
      <Messages aria-label="Reverse engineering 对话">
        {session.messages.length === 0 ? (
          <Empty>
            描述要分析的二进制或程序，模型会通过 REA MCP 工具（rea__*）获取证据并解释。没有 REA 工具时，请把需要的证据粘贴进来。
          </Empty>
        ) : (
          session.messages.map((message, index) =>
            message.role === 'tool' ? (
              <ToolBox key={`tool-${index}`}>
                {message.name ? `工具 ${message.name}：` : ''}
                {message.content.slice(0, 2000)}
              </ToolBox>
            ) : (
              <Bubble key={`${message.role}-${index}`} $role={message.role}>
                {message.content || (message.toolCalls ? `调用工具：${message.toolCalls.map((c) => c.name).join('、')}` : '')}
              </Bubble>
            ),
          )
        )}
        <div ref={bottomRef} />
      </Messages>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Composer>
        <Input.TextArea
          rows={3}
          value={input}
          placeholder="输入问题或要分析的目标…（Ctrl+Enter 发送）"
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
          onClick={() => void send()}
        >
          发送
        </Button>
      </Composer>
    </Wrap>
  );
}
