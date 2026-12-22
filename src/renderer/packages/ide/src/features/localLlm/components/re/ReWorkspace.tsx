/**
 * Reverse engineering 工作区：会话列表、带 REA MCP 工具调用的对话。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Popconfirm, Select } from 'antd';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  PlusOutlined,
  SendOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../../shared/localLlm/contracts';
import type { ReSession, ReSessionSummary } from '../../../../../../../../shared/localLlm/re';
import type { ReCreateDraft } from './ReCreateDialog';
import type { ReOverview } from '../../../../../../../../shared/localLlm/re';
import {
  cloneFirstMessage,
  type ReClone,
} from '../../../../../../../../shared/localLlm/re';
import { localLlmApi } from '../../apis/localLlmApi';
import { RePracticeDialog } from './RePracticeDialog';
import { ReSettingsDialog } from './ReSettingsDialog';
import { ReCreateDialog } from './ReCreateDialog';
import { useVoiceAutoRead } from '../../hooks/useVoiceAutoRead';
import type { RePracticeTask } from '../../../../../../../../shared/localLlm/rePractice';
import { Wrap, Header, Title, Messages, MessageColumn, Bubble, ToolBox, Empty, Composer, ComposerColumn, ErrorText, Hint, Row, Scroll, Column, PageHead, PageTitle, PageDesc, ToolRow, Dot, Card, CardHead, CardTitle, CardMeta, SessionRow, SessionMain, SessionTitle, SessionMeta } from './reWorkspaceStyled';

// 结果选项
const OUTCOME_OPTIONS = [
  { value: 'unrated', label: '未评定' },
  { value: 'solved', label: '已解决' },
  { value: 'partial', label: '部分解决' },
  { value: 'failed', label: '失败' },
];

// Reverse engineering 工作区
export function ReWorkspace(): ReactElement {
  // 会话列表
  const [sessions, setSessions] = useState<ReSessionSummary[]>([]);
  // RE 总览
  const [overview, setOverview] = useState<ReOverview | null>(null);
  // 当前会话
  const [session, setSession] = useState<ReSession | null>(null);
  // 可用工具数量
  const [toolCount, setToolCount] = useState<number | null>(null);
  // 输入
  const [input, setInput] = useState('');
  // 发送中
  const [sending, setSending] = useState(false);
  // 自动朗读
  const autoSpeak = useVoiceAutoRead();
  // 错误
  const [error, setError] = useState<string | null>(null);
  // 新建会话窗口
  const [creating, setCreating] = useState(false);
  // 创建请求发送中
  const [submitting, setSubmitting] = useState(false);
  // 练习窗口
  const [practiceOpen, setPracticeOpen] = useState(false);
  // 导出提示
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  // 导出轨迹中
  const [exporting, setExporting] = useState(false);
  // 打开会话中
  const [opening, setOpening] = useState(false);
  // 设置窗口
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 新会话标题
  const [newTitle, setNewTitle] = useState('');
  // 编辑中的目标
  const [targetText, setTargetText] = useState('');
  // 编辑中的目标说明
  const [goalText, setGoalText] = useState('');
  // 新建时启用克隆
  const [cloneOn, setCloneOn] = useState(false);
  // 克隆范围
  const [cloneScope, setCloneScope] = useState<ReClone['scope']>('pieces');
  // 克隆说明
  const [cloneDetails, setCloneDetails] = useState('');
  // 克隆语言
  const [cloneLang, setCloneLang] = useState('');
  // 克隆输出目录
  const [cloneOut, setCloneOut] = useState('');
  // 克隆目标路径
  const [cloneTarget, setCloneTarget] = useState('');
  // 底部锚点
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // 更新新建草稿字段
  const patchCreate = useCallback((patch: Partial<ReCreateDraft>) => {
    if (patch.title !== undefined) setNewTitle(patch.title);
    if (patch.cloneOn !== undefined) setCloneOn(patch.cloneOn);
    if (patch.cloneScope !== undefined) setCloneScope(patch.cloneScope);
    if (patch.cloneDetails !== undefined) setCloneDetails(patch.cloneDetails);
    if (patch.cloneLang !== undefined) setCloneLang(patch.cloneLang);
    if (patch.cloneOut !== undefined) setCloneOut(patch.cloneOut);
    if (patch.cloneTarget !== undefined) setCloneTarget(patch.cloneTarget);
  }, []);

  // 读取会话列表与工具
  const refresh = useCallback(async () => {
    try {
      setSessions(await localLlmApi.reSessions());
      setOverview(await localLlmApi.reOverview());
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
    if (opening) return;
    setOpening(true);
    try {
      setSession(await localLlmApi.reSessionGet(id));
      setError(null);
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    } finally {
      setOpening(false);
    }
  }, [opening]);

  // 新建会话
  const create = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const clone: ReClone | null =
        cloneOn && cloneOut.trim()
          ? {
              scope: cloneScope,
              details: cloneDetails,
              language: cloneLang,
              outputDir: cloneOut.trim(),
            }
          : null;
      let created = await localLlmApi.reSessionCreate(
        newTitle.trim() || (clone ? '新的克隆会话' : '新的逆向会话'),
        undefined,
        clone,
      );
      if (clone && cloneTarget.trim()) {
        const updated = await localLlmApi
          .reSessionUpdate(created.id, { target: cloneTarget.trim() })
          .catch(() => null);
        if (updated) created = updated;
        setInput(cloneFirstMessage(clone, cloneTarget.trim()));
      }
      setCreating(false);
      setNewTitle('');
      setCloneOn(false);
      setCloneDetails('');
      setCloneOut('');
      setCloneTarget('');
      setSession(created);
      await refresh();
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    } finally {
      setSubmitting(false);
    }
  }, [cloneDetails, cloneLang, cloneOn, cloneOut, cloneScope, cloneTarget, newTitle, refresh, submitting]);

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
    if (exporting) return;
    setExporting(true);
    try {
      const result = await localLlmApi.reTracesExport();
      setExportMessage(`已导出 ${result.count} 个会话到 ${result.path}`);
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    } finally {
      setExporting(false);
    }
  }, [exporting]);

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
      const last = result.session.messages[result.session.messages.length - 1];
      if (last && last.role === 'assistant') autoSpeak(last.content);
      await refresh();
    } catch {
      setError(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    } finally {
      setSending(false);
    }
  }, [autoSpeak, input, refresh, sending, session]);

  if (!session) {
    return (
      <Wrap>
        <Scroll>
          <Column>
            <PageHead>
              <PageTitle>Reverse Engineering</PageTitle>
              <PageDesc>
                用本地模型和 REA 工具分析程序。会话会被记录；完成后可评定结果，并导出轨迹作为训练数据。
              </PageDesc>
              {overview ? (
                <PageDesc>
                  共 {overview.counts.total} 个会话 · 已解决 {overview.counts.solved} · 克隆{" "}
                  {overview.counts.clone} · 工具轮 {overview.counts.toolRounds}
                  {overview.models.length ? ` · 常用模型 ${overview.models[0].model}` : ''}
                </PageDesc>
              ) : null}
            </PageHead>
            <ToolRow>
              <Dot $ok={toolCount !== null && toolCount > 0} />
              <span>
                {toolCount === null
                  ? '正在读取 REA MCP 工具…'
                  : toolCount > 0
                    ? `REA 工具：${toolCount} 个可用`
                    : '未检测到 REA MCP 工具：请在 MCP 设置中配置 REA 服务器（工具名以 rea__ 开头）。'}
              </span>
            </ToolRow>
            <Row>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
                新建会话
              </Button>
              <Button icon={<ExperimentOutlined />} onClick={() => setPracticeOpen(true)}>
                练习
              </Button>
            <Button
              icon={<DownloadOutlined />}
              title="导出全部轨迹为 JSONL"
              aria-label="导出轨迹"
              loading={exporting}
              disabled={exporting}
              onClick={() => void exportTraces()}
            >
                导出轨迹
              </Button>
              <Button icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>
                设置
              </Button>
            </Row>
            {error ? <ErrorText>{error}</ErrorText> : null}
            {exportMessage ? <Hint>{exportMessage}</Hint> : null}
            <Card>
              <CardHead>
                <CardTitle>会话</CardTitle>
                <CardMeta>{sessions.length} 个</CardMeta>
              </CardHead>
              {sessions.length === 0 ? (
                <Empty>还没有逆向会话。点击“新建会话”开始。</Empty>
              ) : (
                sessions.map((item) => (
                  <SessionRow key={item.id}>
                    <SessionMain>
                      <SessionTitle>{item.title}</SessionTitle>
                      <SessionMeta>
                        {item.messageCount} 条消息 ·{' '}
                        {OUTCOME_OPTIONS.find((option) => option.value === item.outcome)?.label ??
                          '未评定'}
                        {item.target ? ` · ${item.target}` : ''}
                      </SessionMeta>
                    </SessionMain>
                    <Button size="small" loading={opening} disabled={opening} onClick={() => void open(item.id)}>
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
                  </SessionRow>
                ))
              )}
            </Card>
          </Column>
        </Scroll>
        {creating ? (
          <ReCreateDialog
            open={creating}
            draft={{
              title: newTitle,
              cloneOn,
              cloneTarget,
              cloneScope,
              cloneOut,
              cloneLang,
              cloneDetails,
            }}
            creating={submitting}
            onChange={patchCreate}
            onOk={() => void create()}
            onCancel={() => setCreating(false)}
          />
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
        <MessageColumn>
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
        </MessageColumn>
      </Messages>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Composer>
        <ComposerColumn>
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
        </ComposerColumn>
      </Composer>
    </Wrap>
  );
}
